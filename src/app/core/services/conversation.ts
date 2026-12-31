import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Api } from './api';
import { environment } from '../../../environments/environment';

export type StreamEvent = { type: 'token'; text: string } | { type: 'done'; data: any };

@Injectable({ providedIn: 'root' })
export class ConversationService {
  private baseUrl = environment.chatApiUrl;

  constructor(private api: Api) {}

  // ─Sessions

  createSession(title: string): Observable<{ id: string }> {
    return this.api.apiPost(`${this.baseUrl}sessions`, { title });
  }

  deleteSession(sessionId: string): Observable<void> {
    return this.api.apiDelete(`${this.baseUrl}sessions/${sessionId}`, {});
  }

  renameSession(sessionId: string, title: string): Observable<void> {
    return this.api.apiPatch(`${this.baseUrl}sessions/${sessionId}`, { title });
  }

  exportSession(sessionId: string, format: 'json' | 'txt' = 'json'): Observable<Blob> {
    return this.api.apiGetBlob(`${this.baseUrl}sessions/${sessionId}/export?format=${format}`);
  }

  // ─ Messages
  getMessages(sessionId: string, limit = 50, before?: string): Observable<any> {
    // First call: before = current time (RFC3339, +1 min for clock difference).
    const cursor = before || new Date(Date.now() + 60_000).toISOString();
    const url =
      `${this.baseUrl}sessions/${sessionId}/messages?limit=${limit}&before=${encodeURIComponent(cursor)}`;
    return this.api.apiGet(url);
  }

  deleteMessage(sessionId: string, messageId: string): Observable<void> {
    return this.api.apiDelete(`${this.baseUrl}sessions/${sessionId}/messages/${messageId}`, {});
  }

  submitFeedback(
    sessionId: string,
    messageId: string,
    rating: 'up' | 'down',
    comment = ''
  ): Observable<void> {
    return this.api.apiPost(
      `${this.baseUrl}sessions/${sessionId}/messages/${messageId}/feedback`,
      { rating, comment }
    );
  }

  regenerate(sessionId: string): Observable<any> {
    return this.api.apiPost(`${this.baseUrl}sessions/${sessionId}/regenerate`, {});
  }

  //  Chat
  chat(externalUserId: string, sessionId: string, message: string): Observable<any> {
    return this.api.apiPost(`${this.baseUrl}chat`, {
      external_user_id: externalUserId,
      session_id: sessionId,
      message,
    });
  }

  /**
   * POST /chat/more: next page of a list-style answer. With messageId the page is also added to
   * the saved chat history.
   */
  chatMore(externalUserId: string, cursor: string, messageId?: string): Observable<any> {
    return this.api.apiPost(`${this.baseUrl}chat/more`, {
      cursor,
      external_user_id: externalUserId,
      ...(messageId ? { message_id: messageId } : {}),
    });
  }

  /**
   * POST /chat/stream (Server-Sent Events).
   * Emits { type: 'token', text } for each "message" event and { type: 'done', data } for the final
   * "done" event (finish_reason, usage, has_more, next_cursor). The server sends new lines inside a token as the two
   * characters backslash + n, so they are turned back into real new lines here.
   */
  stream(externalUserId: string, sessionId: string, message: string): Observable<StreamEvent> {
    return new Observable<StreamEvent>((sub) => {
      const ctrl = new AbortController();
      (async () => {
        const res = await fetch(this.getStreamUrl(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            accept: 'text/event-stream',
            'X-API-Key': environment.chatApiKey,
            'X-External-User-Id': externalUserId,
          },
          body: JSON.stringify(this.getStreamBody(externalUserId, sessionId, message)),
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) throw new Error('Stream failed (' + res.status + ')');

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finished = false;
        let carry = '';

        const handle = (raw: string) => {
          let event = 'message';
          const data: string[] = [];
          for (const line of raw.split('\n')) {
            if (line.startsWith('event:')) event = line.slice(6).trim();
            else if (line.startsWith('data:')) data.push(line.slice(line.startsWith('data: ') ? 6 : 5));
          }
          if (!data.length) return;
          const text = data.join('\n');
          if (event === 'done') {
            if (carry) sub.next({ type: 'token', text: carry });
            carry = '';
            let parsed: any = {};
            try { parsed = JSON.parse(text); } catch { }
            finished = true;
            sub.next({ type: 'done', data: parsed });
          } else if (event === 'error') {
            throw new Error(text || 'Stream error');
          } else if (text !== '[DONE]') {
            // A "\" at the end of a token may be the first half of "\n": keep it for the next token
            let t = carry + text;
            carry = '';
            if (/(^|[^\\])(\\\\)*\\$/.test(t)) {
              carry = '\\';
              t = t.slice(0, -1);
            }
            if (t) sub.next({ type: 'token', text: t.replace(/\\n/g, '\n').replace(/\\t/g, '\t') });
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
          let i: number;
          while ((i = buffer.indexOf('\n\n')) >= 0) {
            handle(buffer.slice(0, i));
            buffer = buffer.slice(i + 2);
          }
        }
        if (buffer.trim()) handle(buffer);
        if (!finished) sub.next({ type: 'done', data: {} });
        sub.complete();
      })().catch((err) => {
        if (err?.name !== 'AbortError') sub.error(err);
      });
      return () => ctrl.abort();
    });
  }

  getStreamBody(externalUserId: string, sessionId: string, message: string): object {
    return { external_user_id: externalUserId, session_id: sessionId, message };
  }

  getStreamUrl(): string {
    return `${this.baseUrl}chat/stream`;
  }
}
