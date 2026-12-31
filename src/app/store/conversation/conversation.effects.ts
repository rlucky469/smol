import { Injectable, inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { Store } from '@ngrx/store';
import { Router } from '@angular/router';
import { catchError, exhaustMap, map, mergeMap, of, switchMap, tap, withLatestFrom } from 'rxjs';

import * as A from './conversation.actions';
import { ChatActions } from '../chat/chat.actions';
import { WalletActions } from '../wallet/wallet.actions';
import { chargeActions } from '../wallet/wallet.utils';
import { ConversationService } from '../../core/services/conversation';
import { Message } from './conversation.models';
import { selectMessages, selectNextBefore } from './conversation.selectors';
import { Toast } from '../../core/services/toast';
import { environment } from '../../../environments/environment';

const PAGE_SIZE = environment.chatMessagesPageSize ?? 50;
const FETCH_LIMIT = environment.chatMessagesFetchLimit ?? 500;

// Cursor for the next (older) page. The API gives it as next_before (null = no older messages);
// it is sent back as ?before= on the next call. Only if the field is missing entirely, fall back to
// the created_at of the oldest message when the page came back full.
function nextCursor(res: any, items: any[]): string | null {
  if (res && 'next_before' in res) return res.next_before || null;
  if (items.length < PAGE_SIZE) return null;
  return items[0]?.created_at ?? null; // items are sorted oldest first
}

// The page can come newest-first; the chat shows oldest at the top, newest at the bottom.
function oldestFirst(items: any[]): any[] {
  return items
    .map((it, i) => ({ it, i, t: Date.parse(it?.created_at) || 0 }))
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .map((x) => x.it);
}

// has_more + next_cursor come with chat answers, saved messages and the stream's done event.
// Without a cursor there is nothing to ask for, so no button.
function moreInfo(res: any): Pick<Message, 'hasMore' | 'nextCursor'> {
  const nextCursor = res?.next_cursor || null;
  return { hasMore: !!res?.has_more && !!nextCursor, nextCursor };
}

function toMsg(item: any): Message {
  return {
    id: item.id,
    role: (item.role as string).toLowerCase() as 'user' | 'assistant',
    content: item.content,
    sources: item.sources ?? null,
    created_at: item.created_at,
    feedbackRating: null,
    ...moreInfo(item),
  };
}

@Injectable()
export class ConversationEffects {
  private actions$ = inject(Actions);
  private svc = inject(ConversationService);
  private store = inject(Store);
  private router = inject(Router);
  private toast = inject(Toast);

  // Load messages.
  // The API's paging is oldest-first: ?limit=5 returns the FIRST 5 messages of the chat (not the
  // last 5), so a long chat showed old messages and the latest reply was missing. Until the API
  // returns newest-first, the whole chat (up to FETCH_LIMIT) is fetched once and the reducer
  // shows only the newest PAGE_SIZE; scrolling up reveals more without another call.
  loadConversation$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.loadConversation),
      switchMap(({ sessionId }) =>
        this.svc.getMessages(sessionId, FETCH_LIMIT).pipe(
          map((res) => {
            const items = oldestFirst((res?.items ?? []) as any[]);
            return A.loadConversationSuccess({
              messages: items.map(toMsg),
              nextBefore: nextCursor(res, items),
            });
          }),
          catchError((error) => of(A.loadConversationFailure({ error })))
        )
      )
    )
  );

  // Load more: handled in the reducer (older messages are already loaded)

  //  Create session
  createConversation$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.createConversation),
      switchMap(({ externalUserId, message }) =>
        this.svc.createSession(message.slice(0, 60)).pipe(
          mergeMap((session) => {
            const sessionId = session.id;
            return [
              A.setCurrentSession({ sessionId }),
              A.sendMessage({ externalUserId, sessionId, message }),
            ];
          }),
          catchError((error) => of(A.sendMessageFailure({ error })))
        )
      )
    )
  );

  redirectAfterCreate$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(A.setCurrentSession),
        tap(({ sessionId }) => {
          if (!this.router.url.includes(sessionId)) {
            this.router.navigate(['/app', sessionId]);
          }
        })
      ),
    { dispatch: false }
  );

  //  Send message → show answer + bill the usage
  sendMessage$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.sendMessage),
      // mergeMap, not switchMap: another message must never cancel an answer that is on its way
      mergeMap(({ externalUserId, sessionId, message }) =>
        environment.chatStreaming
          ? this.streamAnswer(externalUserId, sessionId, message)
          : this.svc.chat(externalUserId, sessionId, message).pipe(
          mergeMap((res) => {
            const assistantMsg: Message = {
              id: res.id,
              role: 'assistant',
              content: res.answer,
              sources: res.sources ?? null,
              created_at: new Date().toISOString(),
              feedbackRating: null,
              ...moreInfo(res),
            };
             return [
              A.streamDone({ sessionId, assistantMsg }),
              ...chargeActions('Chat', message, res, res.id),
            ];
          }),
          catchError((error) => of(A.sendMessageFailure({ sessionId, error })))
        )
      )
    )
  );

  // Streaming answer: tokens go to the screen as they arrive. When the stream ends, the saved
  // message is read back from the API, because the stream has no message id and no sources
  // (sources are needed for the title links and the Sources list).
  private streamAnswer(externalUserId: string, sessionId: string, message: string) {
    let text = '';
    return this.svc.stream(externalUserId, sessionId, message).pipe(
      mergeMap((ev) => {
        if (ev.type === 'token') {
          text += ev.text;
          return of(A.streamChunk({ sessionId, chunk: ev.text }));
        }
        const usage = ev.data ?? {};
        // The API pages oldest-first, so read the whole chat and take the newest assistant
        // message, and use it only if it is the answer that was just streamed.
        return this.svc.getMessages(sessionId, FETCH_LIMIT).pipe(
          map((res) => {
            const items = oldestFirst((res?.items ?? []) as any[]).map(toMsg);
            const last = [...items].reverse().find((m) => m.role === 'assistant') ?? null;
            const norm = (t: string) => (t ?? '').replace(/\s+/g, ' ').trim();
            return last && norm(last.content) === norm(text) ? last : null;
          }),
          catchError(() => of(null)),
          mergeMap((saved) => {
            const assistantMsg: Message = saved
              ? {
                  ...saved,
                  content: saved.content || text,
                  ...(usage.next_cursor ? moreInfo(usage) : {}),
                }
              : {
                  id: usage.id ?? crypto.randomUUID(),
                  role: 'assistant',
                  content: text,
                  sources: usage.sources ?? null,
                  created_at: new Date().toISOString(),
                  feedbackRating: null,
                  unsaved: !usage.id,
                  ...moreInfo(usage),
                };
            return [
              A.streamDone({ sessionId, assistantMsg }),
              ...chargeActions('Chat', message, usage, assistantMsg.id, text),
            ];
          })
        );
      }),
      catchError((error) => of(A.sendMessageFailure({ sessionId, error })))
    );
  }

  // Say it when an answer could not be loaded (before, the typing dots just disappeared)
  sendFailed$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(A.sendMessageFailure),
        tap(() => this.toast.danger('Could not get an answer. Please try again.', 4000))
      ),
    { dispatch: false }
  );

  // Regenerate → also billed
  regenerate$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.regenerateResponse),
      withLatestFrom(this.store.select(selectMessages)),
      switchMap(([{ sessionId }, messages]) => {
        const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
        return this.svc.regenerate(sessionId).pipe(
          mergeMap((res) => {
            const assistantMsg: Message = {
              id: res.id ?? crypto.randomUUID(),
              role: 'assistant',
              content: res.answer,
              sources: res.sources ?? null,
              created_at: new Date().toISOString(),
              feedbackRating: null,
              ...moreInfo(res),
            };
           return [
              A.regenerateSuccess({ sessionId, assistantMsg }),
              ...chargeActions('Chat', lastUserMsg, res, res.id),
            ];
          }),
          catchError((error) => of(A.sendMessageFailure({ sessionId, error })))
        );
      })
    )
  );


  // Show more → next page of the same list, added to the same message
  showMoreResults$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.showMoreResults),
      withLatestFrom(this.store.select(selectMessages)),
      mergeMap(([{ externalUserId, messageId }, messages]) => {
        const idx = messages.findIndex((m) => m.id === messageId);
        const msg = messages[idx];
        if (!msg?.nextCursor) return of(A.showMoreResultsFailure({ messageId }));
        const question =
          messages.slice(0, idx).reverse().find((m) => m.role === 'user')?.content ?? '';

        return this.svc
          .chatMore(externalUserId, msg.nextCursor, msg.unsaved ? undefined : messageId)
          .pipe(
            mergeMap((res) => {
              const { hasMore, nextCursor } = moreInfo(res);
              return [
                A.showMoreResultsSuccess({
                  messageId,
                  answer: res?.answer ?? '',
                  sources: res?.sources ?? [],
                  hasMore: !!hasMore,
                  nextCursor: nextCursor ?? null,
                }),
                // Billed like every other call, but only if a model was really used
                ...(res?.usage?.calls?.length ? chargeActions('Chat', question, res) : []),
              ];
            }),
            catchError(() => {
              this.toast.danger('Could not load more results. Please try again.', 3000);
              return of(A.showMoreResultsFailure({ messageId }));
            })
          );
      })
    )
  );

  deleteMessage$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.deleteMessage),
      mergeMap(({ sessionId, messageId }) =>
        this.svc.deleteMessage(sessionId, messageId).pipe(
          map(() => {
            this.toast.success('Message deleted', 2000);
            return A.deleteMessageSuccess({ messageId });
          }),
          catchError(() => {
            this.toast.danger('Failed to delete message', 3000);
            return of(A.deleteMessageFailure({ messageId }));
          })
        )
      )
    )
  );

  // Feedback
  submitFeedback$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.submitFeedback),
      mergeMap(({ sessionId, messageId, rating, comment }) =>
        this.svc.submitFeedback(sessionId, messageId, rating, comment).pipe(
          map(() => {
            this.toast.success(
              rating === 'up' ? 'Thanks for the feedback!' : 'Feedback noted',
              2000
            );
            return A.submitFeedbackSuccess({ messageId, rating });
          }),
          catchError((error) => of(A.loadConversationFailure({ error })))
        )
      )
    )
  );

  // Rename session — sidebar title updates too
  renameSession$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.renameSession),
      mergeMap(({ sessionId, title }) =>
        this.svc.renameSession(sessionId, title).pipe(
          map(() => {
            this.toast.success('Chat renamed successfully', 2000);
            return ChatActions.updateChatTitle({ id: sessionId, title });
          }),
          catchError(() => {
            this.toast.danger('Failed to rename chat', 3000);
            return of(A.loadConversationFailure({ error: 'rename failed' }));
          })
        )
      )
    )
  );

  // Delete session
  deleteSession$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.deleteSession),
      map(({ sessionId }) => ChatActions.deleteChat({ chatId: sessionId }))
    )
  );

  // New session → add to sidebar
  addNewSessionToSidebar$ = createEffect(() =>
    this.actions$.pipe(
      ofType(A.setCurrentSession),
      map(({ sessionId }) =>
        ChatActions.addNewSession({
          id: sessionId,
          title: 'New Chat',
          updated_at: new Date().toISOString(),
        })
      )
    )
  );

  // Export
  exportSession$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(A.exportSession),
        mergeMap(({ sessionId, format }) =>
          this.svc.exportSession(sessionId, format).pipe(
            tap((blob) => {
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `chat-${sessionId}.${format}`;
              a.click();
              URL.revokeObjectURL(url);
              this.toast.success('Chat exported', 2000);
            }),
            catchError(() => {
              this.toast.danger('Export failed', 3000);
              return of(null);
            })
          )
        )
      ),
    { dispatch: false }
  );
}
