import {
  Component,
  ElementRef,
  ViewChild,
  OnInit,
  OnDestroy,
  AfterViewInit,
  ChangeDetectorRef,
  Signal,
  DoCheck,
  HostListener,
  inject,
} from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { Observable, Subject } from 'rxjs';
import { filter, finalize, takeUntil } from 'rxjs/operators';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { marked } from 'marked';

import * as A from '../../../store/conversation/conversation.actions';
import {
  selectConversationLoading,
  selectMessages,
  selectIsConversationLoading,
  selectStreamingMessage,
  selectHasMore,
} from '../../../store/conversation/conversation.selectors';
import { Message } from '../../../store/conversation/conversation.models';
import { WalletActions } from '../../../store/wallet/wallet.actions';
import { selectHasCredits } from '../../../store/wallet/wallet.selectors';
import { chargeActions } from '../../../store/wallet/wallet.utils';
import { ConversationService } from '../../services/conversation';
import { Login } from '../../services/login';
import { Common } from '../../services/common';
import { NgbDropdownModule } from '@ng-bootstrap/ng-bootstrap';
import { NoCredits } from '../no-credits/no-credits';
import { environment } from '../../../../environments/environment';
import { Billing } from '../../services/billing';
import { Spellcheck } from '../../services/spellcheck';

interface MsgWithHtml extends Message {
  htmlContent: SafeHtml;
}

@Component({
  selector: 'app-conversation',
  standalone: true,
  imports: [CommonModule, FormsModule, NgbDropdownModule, NoCredits],
  templateUrl: './conversation.html',
  styleUrl: './conversation.scss',
})
export class Conversation implements OnInit, AfterViewInit, OnDestroy, DoCheck {
  @ViewChild('scrollContainer') private scrollContainer!: ElementRef;


  

  messages$: Observable<Message[]>;
  isConversationLoading$: Observable<boolean>;
  loading$: Observable<boolean>;
  streamingMessage$: Observable<string>;
  hasMore$: Observable<boolean>;
  hasCredits: Signal<boolean>;

  message = '';
  chatId: string | null = null;
  messagesWithHtml: MsgWithHtml[] = [];
  streamingHtml: SafeHtml = '';

  memberId = 0;
  memberInfo: any = {};
  externalUserId = '';

  editingTitle = false;
  titleInput = '';

  private abortController: AbortController | null = null;
  private destroy$ = new Subject<void>();
 
  // Text typed while a new chat is being created: opening /app/:id builds this screen again
  private static draft = '';

  checking = false; // credit check before sending
  answering: Signal<boolean>; // an answer is on its way

  // One message at a time: no new one until the current answer is complete
  get busy(): boolean {
    return this.checking || this.answering();
  }

  // Shown on the welcome screen of a new chat; clicking one sends it
  suggestedPrompts = [
    { icon: 'fa-hand-holding-usd', title: 'Find grants', text: 'Find open grants for women-led NGOs in Africa' },
    { icon: 'fa-calendar-alt', title: 'Upcoming deadlines', text: 'Education grants with deadlines in the next 2 months' },
    { icon: 'fa-file-alt', title: 'Sample proposals', text: 'Show sample proposals for a community health project' },
    { icon: 'fa-users', title: 'Donors', text: 'Which donors fund climate change and environment projects?' },
  ];

  // ── Spellcheck (own checker, so it works even if the browser's spell check is off)
  readonly spell = inject(Spellcheck);
  @ViewChild('spellBackdrop') private spellBackdrop?: ElementRef<HTMLElement>;
  spellHtml: SafeHtml = '';
  spellMenu: { x: number; y: number; word: string; start: number; end: number; suggestions: string[] } | null = null;
  private spellText: string | null = null;
  private spellTimer: any = null;

  ngDoCheck(): void {
    // Re-check whenever the text changes (typing, cleared after send, suggestion click)
    if (this.message !== this.spellText) {
      this.spellText = this.message;
      clearTimeout(this.spellTimer);
      this.spellTimer = setTimeout(() => this.renderSpell(), 200);
    }
  }

