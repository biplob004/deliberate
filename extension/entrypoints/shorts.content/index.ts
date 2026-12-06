import { defineContentScript } from 'wxt/utils/define-content-script';
import {
  markTextLabelledShorts,
  rewriteShortsLinks,
  shortsHidingCss,
  shortsIdFromUrl,
  watchUrl,
} from '@/lib/youtube';
import { hideShorts, redirectShorts } from '@/lib/settings';

const MARKER = 'data-deliberate-shorts';

export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  runAt: 'document_start',
  allFrames: true,

  async main() {
    const html = document.documentElement;
    const state = { hide: true, redirect: true };

    // Hide immediately with the defaults, before settings load, so Shorts never flash.
    html.setAttribute(MARKER, 'hide');
    const style = document.createElement('style');
    style.id = 'deliberate-shorts';
    style.textContent = shortsHidingCss(MARKER);
    html.appendChild(style);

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
    else document.addEventListener('DOMContentLoaded', start, { once: true });

    // In-app navigations fire this YouTube event; it's also a cheap URL-change hook.
    document.addEventListener('yt-navigate-finish', redirectIfShortsPage);

    [state.hide, state.redirect] = await Promise.all([hideShorts.getValue(), redirectShorts.getValue()]);
    apply();
    hideShorts.watch((v) => {
      state.hide = v;
      apply();
    });
    redirectShorts.watch((v) => {
      state.redirect = v;
      apply();
    });
  },
});
