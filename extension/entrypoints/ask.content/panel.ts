import type { AskEvent } from '@/lib/ask';
import type { Turn } from '@/lib/budget';

/** Earlier turns sent with a question (older ones are dropped, then trimmed to fit). */
const MAX_TURNS_SENT = 6;

export interface PanelActions {
  ask: (videoId: string, question: string, output: 'text' | 'audio', history: Turn[]) => void;
  /** The answer's audio started playing (pause the YouTube video). */
  audioPlaying: () => void;
  /** The Text/Audio choice changed. */
  setOutput: (output: 'text' | 'audio') => void;
  stop: () => void;
  openSetup: () => void;
  /** Seek the current video; false if that video isn't playing on this page. */
  seekTo: (videoId: string, seconds: number) => boolean;
}

interface Video {
  id: string;
  title: string;
}

const INTRO =
  'Ask anything about this video, or get a summary. Deliberate answers from the video\'s captions.';

/** Fix-it links shown under specific errors. */
const SETUP_CODES = new Set(['COMPANION_MISSING', 'COMPANION_PERMISSION', 'OLLAMA_DOWN', 'MODEL_MISSING', 'TOOLS_MISSING']);

const CSS = `
  :host { all: initial; }
  .fab, .panel { font: 14px/1.45 Roboto, Arial, sans-serif; }
  .fab { position: fixed; right: 20px; bottom: 20px; z-index: 2147483001; padding: 12px 20px;
         border: 1.5px solid #0e7490; border-radius: 999px; background: #22d3ee; color: #05262c; cursor: pointer;
         font-weight: 700; font-size: 15px; box-shadow: 0 6px 20px rgba(0,0,0,.35); }
  .fab:hover { background: #67e8f9; }
  [hidden] { display: none !important; }
  .panel { position: fixed; right: 16px; bottom: 16px; z-index: 2147483002; width: 400px;
           max-width: calc(100vw - 32px); max-height: calc(100vh - 96px); display: flex; flex-direction: column;
           background: var(--bg); color: var(--fg); border-radius: 14px; box-shadow: 0 12px 40px rgba(0,0,0,.35);
           overflow: hidden; --bg: #fbfbf8; --fg: #1c1f1b; --muted: #61675d; --line: #e2e4dc; --soft: #eef0ea;
           --accent: #2f6b4f; --accent-fg: #fff; --bad: #b3261e; }
  @media (prefers-color-scheme: dark) {
    .panel { --bg: #1d201c; --fg: #eceee7; --muted: #a3a99d; --line: #31352f; --soft: #2a2e27;
             --accent: #7cc4a0; --accent-fg: #0f2419; --bad: #ff8a80; }
  }
  .head { display: flex; gap: 8px; align-items: flex-start; padding: 12px 14px; border-bottom: 1px solid var(--line); }
  .head .t { flex: 1; min-width: 0; }
  .k { font-size: 12px; color: var(--muted); }
  .v { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .x, .clr { all: unset; cursor: pointer; color: var(--muted); border-radius: 6px; }
  .x { font-size: 20px; line-height: 1; padding: 2px 6px; }
  .clr { font-size: 12px; padding: 3px 8px; }
  .clr:hover, .x:hover { background: var(--soft); }
  .seg { display: flex; border: 1px solid var(--line); border-radius: 999px; overflow: hidden; margin-right: auto; }
  .seg button { all: unset; cursor: pointer; padding: 4px 12px; font-size: 13px; }
  .seg button[aria-pressed="true"] { background: var(--fg); color: var(--bg); }
  audio { width: 100%; margin-top: 6px; }
  .a strong { font-weight: 650; }
  .log { flex: 1; overflow-y: auto; padding: 12px 14px; display: flex; flex-direction: column; gap: 12px; min-height: 70px; }
  .intro { color: var(--muted); font-size: 13px; }
  .q { align-self: flex-end; max-width: 85%; padding: 6px 11px; border-radius: 12px; background: var(--soft); white-space: pre-wrap; }
  .a { white-space: pre-wrap; overflow-wrap: anywhere; }
  .a a { color: var(--accent); text-decoration: none; font-variant-numeric: tabular-nums; }
  .meta, .status { font-size: 12px; color: var(--muted); }
  .status.err { color: var(--bad); }
  .status button { all: unset; cursor: pointer; text-decoration: underline; margin-left: 4px; }
  .foot { border-top: 1px solid var(--line); padding: 10px 14px; display: flex; flex-direction: column; gap: 8px; }
  textarea { box-sizing: border-box; width: 100%; height: 58px; resize: none; padding: 8px 10px; border-radius: 10px;
             border: 1px solid var(--line); background: var(--bg); color: var(--fg); font: 14px Roboto, Arial, sans-serif; }
  .row { display: flex; gap: 8px; justify-content: flex-end; }
  .btn { all: unset; cursor: pointer; padding: 6px 14px; border-radius: 999px; font-weight: 600; font-size: 13px; background: var(--soft); }
  .btn.primary { background: var(--accent); color: var(--accent-fg); }
  .btn[aria-disabled="true"] { opacity: .5; cursor: default; }
  .fab:focus-visible, .btn:focus-visible, .x:focus-visible, .clr:focus-visible, .seg button:focus-visible, textarea:focus-visible, .a a:focus-visible {
    outline: 2px solid var(--accent, #8fd1a8); outline-offset: 2px; }
`;