  private renderSpell(): void {
    const text = this.message ?? '';
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let html = '';
    let last = 0;
    if (this.spell.ready()) {
      const re = /[A-Za-z][A-Za-z']*/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        if (this.spell.isCorrect(m[0])) continue;
        html += esc(text.slice(last, m.index)) + '<mark class="spell-err">' + esc(m[0]) + '</mark>';
        last = m.index + m[0].length;
      }
    }
    html += esc(text.slice(last)) + '\n'; // keeps the last empty line's height
    this.spellHtml = this.sanitizer.bypassSecurityTrustHtml(html);
    this.cdr.markForCheck();
  }

  syncSpellScroll(el: HTMLTextAreaElement): void {
    const bd = this.spellBackdrop?.nativeElement;
    if (bd) bd.scrollTop = el.scrollTop;
  }

  // Right-click on a red word: show suggestions instead of the browser menu
  openSpellMenu(ev: MouseEvent, el: HTMLTextAreaElement): void {
    this.spellMenu = null;
    const bd = this.spellBackdrop?.nativeElement;
    if (!bd || !this.spell.ready()) return;
    const marks = Array.from(bd.querySelectorAll('mark.spell-err')) as HTMLElement[];
    const hit = marks.find((mk) =>
      Array.from(mk.getClientRects()).some(
        (r) => ev.clientX >= r.left - 2 && ev.clientX <= r.right + 2 && ev.clientY >= r.top - 2 && ev.clientY <= r.bottom + 2
      )
    );
    if (!hit) return; // normal browser menu for correct words
    ev.preventDefault();

    // Position of this mark in the text = count characters before it
    let start = 0;
    for (const node of Array.from(bd.childNodes)) {
      if (node === hit) break;
      start += node.textContent?.length ?? 0;
    }
    const word = hit.textContent ?? '';
    this.spellMenu = {
      x: Math.min(ev.clientX, window.innerWidth - 240),
      y: Math.max(8, ev.clientY - 8),
      word,
      start,
      end: start + word.length,
      suggestions: this.spell.suggest(word, 5),
    };
    // Open upward if near the bottom of the window
    setTimeout(() => {
      const menu = document.querySelector('.spell-menu') as HTMLElement | null;
      if (menu && this.spellMenu && this.spellMenu.y + menu.offsetHeight > window.innerHeight - 8) {
        this.spellMenu.y = Math.max(8, ev.clientY - menu.offsetHeight);
        this.cdr.detectChanges();
      }
    });
    el.focus();
  }

