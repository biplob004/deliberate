import { defineContentScript } from 'wxt/utils/define-content-script';
import { CARD_SELECTOR, CONTINUATION_SELECTOR, findCards, type Card } from '@/lib/youtube';
import { activeCategory, categories as categoriesSetting, focusMode, lightMode, model } from '@/lib/settings';
import { send } from '@/lib/messages';
import { Priority } from '@/lib/scheduler';
import { destroyBar, renderBar, type BarState } from './bar';
import { extensionAlive, isContextGone } from '@/lib/context';

/** Attributes Focus mode puts on cards and on <html>. */
const A = {
  focus: 'data-dlb-focus', // <html>: "on" | "off"
  active: 'data-dlb-active', // <html>: present while a category is picked
  loadMore: 'data-dlb-load-more', // <html>: present while loading one more batch
  key: 'data-dlb-key', // card: video id
  cat: 'data-dlb-cat', // card: its category
  label: 'data-dlb-label', // card: text on the placeholder
  show: 'data-dlb-show', // card: in the picked category
} as const;

const UNSORTED = 'Unsorted';
const RETRY_MS = 30_000;

/**
 * Masking CSS, built from the same card selectors that lib/youtube.ts uses.
 * A masked card keeps its size (so the page doesn't shrink), hides everything
 * inside it, can't be clicked, and shows only its category label.
 */
function focusCss(): string {
  const masked = `html[${A.focus}="on"] :is(${CARD_SELECTOR}):not([${A.show}]):not([${A.show}] *)`;
  return `
${masked} { position: relative !important; pointer-events: none !important; }
${masked} > * { visibility: hidden !important; }
${masked}::after {
  content: attr(${A.label}); position: absolute; inset: 4px; min-height: 48px;
  display: flex; align-items: center; justify-content: center; text-align: center;
  padding: 8px; box-sizing: border-box; border-radius: 12px;
  background: #eef0ec; color: #5d6359; font: 500 14px/1.3 Roboto, Arial, sans-serif;
}
html[dark]${masked.slice(4)}::after { background: #262924; color: #a5ab9f; }
html[${A.focus}="on"][${A.active}] :is(${CARD_SELECTOR}):not([${A.show}]):not([${A.show}] *) { display: none !important; }
html[${A.focus}="on"]:not([${A.loadMore}]) ${CONTINUATION_SELECTOR} { display: none !important; }
`;
}

