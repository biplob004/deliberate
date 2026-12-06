import { defineContentScript } from 'wxt/utils/define-content-script';
import {
  markTextLabelledShorts,
  rewriteShortsLinks,
  shortsHidingCss,
  shortsIdFromUrl,
  watchUrl,
} from '@/lib/youtube';
import { hideShorts, redirectShorts } from '@/lib/settings';
import { extensionAlive, isContextGone } from '@/lib/context';

const MARKER = 'data-deliberate-shorts';

export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  runAt: 'document_start',
  allFrames: true,

  async main(ctx) {
    if (!extensionAlive()) return;
    const html = document.documentElement;
    const state = { hide: true, redirect: true };

    // Hide immediately with the defaults, before settings load, so Shorts never flash.
    html.setAttribute(MARKER, 'hide');
    const style = document.createElement('style');
    style.id = 'deliberate-shorts';
    style.textContent = shortsHidingCss(MARKER);
    html.appendChild(style);
    ctx.onInvalidated(() => style.remove());

    function redirectIfShortsPage() {
      if (!state.hide || !state.redirect) return;
      const id = shortsIdFromUrl(location.href);
      if (id) location.replace(watchUrl(id, new URL(location.href)));
    }

    function sweep() {
      markTextLabelledShorts(document);
      if (!state.hide) return;
      if (state.redirect) rewriteShortsLinks(document);
    }

    function apply() {
      html.setAttribute(MARKER, state.hide ? 'hide' : 'off');
      redirectIfShortsPage();
      sweep();
    }

    // YouTube is a single-page app: watch for new content and URL changes.
    let queued = false;
    const observer = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        sweep();
      });
    });
    const start = () => observer.observe(document.body, { childList: true, subtree: true });
    if (document.body) start();
    else ctx.addEventListener(document, 'DOMContentLoaded', start, { once: true });
    ctx.onInvalidated(() => observer.disconnect());

    // In-app navigations fire this YouTube event; it's also a cheap URL-change hook.
    ctx.addEventListener(document, 'yt-navigate-finish', redirectIfShortsPage);

    try {
      [state.hide, state.redirect] = await Promise.all([hideShorts.getValue(), redirectShorts.getValue()]);
    } catch (e) {
      if (isContextGone(e)) return; // an old copy of this script; a newer one is running
      throw e;
    }
    apply();
    ctx.onInvalidated(
      hideShorts.watch((v) => {
        state.hide = v;
        apply();
      }),
    );
    ctx.onInvalidated(
      redirectShorts.watch((v) => {
        state.redirect = v;
        apply();
      }),
    );
  },
});