export class AskPanel {
  private root: ShadowRoot;
  private fab: HTMLButtonElement;
  private panel: HTMLElement;
  private log: HTMLElement;
  private input: HTMLTextAreaElement;
  private askBtn: HTMLElement;
  private sumBtn: HTMLElement;
  private video: Video | null = null;
  private watchVideo: Video | null = null;
  private status: HTMLElement | null = null;
  private busy = false;
  private logs = new Map<string, HTMLElement[]>(); // per-video conversation, kept while the tab is open
  private turns = new Map<string, Turn[]>(); // per-video questions and answers sent as history
  private output: 'text' | 'audio' = 'text';
  private pending: { videoId: string; question: string } | null = null;

  constructor(private readonly actions: PanelActions) {
    const host = document.createElement('deliberate-ask');
    this.root = host.attachShadow({ mode: 'open' });
    this.root.innerHTML = `<style>${CSS}</style>
      <button class="fab" hidden>Ask this video</button>
      <section class="panel" hidden role="dialog" aria-label="Ask video">
        <div class="head">
          <div class="t"><div class="k">Ask video</div><div class="v"></div></div>
          <button class="clr" title="Forget this conversation">Clear</button>
          <button class="x" aria-label="Close">×</button>
        </div>
        <div class="log" aria-live="polite"></div>
        <div class="foot">
          <textarea placeholder="Ask a question about this video…" aria-label="Your question"></textarea>
          <div class="row">
            <div class="seg" role="group" aria-label="Answer as">
              <button data-out="text">Text</button>
              <button data-out="audio">Audio</button>
            </div>
            <button class="btn sum">Summarize</button>
            <button class="btn primary ask">Ask</button>
          </div>
        </div>
      </section>`;
    const $ = <T extends HTMLElement>(s: string) => this.root.querySelector<T>(s)!;
    this.fab = $('.fab');
    this.panel = $('.panel');
    this.log = $('.log');
    this.input = $('textarea');
    this.askBtn = $('.ask');
    this.sumBtn = $('.sum');

    this.fab.addEventListener('click', () => this.watchVideo && this.open(this.watchVideo));
    $('.x').addEventListener('click', () => this.close());
    $('.clr').addEventListener('click', () => this.clear());
    for (const b of this.root.querySelectorAll<HTMLElement>('.seg button')) {
      b.addEventListener('click', () => {
        this.setOutput(b.dataset.out as 'text' | 'audio');
        this.actions.setOutput(this.output);
      });
    }
    this.askBtn.addEventListener('click', () => (this.busy ? this.actions.stop() : this.submit(this.input.value)));
    this.sumBtn.addEventListener('click', () => !this.busy && this.submit(''));
    document.body.appendChild(host);
  }

  /** True if the event happened inside this panel (or its Ask this video button). */
  owns(e: Event): boolean {
    return e.composedPath().includes(this.root.host);
  }

  /**
   * The panel's own keys. Called by the window-level key guard, which stops
   * every key typed in the panel before YouTube's shortcuts can see it (so the
   * text box's own listeners never get them either).
   */
  handleKey(e: KeyboardEvent) {
    if (e.type !== 'keydown' || e.target !== this.root.host || this.root.activeElement !== this.input) {
      if (e.type === 'keydown' && e.key === 'Escape') this.close();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (!this.busy) this.submit(this.input.value);
    } else if (e.key === 'Escape') {
      this.close();
    }
  }

  /** Removes the panel (when this copy of the script is replaced). */
  destroy() {
    this.root.host.remove();
  }

  /** Shows the saved Text/Audio choice. */
  setOutput(output: 'text' | 'audio') {
    this.output = output;
    for (const b of this.root.querySelectorAll<HTMLElement>('.seg button')) {
      b.setAttribute('aria-pressed', String(b.dataset.out === output));
    }
  }

  /** Forgets the current video's conversation. */
  private clear() {
    if (!this.video) return;
    if (this.busy) this.actions.stop();
    this.turns.delete(this.video.id);
    this.logs.delete(this.video.id);
    this.log.replaceChildren(this.el('div', 'intro', INTRO));
  }