  applySuggestion(s: string, el: HTMLTextAreaElement): void {
    if (!this.spellMenu) return;
    const { start, end } = this.spellMenu;
    this.message = this.message.slice(0, start) + s + this.message.slice(end);
    this.spellMenu = null;
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + s.length, start + s.length);
    });
  }

  addToDictionary(): void {
    if (!this.spellMenu) return;
    this.spell.addWord(this.spellMenu.word);
    this.spellMenu = null;
    this.renderSpell();
  }

  @HostListener('document:mousedown')
  @HostListener('document:keydown.escape')
  @HostListener('window:resize')
  closeSpellMenu(): void {
    if (this.spellMenu) this.spellMenu = null;
  }

  useSuggestion(text: string): void {
    this.message = text;
    this.Chat();
  }

  // Older-messages paging: hasMore as a signal, and scroll restore after prepending
  hasMoreSig: Signal<boolean>;
  loadingOlder = false;
  private prevScrollHeight = 0;
  private prevScrollTop = 0;
  private loadingOlderTimer: any = null;
  private lastMessageId: string | null = null;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private store: Store,
    private sanitizer: DomSanitizer,
    private svc: ConversationService,
    private loginService: Login,
    private commonService: Common,
    private cdr: ChangeDetectorRef,
    
    private billing: Billing
    
  ) {
    this.messages$ = this.store.select(selectMessages);
    this.loading$ = this.store.select(selectConversationLoading);
    this.isConversationLoading$ = this.store.select(selectIsConversationLoading);
    this.answering = this.store.selectSignal(selectIsConversationLoading);
    this.streamingMessage$ = this.store.select(selectStreamingMessage);
    this.hasMore$ = this.store.select(selectHasMore);
    this.hasMoreSig = this.store.selectSignal(selectHasMore);
    this.hasCredits = this.store.selectSignal(selectHasCredits);


    this.memberInfo = this.loginService.getUser();
    const decrypted = this.commonService.decryptMemberID(this.memberInfo.memberIndex);
    this.memberId = Number(decrypted);
    this.externalUserId = String(this.memberId);


    const showTemp = localStorage.getItem('_SHOW_TEMP_');
    this.chatId = this.route.snapshot.paramMap.get('id');

    if (showTemp) this.message = Conversation.draft;
    Conversation.draft = '';

    if (!showTemp) {
      if (this.chatId) {
        this.store.dispatch(A.loadConversation({ sessionId: this.chatId }));
      } else {
        this.store.dispatch(A.clearConversation());
      }
    }

    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntil(this.destroy$)
      )
      .subscribe(() => {
        const id = this.router.url.split('/')[2];
        const showTemp = localStorage.getItem('_SHOW_TEMP_');

        // Skip when it's the chat already loaded (the constructor loads it once on open)
        if (id && !showTemp && id !== this.chatId) {
          this.chatId = id;
          this.store.dispatch(A.loadConversation({ sessionId: id }));
        }

        if (!id && !showTemp) {
          this.chatId = null;
          this.store.dispatch(A.clearConversation());
        }

        if (showTemp) {
          this.chatId = id;
          localStorage.removeItem('_SHOW_TEMP_');
        }
      });
  }

  ngOnInit(): void {
    this.messages$.pipe(takeUntil(this.destroy$)).subscribe((messages) => {
      this.messagesWithHtml = messages.map((msg: any) => ({
        ...msg,
        htmlContent: this.toHtml(msg.content, msg.sources),
      }));
      this.cdr.detectChanges();
      const lastId = messages[messages.length - 1]?.id ?? null;

      if (this.loadingOlder) {
        // Older messages were added on top: keep the user where they were
        this.loadingOlder = false;
        clearTimeout(this.loadingOlderTimer);
        const el = this.scrollContainer?.nativeElement;
        if (el) el.scrollTop = el.scrollHeight - this.prevScrollHeight + this.prevScrollTop;
      } else if (lastId !== this.lastMessageId) {
        // Only for a new message: "Show more", feedback etc. must not move the page
        setTimeout(() => this.scrollToBottom(), 0);
      }
      this.lastMessageId = lastId;
    });

    this.streamingMessage$.pipe(takeUntil(this.destroy$)).subscribe((text) => {
      this.streamingHtml = text ? this.toHtml(text) : '';
      if (text) setTimeout(() => this.scrollToBottom(), 0);
    });
  }


  ngAfterViewInit(): void {
    // Load the dictionary in the background after the page is up
    setTimeout(() => this.spell.load().then(() => this.renderSpell()), 500);
    localStorage.removeItem('_SHOW_TEMP_');
  }

  ngOnDestroy(): void {
    if (localStorage.getItem('_SHOW_TEMP_')) Conversation.draft = this.message;
    clearTimeout(this.spellTimer);
    clearTimeout(this.loadingOlderTimer);
    this.destroy$.next();
    this.destroy$.complete();
    this.abortController?.abort();
  }

   

  // Chat(): void {
  //   const text = this.message.trim();
  //   if (!text || !this.hasCredits()) return;
  //   this.message = '';

  //   const userMsg: Message = {
  //     id: crypto.randomUUID(),
  //     role: 'user',
  //     content: text,
  //     sources: null,
  //     created_at: new Date().toISOString(),
  //   };
  //   this.store.dispatch(A.addOptimisticUserMessage({ msg: userMsg }));

  //   if (!this.chatId) {
  //     localStorage.setItem('_SHOW_TEMP_', 'true');
  //     this.store.dispatch(
  //       A.createConversation({ externalUserId: this.externalUserId, message: text })
  //     );
  //     return;
  //   }

  //   if (this.useStreaming) {
  //     this.sendStreaming(this.chatId, text);
  //   } else {
  //     this.store.dispatch(
  //       A.sendMessage({
  //         externalUserId: this.externalUserId,
  //         sessionId: this.chatId,
  //         message: text,
  //       })
  //     );
  //   }
  // }


   Chat(): void {
    const text = this.message.trim();
    if (!text || !this.hasCredits() || this.busy) return; // what was typed stays in the box

    this.checking = true;
    this.billing
      .ensureCredits(text.length)
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.checking = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe((ok) => {
        if (ok) this.sendChat(text); // if not ok, message stays in the textbox
      });
  }

   private sendChat(text: string): void {
    // Clear the box, but keep anything typed while the credits were being checked
    if (this.message.trim() === text) this.message = '';

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: text,
      sources: null,
      created_at: new Date().toISOString(),
    };
    this.store.dispatch(A.addOptimisticUserMessage({ msg: userMsg }));

    if (!this.chatId) {
      localStorage.setItem('_SHOW_TEMP_', 'true');
      this.store.dispatch(A.createConversation({ externalUserId: this.externalUserId, message: text }));
      return;
    }

    // Streaming or not is decided in the effect (environment.chatStreaming)
    this.store.dispatch(
      A.sendMessage({ externalUserId: this.externalUserId, sessionId: this.chatId, message: text })
    );
  }

  

  // regenerate(): void {
  //   if (!this.chatId || !this.hasCredits()) return;
  //   const sessionId = this.chatId;
  //   const lastUser = [...this.messagesWithHtml].reverse().find((m) => m.role === 'user')?.content ?? '';

  //   this.billing.ensureCredits(lastUser.length).subscribe((ok) => {
  //     if (ok) this.store.dispatch(A.regenerateResponse({ sessionId }));
  //   });
  // }




  regenerate(): void {
    if (!this.chatId || !this.hasCredits() || this.busy) return;
    this.store.dispatch(A.regenerateResponse({ sessionId: this.chatId }));
  }

  giveFeedback(msg: MsgWithHtml, rating: 'up' | 'down'): void {
    if (!this.chatId || msg.feedbackRating) return;
    this.store.dispatch(
      A.submitFeedback({ sessionId: this.chatId, messageId: msg.id, rating })
    );
  }

  // Next page of a list-style answer (POST /chat/more)
  showMore(msg: MsgWithHtml): void {
    if (!msg.hasMore || msg.loadingMore || !this.hasCredits()) return;
    this.store.dispatch(
      A.showMoreResults({ externalUserId: this.externalUserId, messageId: msg.id })
    );
  }

  deleteMessage(messageId: string): void {
    if (!this.chatId) return;
    this.store.dispatch(A.deleteMessage({ sessionId: this.chatId, messageId }));
  }

  startRename(): void { this.editingTitle = true; }

  saveRename(): void {
    if (!this.chatId || !this.titleInput.trim()) { this.editingTitle = false; return; }
    this.store.dispatch(A.renameSession({ sessionId: this.chatId, title: this.titleInput.trim() }));
    this.editingTitle = false;
  }

  deleteSession(): void {
    if (!this.chatId) return;
    if (confirm('Delete this chat?')) {
      this.store.dispatch(A.deleteSession({ sessionId: this.chatId }));
    }
  }

  exportChat(format: 'json' | 'txt' = 'json'): void {
    if (!this.chatId) return;
    this.store.dispatch(A.exportSession({ sessionId: this.chatId, format }));
  }

  loadMore(): void {
    if (!this.chatId || this.loadingOlder || !this.hasMoreSig()) return;
    const el = this.scrollContainer?.nativeElement;
    this.prevScrollHeight = el?.scrollHeight ?? 0;
    this.prevScrollTop = el?.scrollTop ?? 0;
    this.loadingOlder = true;
    // Safety: if the request fails, allow another try
    clearTimeout(this.loadingOlderTimer);
    this.loadingOlderTimer = setTimeout(() => (this.loadingOlder = false), 10000);
    this.store.dispatch(A.loadMoreMessages({ sessionId: this.chatId }));
  }

  // Reaching the top of the chat loads the older messages
  onChatScroll(): void {
    const el = this.scrollContainer?.nativeElement;
    if (el && el.scrollTop < 80) this.loadMore();
  }

  resizeTextarea(el: HTMLTextAreaElement): void {
    el.style.height = 'auto';
    el.style.overflowY = 'hidden';
    const max = 24 * 10;
    el.style.height = el.scrollHeight <= max ? `${el.scrollHeight}px` : `${max}px`;
    el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden';
  }

  scrollToBottom(): void {
    try {
      this.scrollContainer.nativeElement.scrollTop =
        this.scrollContainer.nativeElement.scrollHeight;
    } catch { }
  }

  // rec_type -> base URL (OP, FN, BL, SP, DL, VD, JB, FA, NS, CR, US-OP), from environment
  private readonly URL_MAP: Record<string, string> = environment.urlObj();

  // Build a source link: urlObj()[rec_type] + friendly_url (rec_type missing -> OP)
  private sourceUrl(s: any): string | null {
    const meta = s?.metadata;
    const slug = String(meta?.friendly_url ?? '').trim();
    if (!slug) return null;
    const type = String(meta?.rec_type ?? 'OP').trim().toUpperCase() || 'OP';
    const base = this.URL_MAP[type];
    return base ? base + slug : null;
  }

  // All sources that have a valid link
  private buildSourceList(sources: any[] | null | undefined): { title: string; url: string }[] {
    return ((sources ?? []) as any[])
      .map((s) => ({ title: String(s?.title ?? s?.heading ?? s?.metadata?.friendly_url ?? ''), url: this.sourceUrl(s) }))
      .filter((s): s is { title: string; url: string } => !!s.url)
      // the API often returns the same source more than once: keep each link once
      .filter((s, i, all) => all.findIndex((x) => x.url === s.url) === i);
  }

  toHtml(content: string, sources: any[] = []): SafeHtml {
    const fixed = content
      .replace(/^\*\*Title:\*\*\s*(.+)$/gm, '# $1')
      .replace(/^\*\*([A-Z\s]+)\*\*$/gm, '## $1');

    let html = marked.parse(fixed) as string;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    this.layoutResults(doc);
    if (sources?.length) this.linkSources(doc, sources);
    html = doc.body.innerHTML;

    return this.sanitizer.bypassSecurityTrustHtml(html);
  }

  // True if the text is a date before today. The API sends month/day/year; the deadline day
  // itself is still open. Anything that is not just a date ("Ongoing") is never expired.
  private isPastDate(text: string): boolean {
    const t = text.trim().replace(/\.$/, '');
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
    const date = m ? new Date(+m[3], +m[1] - 1, +m[2]) : /^[A-Za-z0-9 ,]+ \d{4}$/.test(t) ? new Date(t) : null;
    if (!date || isNaN(date.getTime())) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return date < today;
  }

  // Result lists come as one paragraph per item: title, then "**Type:** … **Deadline Date:** …".
  // Split every item into title, type, description, areas and dates (styles: .ffn-result).
  private layoutResults(doc: Document): void {
    const labelOf = (n: Node): string | null => {
      if (!(n instanceof HTMLElement) || !/^(STRONG|B)$/.test(n.tagName)) return null;
      const m = /^([^:]{2,40}):$/.exec(n.textContent?.trim() ?? '');
      return m ? m[1].trim() : null;
    };
    const make = (tag: string, cls: string, nodes: (Node | string)[] = []) => {
      const el = doc.createElement(tag);
      el.className = cls;
      el.append(...nodes);
      return el;
    };
    const textOf = (nodes: Node[]) => nodes.map((n) => n.textContent ?? '').join('').trim();

    for (const li of Array.from(doc.body.querySelectorAll<HTMLElement>('li'))) {
      if (li.querySelector('ul, ol, table, pre') || li.parentElement?.closest('li')) continue;

      // Everything in the item on one level (loose lists wrap the text in <p>)
      const flat: Node[] = [];
      li.childNodes.forEach((n) => {
        if (n instanceof HTMLElement && n.tagName === 'P') flat.push(...Array.from(n.childNodes), doc.createTextNode(' '));
        else flat.push(n);
      });

      const title: Node[] = [];
      const fields: { label: string; nodes: Node[] }[] = [];
      for (const n of flat) {
        const label = labelOf(n);
        if (label) fields.push({ label, nodes: [] });
        else if (n instanceof HTMLElement && n.tagName === 'BR') (fields.at(-1)?.nodes ?? title).push(doc.createTextNode(' '));
        else (fields.at(-1)?.nodes ?? title).push(n);
      }
      const isResult = fields.length >= 2 || /^type$/i.test(fields[0]?.label ?? '');
      if (!isResult || !textOf(title)) continue;

      const type: HTMLElement[] = [];
      const body: HTMLElement[] = [];
      const areas: HTMLElement[] = [];
      const meta: HTMLElement[] = [];
      for (const { label, nodes } of fields) {
        const text = textOf(nodes);
        if (!text) continue;
        if (/^type$/i.test(label)) {
          type.push(make('span', 'ffn-result-type', [text.replace(/^grant\s*\/\s*opportunity$/i, 'Opportunity')]));
        } else if (/description|summary/i.test(label)) {
          body.push(make('div', 'ffn-result-desc', nodes));
        } else if (/^areas? of interest/i.test(label)) {
          const tags = text.split('|').map((t) => t.trim()).filter(Boolean);
          areas.push(
            make('div', 'ffn-result-areas', [
              make('span', 'ffn-result-label', [`${label}:`]),
              ...tags.map((t) => make('span', 'ffn-result-tag', [t])),
            ])
          );
        } else {
          const expired = /deadline/i.test(label) && this.isPastDate(text);
          if (expired) nodes.push(doc.createTextNode(' (Expired)'));
          meta.push(make('span', expired ? 'ffn-result-field ffn-expired' : 'ffn-result-field', [make('span', 'ffn-result-label', [`${label}:`]), ' ', ...nodes]));
        }
      }

      li.replaceChildren(
        make('div', 'ffn-result-title', title),
        ...type,
        ...body,
        ...areas,
        ...(meta.length ? [make('div', 'ffn-result-meta', meta)] : [])
      );
      li.classList.add('ffn-result');
      li.parentElement?.classList.add('ffn-results');
    }

    // Answers written as "Deadline: 12/31/2026" bullets instead of result items
    doc.body.querySelectorAll<HTMLElement>('li:not(.ffn-result)').forEach((li) => {
      const m = /^[^:]*deadline[^:]*:\s*(.+)$/i.exec(li.textContent?.trim() ?? '');
      if (!m || li.querySelector('ul, ol') || !this.isPastDate(m[1])) return;
      li.classList.add('ffn-expired');
      li.append(' (Expired)');
    });

    // Pages added by "Show more" are separate lists: keep counting instead of starting at 1 again
    let count = 0;
    doc.body.querySelectorAll<HTMLOListElement>('ol.ffn-results').forEach((ol) => {
      if (count && ol.start <= 1) ol.start = count + 1;
      count = ol.start - 1 + ol.children.length;
    });
  }

  // Words used to compare a heading with a source title (generic words ignored)
  private titleTokens(text: string): Set<string> {
    const stop = new Set([
      'the', 'an', 'of', 'for', 'and', 'in', 'to', 'call', 'calls',
      'application', 'applications', 'open', 'now', 'new', 'grant', 'grants',
    ]);
    return new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 1 && !stop.has(w))
    );
  }

  // Share of the heading's words that are found in the source title (0 to 1)
  private matchScore(heading: string, title: string): number {
    const h = this.titleTokens(heading);
    const t = this.titleTokens(title);
    if (!h.size) return 0;
    let hit = 0;
    h.forEach((w) => t.has(w) && hit++);
    return hit / h.size;
  }

  private linkSources(doc: Document, sources: any[]): void {
    const list = this.buildSourceList(sources);
    if (!list.length) return;

    // Candidates: headings (h1-h4) and the bold title of a TOP-LEVEL list item.
    // and the title of a result (see layoutResults).
    // Labels like "Deadline:" / "Who it's for:" are never linked.
    const isLabel = (el: HTMLElement) => /:\s*$/.test(el.textContent?.trim() ?? '');
    const headings = Array.from(doc.body.querySelectorAll<HTMLElement>('h1, h2, h3, h4')).filter(
      (el) => !!el.textContent?.trim() && !isLabel(el)
    );
    const itemTitles = Array.from(
      doc.body.querySelectorAll<HTMLElement>('li > strong:first-child, li > p:first-child > strong:first-child, .ffn-result-title')
    ).filter((el) => {
      if (el.classList.contains('ffn-result-title')) return true;
      if (!el.textContent?.trim() || isLabel(el)) return false;
      const li = el.closest('li');
      if (li?.parentElement?.closest('li')) return false; // skip nested list items
      // must START the item ("1. **Grant name**"), not a bold word mid-sentence ("A **Kenya** grant")
      let prev = el.previousSibling;
      while (prev) {
        if ((prev.textContent ?? '').trim()) return false;
        prev = prev.previousSibling;
      }
      return true;
    });
    // Keep document order
    const nodes = [...headings, ...itemTitles].sort((a, b) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
    );

    const used = new Set<number>();
    const assigned = new Map<HTMLElement, number>();

    // Step 0: a result has the exact title of its source
    const norm = (t: string | null) => (t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    for (const el of itemTitles) {
      const i = list.findIndex((s, n) => !used.has(n) && norm(s.title) === norm(el.textContent));
      if (i < 0) continue;
      assigned.set(el, i);
      used.add(i);
    }

    // Step 1: match by title words (any candidate)
    for (const el of nodes) {
      if (assigned.has(el)) continue;
      let best = -1;
      let bestScore = 0;
      list.forEach((s, i) => {
        if (used.has(i)) return;
        const score = this.matchScore(el.textContent ?? '', s.title);
        if (score > bestScore) { bestScore = score; best = i; }
      });
      // a title that already has a link is changed only for a sure match
      if (best >= 0 && bestScore >= (el.querySelector('a') ? 0.8 : 0.5)) {
        assigned.set(el, best);
        used.add(best);
      }
    }

    // Step 2: remaining sources go in order to the grant titles. If the answer lists grants
    // as list items, only those get them (so intro headings like "Quick question" stay plain);
    // otherwise the headings get them.
    const fallback = itemTitles.length ? itemTitles : headings;
    for (const el of fallback) {
      // results match by title only: a wrong link is worse than no link
      if (assigned.has(el) || el.classList.contains('ffn-result-title')) continue;
      const next = list.findIndex((_, i) => !used.has(i));
      if (next < 0) break;
      assigned.set(el, next);
      used.add(next);
    }

    assigned.forEach((i, el) => {
      const existing = el.querySelector('a');
      if (existing) {
        existing.href = list[i].url;
        existing.target = '_blank';
        existing.rel = 'noopener noreferrer';
        return;
      }
      const a = doc.createElement('a');
      a.href = list[i].url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      while (el.firstChild) a.appendChild(el.firstChild);
      el.appendChild(a);
    });
  }


  isLastAssistantMsg(msg: MsgWithHtml): boolean {
    const list = this.messagesWithHtml.filter((m) => m.role === 'assistant');
    return list.length > 0 && list[list.length - 1].id === msg.id;
  }

    sourceLinks(msg: MsgWithHtml): { title: string; url: string }[] {
    return this.buildSourceList(msg.sources);
  }

  // Sources list is hidden by default; these ids are expanded
  private openSources = new Set<string>();

  isSourcesOpen(msg: MsgWithHtml): boolean {
    return this.openSources.has(msg.id);
  }

  toggleSources(msg: MsgWithHtml): void {
    if (this.openSources.has(msg.id)) this.openSources.delete(msg.id);
    else this.openSources.add(msg.id);
  }

  trackById(_: number, msg: Message): string {
    return msg.id;
  }
}
