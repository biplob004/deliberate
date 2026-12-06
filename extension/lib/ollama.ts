import { browser } from 'wxt/browser';

/** Thin client for the parts of Ollama's API that Deliberate uses. */
export class Ollama {
  constructor(readonly base: string) {}

  private url(path: string) {
    return new URL(path, this.base).toString();
  }

  /** Speech for `input` as a WAV file (Ollama's /v1/audio/speech). */
  async speech(model: string, input: string, voice: string, signal?: AbortSignal): Promise<ArrayBuffer> {
    let r: Response;
    try {
      r = await fetch(this.url('/v1/audio/speech'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, input, voice, response_format: 'wav' }),
        signal: signal ?? AbortSignal.timeout(300_000),
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      throw new AiError('OLLAMA_DOWN', `Can't reach Ollama at ${this.base}`);
    }
    if (r.status === 404) throw new AiError('MODEL_MISSING', `Model "${model}" isn't downloaded`);
    if (!r.ok) throw new AiError('OLLAMA_ERROR', `Speech failed (HTTP ${r.status}): ${(await r.text()).slice(0, 200)}`);
    return r.arrayBuffer();
  }

  /** Voices a model can speak with ([] if it can't speak). */
  async voices(model: string): Promise<string[]> {
    const r = await fetch(this.url('/api/show'), { method: 'POST', body: JSON.stringify({ model }) });
    if (!r.ok) return [];
    return ((await r.json()) as { voices?: string[] }).voices ?? [];
  }

  /** Ollama's version, or null if it isn't reachable. */
  async version(): Promise<string | null> {
    try {
      const r = await fetch(this.url('/api/version'), { signal: AbortSignal.timeout(3000) });
      if (!r.ok) return null;
      return ((await r.json()) as { version?: string }).version ?? null;
    } catch {
      return null;
    }
  }

  async hasModel(model: string): Promise<boolean> {
    const r = await fetch(this.url('/api/tags'));
    if (!r.ok) throw new Error(`Ollama HTTP ${r.status}`);
    const { models = [] } = (await r.json()) as { models?: { name: string }[] };
    const want = model.includes(':') ? model : `${model}:latest`;
    return models.some((m) => m.name === model || m.name === want);
  }

  /** Downloads a model, reporting progress (0–1, or null while Ollama is preparing). */
  async pull(model: string, onProgress: (fraction: number | null, status: string) => void, signal?: AbortSignal) {
    const r = await fetch(this.url('/api/pull'), {
      method: 'POST',
      body: JSON.stringify({ model, stream: true }),
      signal,
    });
    if (!r.ok || !r.body) throw new Error(`Ollama HTTP ${r.status}`);
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        const ev = JSON.parse(line) as { status?: string; total?: number; completed?: number; error?: string };
        if (ev.error) throw new Error(ev.error);
        onProgress(ev.total ? (ev.completed ?? 0) / ev.total : null, ev.status ?? '');
      }
    }
  }

  /**
   * One chat completion. Never sets num_ctx: every Deliberate request uses
   * Ollama's default context, because changing it reloads the model each time
   * (and speech/transcription can't change it at all).
   */
  async chat(req: {
    model: string;
    system: string;
    user: string;
    images?: string[];
    /** Earlier turns of a conversation, sent as user/assistant messages before `user`. */
    history?: { q: string; a: string }[];
    format?: object;
    maxTokens?: number;
    temperature?: number;
    signal?: AbortSignal;
  }): Promise<string> {
    let r: Response;
    try {
      r = await fetch(this.url('/api/chat'), {
        method: 'POST',
        body: JSON.stringify({
          model: req.model,
          stream: false,
          keep_alive: '30m',
          format: req.format,
          options: { temperature: req.temperature ?? 0, num_predict: req.maxTokens ?? 256 },
          messages: [
            { role: 'system', content: req.system },
            ...(req.history ?? []).flatMap((t) => [
              { role: 'user', content: t.q },
              { role: 'assistant', content: t.a },
            ]),
            { role: 'user', content: req.user, ...(req.images?.length ? { images: req.images } : {}) },
          ],
        }),
        signal: req.signal ?? AbortSignal.timeout(120_000),
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      throw new AiError(
        (e as Error).name === 'TimeoutError' ? 'TIMEOUT' : 'OLLAMA_DOWN',
        (e as Error).name === 'TimeoutError' ? 'Ollama took too long to answer' : `Can't reach Ollama at ${this.base}`,
      );
    }
    if (r.status === 404) throw new AiError('MODEL_MISSING', `Model "${req.model}" isn't downloaded`);
    if (!r.ok) throw new AiError('OLLAMA_ERROR', `Ollama HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const data = (await r.json()) as { message?: { content?: string } };
    return data.message?.content ?? '';
  }
}

export type AiErrorCode = 'OLLAMA_DOWN' | 'MODEL_MISSING' | 'TIMEOUT' | 'OLLAMA_ERROR';

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** -1, 0 or 1, comparing dotted version numbers ("0.40.13"). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const pb = b.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

const ORIGIN_RULE_ID = 1001;
let originRuleFor: string | null = null;

/** A client for `base`, making sure the Origin rule below covers it first. */
export async function ollamaFor(base: string): Promise<Ollama> {
  if (originRuleFor !== base) {
    await installOllamaOriginRule(base);
    originRuleFor = base;
  }
  return new Ollama(base);
}

/**
 * Ollama answers 403 to requests whose Origin is chrome-extension://…
 * unless OLLAMA_ORIGINS is configured. This rule sets the Origin header to
 * Ollama's own host, only on requests made by this extension, so users
 * don't have to change Ollama's settings.
 */
export async function installOllamaOriginRule(base: string) {
  const u = new URL(base);
  await browser.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [ORIGIN_RULE_ID],
    addRules: [
      {
        id: ORIGIN_RULE_ID,
        priority: 1,
        action: {
          type: 'modifyHeaders',
          requestHeaders: [{ header: 'Origin', operation: 'set', value: `${u.protocol}//${u.hostname}` }],
        },
        condition: {
          urlFilter: `|${u.origin}/`,
          initiatorDomains: [browser.runtime.id],
          resourceTypes: ['xmlhttprequest', 'other'],
        },
      },
    ] as never,
  });
}

export function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