  /** The video on the current watch page (shows the "Ask this video" button), or null. */
  setWatchVideo(v: Video | null) {
    this.watchVideo = v;
    this.fab.hidden = !v || !this.panel.hidden;
  }

  open(v: Video) {
    if (this.video?.id !== v.id) {
      if (this.busy) this.actions.stop();
      if (this.video) this.logs.set(this.video.id, [...this.log.children] as HTMLElement[]);
      this.video = v;
      this.root.querySelector('.v')!.textContent = v.title || v.id;
      const saved = this.logs.get(v.id);
      this.log.replaceChildren(...(saved ?? [this.el('div', 'intro', INTRO)]));
    }
    this.panel.hidden = false;
    this.fab.hidden = true;
    this.input.focus();
  }

  close() {
    if (this.busy) this.actions.stop();
    this.panel.hidden = true;
    this.setWatchVideo(this.watchVideo);
  }

  private submit(question: string) {
    if (!this.video) return;
    this.log.querySelector('.intro')?.remove();
    const shown = question.trim() || 'Summarize this video';
    this.log.append(this.el('div', 'q', shown));
    this.pending = { videoId: this.video.id, question: shown };
    this.status = this.el('div', 'status', 'Starting…');
    this.log.append(this.status);
    this.input.value = '';
    this.setBusy(true);
    this.scroll();
    const history = (this.turns.get(this.video.id) ?? []).slice(-MAX_TURNS_SENT);
    this.actions.ask(this.video.id, question, this.output, history);
  }

  /** Progress and results from the background worker. */
  event(e: AskEvent) {
    const status = this.status;
    if (!status) return;
    switch (e.type) {
      case 'progress':
        status.textContent = e.msg;
        break;
      case 'source':
        status.textContent = `Got the transcript from ${e.source}…`;
        break;
      case 'done': {
        const block = this.el('div', '');
        block.append(this.renderAnswer(e.answer, this.video!.id), this.el('div', 'meta', `From ${e.source}`));
        if (e.audio) block.append(this.audioPlayer(e.audio));
        status.replaceWith(block);
        if (this.pending) {
          const list = this.turns.get(this.pending.videoId) ?? [];
          list.push({ q: this.pending.question, a: e.answer });
          this.turns.set(this.pending.videoId, list);
          this.pending = null;
        }
        this.status = null;
        this.setBusy(false);
        break;
      }
      case 'error':
        this.pending = null;
        status.classList.add('err');
        status.textContent = e.msg;
        if (SETUP_CODES.has(e.code)) {
          const b = document.createElement('button');
          b.textContent = 'Open setup';
          b.addEventListener('click', () => this.actions.openSetup());
          status.append(b);
        }
        this.status = null;
        this.setBusy(false);
        break;
    }
    this.scroll();
  }

  /** A player for the spoken answer (WAV). */
  private audioPlayer(base64: string): HTMLAudioElement {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const audio = document.createElement('audio');
    audio.controls = true;
    audio.src = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
    audio.addEventListener('play', () => this.actions.audioPlaying());
    void audio.play().catch(() => {}); // the browser may require a click first
    return audio;
  }

  /**
   * Answer text with light formatting: **bold**, bullets shown as "•", and
   * [m:ss] timestamps as links that seek the video.
   */
  private renderAnswer(raw: string, videoId: string): HTMLElement {
    const div = this.el('div', 'a');
    const text = raw.replace(/^(\s*)[*-] /gm, '$1• ');
    const re = /\*\*(.+?)\*\*|\[(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\]/g;
    let last = 0;
    for (let m: RegExpExecArray | null; (m = re.exec(text)); ) {
      div.append(text.slice(last, m.index));
      last = re.lastIndex;
      if (m[1] !== undefined) {
        div.append(Object.assign(document.createElement('strong'), { textContent: m[1] }));
        continue;
      }
      const secs = (m[2] ? +m[2] * 3600 : 0) + +m[3]! * 60 + +m[4]!;
      const a = document.createElement('a');
      a.href = `/watch?v=${videoId}&t=${secs}s`;
      a.textContent = m[0];
      a.addEventListener('click', (ev) => {
        if (this.actions.seekTo(videoId, secs)) ev.preventDefault();
      });
      div.append(a);
    }
    div.append(text.slice(last));
    return div;
  }

  private setBusy(busy: boolean) {
    this.busy = busy;
    this.askBtn.textContent = busy ? 'Stop' : 'Ask';
    this.sumBtn.setAttribute('aria-disabled', String(busy));
  }

  private scroll() {
    this.log.scrollTop = this.log.scrollHeight;
  }

  private el(tag: string, cls: string, text?: string) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
}
