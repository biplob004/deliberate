import { defineContentScript } from 'wxt/utils/define-content-script';
import { browser } from 'wxt/browser';
import { CARD_SELECTOR, isShortCard, mainVideo, readCard } from '@/lib/youtube';
import { ASK_PORT, send } from '@/lib/messages';
import { askOutput } from '@/lib/settings';
import { extensionAlive } from '@/lib/context';
import type { AskEvent } from '@/lib/ask';
import { AskPanel } from './panel';

const BTN = 'dlb-ask';

/**
 * Card buttons must stay visible and clickable on Focus-mode masked cards,
 * whose children are hidden and click-through; four class selectors outrank
 * the masking rule.
 */
const CSS = `
:is(${CARD_SELECTOR}):has(> .${BTN}) { position: relative !important; }
html :is(${CARD_SELECTOR}) > button.${BTN}.${BTN}.${BTN}.${BTN} {
  visibility: visible !important; pointer-events: auto !important;
  position: absolute !important; top: 8px; right: 8px; z-index: 5;
  display: inline-flex; align-items: center; gap: 6px;
  padding: 7px 14px 7px 12px; border-radius: 999px; cursor: pointer;
  /* Bright cyan with dark text (8.8:1); the teal ring and shadow keep it visible
     on light masked cards as well as on dark thumbnails. */
  background: #22d3ee; color: #05262c; border: 1.5px solid #0e7490;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
  font: 700 14px/1 Roboto, Arial, sans-serif; letter-spacing: 0.01em;
  transition: transform 0.12s ease, background 0.12s ease;
}
html :is(${CARD_SELECTOR}) > button.${BTN}.${BTN}.${BTN}.${BTN}::before {
  content: ''; width: 14px; height: 14px; flex: none; background: currentColor;
  /* speech bubble */
  -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z'/%3E%3C/svg%3E") center / contain no-repeat;
          mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z'/%3E%3C/svg%3E") center / contain no-repeat;
}
html :is(${CARD_SELECTOR}) > button.${BTN}.${BTN}.${BTN}.${BTN}:hover { background: #67e8f9; transform: scale(1.05); }
html :is(${CARD_SELECTOR}) > button.${BTN}.${BTN}.${BTN}.${BTN}:focus-visible { outline: 3px solid #0e7490; outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  html :is(${CARD_SELECTOR}) > button.${BTN}.${BTN}.${BTN}.${BTN} { transition: none; }
  html :is(${CARD_SELECTOR}) > button.${BTN}.${BTN}.${BTN}.${BTN}:hover { transform: none; }
}
`;

function watchPageVideo(): { id: string; title: string } | null {
  if (location.pathname !== '/watch') return null;
  const id = new URLSearchParams(location.search).get('v');
  if (!id) return null;
  const h = document.querySelector('ytd-watch-metadata h1, #title h1');
  return { id, title: (h?.textContent || document.title.replace(/ - YouTube$/, '')).replace(/\s+/g, ' ').trim() };
}

export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  // Early, so the key guard below is registered before YouTube's own shortcuts.
  runAt: 'document_start',

  async main(ctx) {
    if (window.top !== window || !extensionAlive()) return;

    // The panel lives in a shadow root, so to YouTube a key typed in its text
    // box looks like it came from a plain element, and YouTube's shortcuts react
    // (space pauses, k/j/l/f/m and arrows too). Stop such keys at the window,
    // before they travel down to YouTube's listeners; typing still works because
    // stopping an event doesn't cancel the typed character.
    let panelRef: AskPanel | null = null;
    const guard = (e: Event) => {
      if (!panelRef?.owns(e)) return;
      e.stopImmediatePropagation();
      panelRef.handleKey(e as KeyboardEvent);
    };
    for (const type of ['keydown', 'keypress', 'keyup'] as const) {
      ctx.addEventListener(window, type, guard, { capture: true });
    }

    if (!document.body) {
      await new Promise<void>((resolve) => document.addEventListener('DOMContentLoaded', () => resolve(), { once: true }));
    }
    if (!extensionAlive()) return;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.documentElement.appendChild(style);
    ctx.onInvalidated(() => {
      style.remove();
      document.querySelectorAll(`.${BTN}`).forEach((b) => b.remove());
    });

    let port: Browser.runtime.Port | null = null;
    const panel = new AskPanel({
      ask(videoId, question, output, history) {
        port?.disconnect();
        try {
          port = browser.runtime.connect({ name: ASK_PORT });
        } catch {
          panel.event({ type: 'error', code: 'RELOADED', msg: 'Deliberate was updated. Refresh this page.' });
          return;
        }
        const p = port;
        p.onMessage.addListener((e: AskEvent) => {
          panel.event(e);
          if (e.type === 'done' || e.type === 'error') {
            p.disconnect();
            if (port === p) port = null;
          }
        });
        p.onDisconnect.addListener(() => {
          if (port === p) {
            port = null;
            panel.event({ type: 'error', code: 'CANCELLED', msg: 'Stopped.' });
          }
        });
        p.postMessage({ videoId, question, output, history });
      },
      stop() {
        if (!port) return;
        // Closing our own end doesn't fire onDisconnect here, so report it directly.
        port.disconnect();
        port = null;
        panel.event({ type: 'error', code: 'CANCELLED', msg: 'Stopped.' });
      },
      openSetup: () => void send('open-setup', {}),
      audioPlaying: () => mainVideo()?.pause(),
      setOutput: (o) => void askOutput.setValue(o),
      seekTo: (videoId: string, seconds: number) => {
        const v = mainVideo();
        if (watchPageVideo()?.id !== videoId || !v) return false;
        v.currentTime = seconds;
        void v.play();
        return true;
      },
    });

    function addCardButtons() {
      for (const el of document.querySelectorAll(CARD_SELECTOR)) {
        if (el.parentElement?.closest(CARD_SELECTOR)) continue; // outermost card only
        if (el.querySelector(`:scope > .${BTN}`) || isShortCard(el)) continue;
        const card = readCard(el);
        if (!card || card.kind !== 'video') continue; // playlists can't be asked (yet)
        const b = document.createElement('button');
        b.className = BTN;
        b.type = 'button';
        b.textContent = 'Ask';
        b.title = 'Ask about this video';
        b.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const now = readCard(el); // YouTube reuses card elements: read at click time
          if (now && now.kind === 'video') panel.open({ id: now.id, title: now.title });
        });
        el.appendChild(b);
      }
    }

    ctx.onInvalidated(() => {
      port?.disconnect();
      panel.destroy();
    });
    panelRef = panel;
    void askOutput.getValue().then((o) => panel.setOutput(o), () => {});
    ctx.onInvalidated(askOutput.watch((o) => panel.setOutput(o))); // changed in another tab or in settings

    let timer: number | undefined;
    const refresh = () => {
      timer = undefined;
      addCardButtons();
      panel.setWatchVideo(document.fullscreenElement ? null : watchPageVideo());
    };
    const schedule = () => (timer ??= ctx.setTimeout(refresh, 300));
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    ctx.onInvalidated(() => observer.disconnect());
    ctx.addEventListener(document, 'yt-navigate-finish', schedule);
    ctx.addEventListener(document, 'fullscreenchange', schedule);
    refresh();
  },
});