export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  runAt: 'document_start',

  async main(ctx) {
    if (!extensionAlive()) return;
    const html = document.documentElement;
    const S = {
      focus: true,
      categories: [] as string[],
      active: null as string | null,
      lastError: null as string | null,
    };
    const catOf = new Map<string, string>(); // video id -> category
    const pending = new Set<string>(); // ids being sorted
    const failedAt = new Map<string, number>(); // id -> time of last failure
    const sentPriority = new Map<string, number>(); // id -> priority last requested
    const onScreen = new WeakSet<Element>();

    // Mask before anything paints, using the default (on) until settings load.
    html.setAttribute(A.focus, 'on');
    const style = document.createElement('style');
    style.id = 'deliberate-focus';
    style.textContent = focusCss();
    html.appendChild(style);
    ctx.onInvalidated(() => {
      style.remove();
      destroyBar();
    });

    // ---- which cards are on screen (sorted first) ----
    const seen = new WeakSet<Element>();
    const io = new IntersectionObserver(
      (entries) => {
        let changed = false;
        for (const e of entries) {
          if (e.isIntersecting && !onScreen.has(e.target)) {
            onScreen.add(e.target);
            changed = true;
          } else if (!e.isIntersecting && onScreen.has(e.target)) {
            onScreen.delete(e.target);
          }
        }
        if (changed) schedule();
      },
      { rootMargin: '300px 0px' },
    );
    ctx.onInvalidated(() => io.disconnect());

    // ---- classification requests ----
    function request(card: Card) {
      const priority = onScreen.has(card.el) ? Priority.visible : Priority.offscreen;
      const already = sentPriority.get(card.id);
      if (pending.has(card.id) && (already === undefined || already <= priority)) return;
      const failed = failedAt.get(card.id);
      if (failed && Date.now() - failed < RETRY_MS) return;

      pending.add(card.id);
      sentPriority.set(card.id, priority);
      send('classify', {
        video: { id: card.id, kind: card.kind, title: card.title, channel: card.channel },
        priority,
      })
        .then((res) => {
          if ('category' in res) {
            catOf.set(card.id, res.category);
            failedAt.delete(card.id);
            S.lastError = null;
          } else {
            failedAt.set(card.id, Date.now());
            S.lastError = res.error;
          }
        })
        .catch((e: Error) => {
          failedAt.set(card.id, Date.now());
          S.lastError = /context invalidated/i.test(e.message)
            ? 'Deliberate was updated. Refresh this page.'
            : e.message;
        })
        .finally(() => {
          pending.delete(card.id);
          sentPriority.delete(card.id);
          schedule();
        });
    }

    // ---- applying state to the page ----
    function setAttr(el: Element, name: string, value: string | null) {
      if (value === null) {
        if (el.hasAttribute(name)) el.removeAttribute(name);
      } else if (el.getAttribute(name) !== value) {
        el.setAttribute(name, value);
      }
    }

    let loadingMore: { before: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;

    function scan() {
      timer = undefined;
      if (!S.focus) {
        renderBar(null);
        return;
      }
      const cards = findCards(document);
      const known = new Set(cards.map((c) => c.el));

      // Cards YouTube hasn't filled in yet: masked with a neutral label.
      for (const el of document.querySelectorAll(CARD_SELECTOR)) {
        if (!known.has(el) && !el.parentElement?.closest(CARD_SELECTOR)) {
          setAttr(el, A.key, null);
          setAttr(el, A.cat, null);
          setAttr(el, A.label, '…');
          setAttr(el, A.show, null);
        }
      }

      for (const card of cards) {
        if (!seen.has(card.el)) {
          seen.add(card.el);
          io.observe(card.el);
        }
        let cat = catOf.get(card.id) ?? null;
        if (!cat && failedAt.has(card.id)) cat = UNSORTED;
        if (!catOf.has(card.id)) request(card);

        setAttr(card.el, A.key, card.id); // YouTube reuses card elements: always refresh
        setAttr(card.el, A.cat, cat);
        setAttr(card.el, A.label, cat ?? 'Sorting…');
        setAttr(card.el, A.show, S.active && cat === S.active ? '' : null);
      }
      setAttr(html, A.active, S.active ? '' : null);
      if (loadingMore && cards.length > loadingMore.before) endLoadMore();

      const counts = new Map<string, number>();
      let sorting = 0;
      for (const c of cards) {
        const cat = c.el.getAttribute(A.cat);
        if (cat) counts.set(cat, (counts.get(cat) ?? 0) + 1);
        else sorting++;
      }
      const state: BarState = {
        total: cards.length,
        sorting,
        error: S.lastError && failedAt.size ? S.lastError : null,
        active: S.active,
        chips: [...S.categories, UNSORTED]
          .filter((c) => counts.get(c) || c === S.active)
          .map((c) => ({ name: c, count: counts.get(c) ?? 0 })),
        canLoadMore: !!findContinuation(),
        loadingMore: !!loadingMore,
        hidden: !!document.fullscreenElement || (cards.length === 0 && !S.active),
      };
      renderBar(state, {
        pick: (c) => void activeCategory.setValue(S.active === c ? null : c),
        loadMore,
        openSetup: () => void send('open-setup', {}),
      });
    }

    let timer: number | undefined;
    function schedule() {
      timer ??= ctx.setTimeout(scan, 150);
    }

    // ---- Load more: infinite scroll is off; fetch exactly one batch on request ----
    function findContinuation() {
      return [...document.querySelectorAll(CONTINUATION_SELECTOR)].find((el) => !el.closest('[hidden]'));
    }

    function loadMore() {
      const cont = findContinuation();
      if (!cont || loadingMore) return;
      loadingMore = {
        before: findCards(document).length,
        y: window.scrollY,
        timer: setTimeout(endLoadMore, 10_000),
      };
      html.setAttribute(A.loadMore, '');
      requestAnimationFrame(() => cont.scrollIntoView({ block: 'end' }));
      schedule();
    }

    function endLoadMore() {
      if (!loadingMore) return;
      clearTimeout(loadingMore.timer);
      html.removeAttribute(A.loadMore);
      window.scrollTo({ top: loadingMore.y });
      loadingMore = null;
      schedule();
    }

    // ---- wiring ----
    const observer = new MutationObserver(schedule);
    const start = () => {
      // href changes catch YouTube reusing a card element for a different video.
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
      schedule();
    };
    if (document.body) start();
    else ctx.addEventListener(document, 'DOMContentLoaded', start, { once: true });
    ctx.onInvalidated(() => observer.disconnect());
    ctx.setInterval(schedule, 3000); // retries failures, catches anything missed
    ctx.addEventListener(document, 'fullscreenchange', schedule);

    const applyFocus = () => html.setAttribute(A.focus, S.focus ? 'on' : 'off');
    try {
      [S.focus, S.categories, S.active] = await Promise.all([
        focusMode.getValue(),
        categoriesSetting.getValue(),
        activeCategory.getValue(),
      ]);
    } catch (e) {
      if (isContextGone(e)) return; // an old copy of this script; a newer one is running
      throw e;
    }
    applyFocus();
    schedule();

    const unwatch: (() => void)[] = [];
    ctx.onInvalidated(() => unwatch.forEach((u) => u()));
    unwatch.push(focusMode.watch((v) => {
      S.focus = v;
      applyFocus();
      schedule();
    }));
    unwatch.push(activeCategory.watch((v) => {
      S.active = v; // picked here or in another tab
      schedule();
    }));
    const resort = () => {
      catOf.clear();
      failedAt.clear();
      schedule();
    };
    unwatch.push(categoriesSetting.watch((v) => {
      S.categories = v;
      void activeCategory.setValue(null);
      resort();
    }));
    unwatch.push(model.watch(resort), lightMode.watch(resort));
  },
});
