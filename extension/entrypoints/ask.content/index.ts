import { defineContentScript } from 'wxt/utils/define-content-script';
import { browser } from 'wxt/browser';
import { CARD_SELECTOR, isShortCard, readCard } from '@/lib/youtube';
import { ASK_PORT, send } from '@/lib/messages';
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
  padding: 4px 11px; border: 0; border-radius: 999px; cursor: pointer;
  background: rgba(22, 24, 21, 0.86); color: #f1f3ee; font: 500 12px/1.4 Roboto, Arial, sans-serif;
  opacity: 0.88;
}
html :is(${CARD_SELECTOR}) > button.${BTN}.${BTN}.${BTN}.${BTN}:hover { opacity: 1; background: #111; }
html :is(${CARD_SELECTOR}) > button.${BTN}.${BTN}.${BTN}.${BTN}:focus-visible { outline: 2px solid #8fd1a8; outline-offset: 2px; }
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

  main() {
    if (window.top !== window) return;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.documentElement.appendChild(style);

    let port: Browser.runtime.Port | null = null;
    const panel = new AskPanel({
      ask(videoId, question) {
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
        p.postMessage({ videoId, question });
      },
      stop() {
        if (!port) return;
        // Closing our own end doesn't fire onDisconnect here, so report it directly.
        port.disconnect();
        port = null;
        panel.event({ type: 'error', code: 'CANCELLED', msg: 'Stopped.' });
      },
      openSetup: () => void send('open-setup', {}),
      seekTo: (videoId, seconds) => {
        const v = document.querySelector('video');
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

    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      timer = undefined;
      addCardButtons();
      panel.setWatchVideo(document.fullscreenElement ? null : watchPageVideo());
    };
    const schedule = () => (timer ??= setTimeout(refresh, 300));
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    document.addEventListener('yt-navigate-finish', schedule);
    document.addEventListener('fullscreenchange', schedule);
    refresh();
  },
});
