import { browser } from 'wxt/browser';

/** Native Messaging host name (see companion/internal/selfinstall). */
export const COMPANION_HOST = 'com.deliberate.companion';

export interface ToolStatus {
  ytdlp: string; // version, or "" before the first download
  ffmpeg: boolean;
  jsRuntime: string; // "node", "deno" or ""
}

export interface TranscriptMeta {
  videoId: string;
  title: string;
  channel: string;
  duration: number;
  language: string;
  source: string; // "captions (en)", "auto-captions (en)", "audio"
}

export interface Transcript extends TranscriptMeta {
  text: string;
}

export class CompanionError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type Incoming =
  | { id: string; type: 'hello'; version: string; tools: ToolStatus }
  | { id: string; type: 'ready'; tools: ToolStatus }
  | { id: string; type: 'progress'; msg: string }
  | { id: string; type: 'transcript'; meta: TranscriptMeta; parts: number }
  | { id: string; type: 'text'; seq: number; text: string }
  | { id: string; type: 'error'; code: string; msg: string };

interface Pending {
  onMessage: (m: Incoming) => void;
  reject: (e: Error) => void;
}

/**
 * Connection to the companion app. The browser starts the companion on the
 * first request and stops it when the connection closes (after a short idle
 * time), so nothing runs in the background otherwise.
 */
class Companion {
  private port: Browser.runtime.Port | null = null;
  private pending = new Map<string, Pending>();
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private seq = 0;

  /** True once the user has granted the optional "nativeMessaging" permission. */
  hasPermission() {
    return browser.permissions.contains({ permissions: ['nativeMessaging'] });
  }

  private connect(): Browser.runtime.Port {
    if (this.port) return this.port;
    const port = browser.runtime.connectNative(COMPANION_HOST);
    port.onMessage.addListener((m: Incoming) => this.pending.get(m.id)?.onMessage(m));
    port.onDisconnect.addListener(() => {
      const why = browser.runtime.lastError?.message ?? 'The companion stopped.';
      const notFound = /not found|forbidden|access to the specified native messaging host/i.test(why);
      for (const p of this.pending.values()) {
        p.reject(
          notFound
            ? new CompanionError('COMPANION_MISSING', 'The Deliberate companion isn\'t installed. Open Setup to install it.')
            : new CompanionError('COMPANION_CRASHED', why),
        );
      }
      this.pending.clear();
      this.port = null;
    });
    this.port = port;
    return port;
  }

  private request<T>(
    msg: Record<string, unknown>,
    handle: (m: Incoming, done: (v: T) => void, fail: (e: Error) => void) => void,
    signal?: AbortSignal,
  ): Promise<T> {
    return (async () => {
      if (!(await this.hasPermission())) {
        throw new CompanionError('COMPANION_PERMISSION', 'Ask video isn\'t allowed yet. Open Setup to turn it on.');
      }
      clearTimeout(this.idleTimer);
      const port = this.connect();
      const id = `r${++this.seq}`;
      return await new Promise<T>((resolve, reject) => {
        const finish = () => {
          this.pending.delete(id);
          signal?.removeEventListener('abort', onAbort);
          if (!this.pending.size) this.idleTimer = setTimeout(() => this.disconnect(), 60_000);
        };
        const onAbort = () => {
          port.postMessage({ id: `c${id}`, type: 'cancel', target: id });
          finish();
          reject(new CompanionError('CANCELLED', 'Stopped.'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        this.pending.set(id, {
          onMessage: (m) => {
            if (m.type === 'error') {
              finish();
              reject(new CompanionError(m.code, m.msg));
            } else {
              handle(m, (v) => (finish(), resolve(v)), (e) => (finish(), reject(e)));
            }
          },
          reject: (e) => (finish(), reject(e)),
        });
        port.postMessage({ id, ...msg });
      });
    })();
  }

  disconnect() {
    this.port?.disconnect();
    this.port = null;
  }

  /** Version and tool status. Fails with COMPANION_MISSING if not installed. */
  hello() {
    return this.request<{ version: string; tools: ToolStatus }>({ type: 'hello' }, (m, done) => {
      if (m.type === 'hello') done({ version: m.version, tools: m.tools });
    });
  }

  /** Downloads/updates the companion's tools (yt-dlp, JS runtime). */
  prepare(onProgress: (msg: string) => void) {
    return this.request<ToolStatus>({ type: 'prepare' }, (m, done) => {
      if (m.type === 'progress') onProgress(m.msg);
      else if (m.type === 'ready') done(m.tools);
    });
  }

  /** The video's transcript: captions, or transcribed audio. */
  transcript(
    videoId: string,
    ai: { ollamaUrl: string; model: string },
    onProgress: (msg: string) => void,
    signal?: AbortSignal,
  ): Promise<Transcript> {
    let meta: TranscriptMeta | null = null;
    let parts: string[] = [];
    let received = 0;
    return this.request<Transcript>(
      { type: 'transcript', videoId, ...ai },
      (m, done) => {
        if (m.type === 'progress') onProgress(m.msg);
        else if (m.type === 'transcript') {
          meta = m.meta;
          parts = new Array<string>(m.parts).fill('');
        } else if (m.type === 'text' && meta) {
          parts[m.seq] = m.text;
          if (++received === parts.length) done({ ...meta, text: parts.join('') });
        }
      },
      signal,
    );
  }
}

export const companion = new Companion();
