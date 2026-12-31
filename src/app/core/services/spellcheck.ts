import { Injectable, signal } from '@angular/core';

/**
 * In-app English spellchecker (Typo.js + Hunspell en_US dictionary in src/assets/spell).
 * Works the same in every browser, even when the browser's own spell check is off.
 */
@Injectable({ providedIn: 'root' })
export class Spellcheck {
  readonly ready = signal(false);

  private typo: any = null;
  private loading: Promise<void> | null = null;
  private cache = new Map<string, boolean>();
  private readonly storageKey = '_SPELL_IGNORE_';
  // Words used on this platform that the dictionary does not know
  private ignore = new Set<string>([
    'ngo', 'ngos', 'csr', 'ffn', 'fundsforngos', 'cso', 'csos', 'cbo', 'cbos', 'un', 'undp',
    'unicef', 'usaid', 'eu', 'ai', 'ok', 'email', 'online', 'website', 'covid',
  ]);

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey) || '[]');
      if (Array.isArray(saved)) saved.forEach((w) => this.ignore.add(String(w).toLowerCase()));
    } catch { }
  }

  /** Loads the script and dictionary once (about 0.5 MB, cached by the browser). */
  load(): Promise<void> {
    if (this.loading) return this.loading;
    this.loading = this.loadScript('assets/spell/typo.js')
      .then(() => (window as any).Typo.load('en_US', { dictionaryPath: 'assets/spell' }))
      .then((t: any) => {
        this.typo = t;
        this.ready.set(true);
      })
      .catch((err) => {
        console.warn('Spellcheck could not load', err);
        this.loading = null;
      });
    return this.loading;
  }

  /** true when the word is fine (or cannot be checked yet). */
  isCorrect(word: string): boolean {
    if (!this.typo) return true;
    if (word.length < 2 || /\d/.test(word) || word === word.toUpperCase()) return true; // short, numbers, ACRONYMS
    const clean = word.replace(/^'+|'+$/g, '');
    const lower = clean.toLowerCase();
    if (this.ignore.has(lower)) return true;
    let ok = this.cache.get(clean);
    if (ok === undefined) {
      ok = this.typo.check(clean) || this.typo.check(lower);
      this.cache.set(clean, ok as boolean);
    }
    return ok as boolean;
  }

  suggest(word: string, limit = 5): string[] {
    if (!this.typo) return [];
    try {
      return this.typo.suggest(word, limit) as string[];
    } catch {
      return [];
    }
  }

  /** "Add to dictionary": remembered in this browser. */
  addWord(word: string): void {
    const lower = word.toLowerCase();
    this.ignore.add(lower);
    this.cache.clear();
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey) || '[]');
      const list = Array.isArray(saved) ? saved : [];
      if (!list.includes(lower)) list.push(lower);
      localStorage.setItem(this.storageKey, JSON.stringify(list));
    } catch { }
  }

  private loadScript(src: string): Promise<void> {
    if ((window as any).Typo) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Failed to load ' + src));
      document.head.appendChild(s);
    });
  }
}
