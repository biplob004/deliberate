import { defineContentScript } from 'wxt/utils/define-content-script';
import { isAdPlaying, mainVideo, readWatchPage } from '@/lib/youtube';
import { send } from '@/lib/messages';
import { Priority } from '@/lib/scheduler';
import { trackWatchTime } from '@/lib/settings';
import { dayKey } from '@/lib/watchtime';
import { extensionAlive, isContextGone } from '@/lib/context';

const UNSORTED = 'Unsorted';
const TICK_MS = 1000;
const FLUSH_EVERY_S = 15;
/** If a video can't be sorted for this long, its time counts as Unsorted. */
const GIVE_UP_S = 120;

/**
 * Counts how long the main video actually plays (not paused, not during ads)
 * and reports it per category. The category comes from the same sorting as
 * Focus mode, so a video usually already has one from its card.
 */
export default defineContentScript({
  matches: ['*://*.youtube.com/*'],

  async main(ctx) {
    if (window.top !== window || !extensionAlive()) return;
    let enabled: boolean;
    try {
      enabled = await trackWatchTime.getValue();
    } catch (e) {
      if (isContextGone(e)) return; // an old copy of this script; a newer one is running
      throw e;
    }
    ctx.onInvalidated(trackWatchTime.watch((v) => (enabled = v)));

    // The video being counted. It stays the current one in the miniplayer
    // after leaving the watch page, until another watch page opens.
    let current: { id: string; category: string | null; pending: number; unsorted: number } | null = null;
    let sorting = false;
    let last = performance.now();

    function sortCurrent() {
      const page = readWatchPage();
      if (!current || current.category || sorting || !page || page.id !== current.id) return;
      sorting = true;
      const video = { id: page.id, kind: 'video' as const, title: page.title, channel: page.channel };
      send('classify', { video, priority: Priority.visible })
        .then((res) => {
          if (current?.id === video.id && 'category' in res) current.category = res.category;
        })
        .catch(() => {})
        .finally(() => (sorting = false));
    }

    function flush() {
      if (!current || current.pending < 1 || !extensionAlive()) return;
      let category = current.category;
      if (!category) {
        if (current.unsorted < GIVE_UP_S) return; // keep waiting for its category
        category = UNSORTED;
      }
      const seconds = Math.round(current.pending);
      current.pending -= seconds;
      void send('watch-time', { day: dayKey(), category, seconds }).catch(() => {});
    }

    // ctx timers stop when this copy is replaced, so time is never counted twice.
    ctx.setInterval(() => {
      const now = performance.now();
      const elapsed = Math.min((now - last) / 1000, 2); // cap: timers stall in background tabs
      last = now;

      const page = readWatchPage();
      if (page && page.id !== current?.id) {
        flush();
        if (current && !current.category && current.pending >= 1) current.unsorted = GIVE_UP_S; // count what's left
        flush();
        current = { id: page.id, category: null, pending: 0, unsorted: 0 };
      }
      if (!current) return;
      sortCurrent();

      const v = mainVideo();
      const playing = !!v && !v.paused && !v.ended && v.readyState > 2 && !isAdPlaying();
      if (enabled && playing) {
        current.pending += elapsed;
        if (!current.category) current.unsorted += elapsed;
      }
      if (current.pending >= FLUSH_EVERY_S) flush();
    }, TICK_MS);

    // Save what's counted when the tab is hidden or closed.
    ctx.addEventListener(document, 'visibilitychange', () => document.hidden && flush());
    ctx.addEventListener(window, 'pagehide', flush);
    ctx.onInvalidated(flush); // hand over what's counted before stopping
  },
});
