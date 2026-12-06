/**
 * Everything Deliberate knows about YouTube's page structure lives in this
 * file. YouTube changes its markup often; when something breaks, this is the
 * only place to fix, and tests/youtube.test.ts checks it against saved pages.
 */

/** YouTube's "load more results" spinner. Infinite scroll starts when it scrolls into view. */
export const CONTINUATION_SELECTOR = 'ytd-continuation-item-renderer';

/** Thumbnail URL for a video (320×180, enough for classification). */
export const thumbnailUrl = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

/** A YouTube video ID: 11 characters of [A-Za-z0-9_-]. */
export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** Elements that represent one video in feeds, search results and the watch-page sidebar. */
export const CARD_SELECTORS = [
  'ytd-rich-item-renderer',
  'ytd-video-renderer',
  'ytd-grid-video-renderer',
  'ytd-compact-video-renderer',
  'yt-lockup-view-model',
] as const;
export const CARD_SELECTOR = CARD_SELECTORS.join(', ');

/**
 * Shorts links that Deliberate rewrites to /watch keep this attribute, so
 * every feature can still tell they were Shorts.
 */
export const SHORT_MARK = 'data-deliberate-short';

/** Any link that points at a Short (original or rewritten). */
export const SHORT_LINK = `a[href^="/shorts/"], a[href*="youtube.com/shorts/"], a[${SHORT_MARK}]`;

/** Navigation items recognised as Shorts by their text get this attribute. */
export const SHORT_NAV_MARK = 'data-deliberate-short-nav';

/** Elements that only ever render Shorts. */
const SHORTS_ITEMS = [
  'ytm-shorts-lockup-view-model',
  'ytm-shorts-lockup-view-model-v2',
  'ytd-reel-item-renderer',
  'ytd-reel-shelf-renderer',
  'ytd-shorts',
  'ytm-reel-shelf-renderer',
];

/**
 * Everything to hide when Shorts are off. Shelves are matched by what they
 * contain: the search page's Shorts shelf (`grid-shelf-view-model`) carries
 * no Shorts-specific attribute, and its "Shorts" heading lives inside it.
 */
export const SHORTS_HIDE_SELECTORS = [
  ...SHORTS_ITEMS,
  // Shelves and sections that hold Shorts (home, search, channel pages)
  'ytd-rich-shelf-renderer[is-shorts]',
  'ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts])',
  'ytd-rich-section-renderer:has(ytm-shorts-lockup-view-model)',
  'grid-shelf-view-model:has(ytm-shorts-lockup-view-model)',
  `grid-shelf-view-model:has(${SHORT_LINK})`,
  // Single video cards that link to a Short
  ...CARD_SELECTORS.map((c) => `${c}:has(${SHORT_LINK})`),
  // Navigation: sidebar, mini sidebar, channel tab, mobile bottom bar
  'ytd-guide-entry-renderer:has(a[title="Shorts"])',
  'ytd-mini-guide-entry-renderer[aria-label="Shorts"]',
  'ytd-mini-guide-entry-renderer:has(a[title="Shorts"])',
  'yt-tab-shape[tab-title="Shorts"]',
  'ytm-pivot-bar-item-renderer:has(a[href*="/shorts"])',
  `[${SHORT_NAV_MARK}]`,
];

/** CSS that hides Shorts while `<html>` carries `[attr="hide"]`. */
export function shortsHidingCss(attr: string): string {
  const scoped = SHORTS_HIDE_SELECTORS.map((s) => `html[${attr}="hide"] ${s}`);
  return `${scoped.join(',\n')} { display: none !important; }`;
}

/**
 * Navigation items that can only be recognised by their text (for example the
 * "Shorts" filter chip on search pages). English only; other languages rely on
 * the selectors above.
 */
export const TEXT_LABELLED_SHORTS = [
  'yt-chip-cloud-chip-renderer',
  'ytd-guide-entry-renderer',
  'ytd-mini-guide-entry-renderer',
  'yt-tab-shape',
] as const;

/** Returns the video ID if `href` is a Shorts URL, otherwise null. */
export function shortsIdFromUrl(href: string, base = 'https://www.youtube.com'): string | null {
  try {
    const m = new URL(href, base).pathname.match(/^\/shorts\/([^/?#]+)/);
    return m && VIDEO_ID.test(m[1]!) ? m[1]! : null;
  } catch {
    return null;
  }
}

/** The normal-player URL for a video, keeping extra query params (t=, list=, …). */
export function watchUrl(id: string, from?: URL): string {
  const u = new URL('https://www.youtube.com/watch');
  u.searchParams.set('v', id);
  if (from) {
    for (const [k, v] of from.searchParams) if (k !== 'v') u.searchParams.set(k, v);
    u.host = from.host;
  }
  return u.toString();
}

/**
 * Rewrites in-page Shorts links to the normal player and tags them with
 * SHORT_MARK. Returns how many links were rewritten.
 */
export function rewriteShortsLinks(root: ParentNode): number {
  let n = 0;
  for (const a of root.querySelectorAll<HTMLAnchorElement>('a[href*="/shorts/"]')) {
    const id = shortsIdFromUrl(a.getAttribute('href') ?? '', a.baseURI);
    if (!id) continue;
    a.setAttribute(SHORT_MARK, '');
    a.setAttribute('href', `/watch?v=${id}`);
    n++;
  }
  return n;
}

/**
 * Tags navigation items whose only Shorts signal is their visible text, so the
 * hiding CSS (which follows the setting) covers them. Returns how many were tagged.
 */
export function markTextLabelledShorts(root: ParentNode): number {
  let n = 0;
  for (const el of root.querySelectorAll(`:is(${TEXT_LABELLED_SHORTS.join(', ')}):not([${SHORT_NAV_MARK}])`)) {
    const label = (el.textContent ?? '').trim().toLowerCase();
    const title = (el.getAttribute('aria-label') ?? el.getAttribute('tab-title') ?? '').toLowerCase();
    if (label === 'shorts' || title === 'shorts') {
      el.setAttribute(SHORT_NAV_MARK, '');
      n++;
    }
  }
  return n;
}

/** True if the card is a Short (in a Shorts shelf, a Shorts lockup, or links to one). */
export function isShortCard(card: Element): boolean {
  return (
    card.matches(SHORTS_ITEMS.join(', ')) ||
    card.querySelector(`${SHORTS_ITEMS.join(', ')}, ${SHORT_LINK}`) !== null ||
    card.closest('ytd-rich-shelf-renderer[is-shorts], ytd-reel-shelf-renderer, grid-shelf-view-model') !== null
  );
}

export interface Card {
  el: Element;
  /** A single video, or a playlist/mix (whose link points at its first video). */
  kind: 'video' | 'playlist';
  /** Video ID (for a playlist: its first video). */
  id: string;
  /** Playlist ID when kind is 'playlist'. */
  list?: string;
  title: string;
  channel: string;
}

const TITLE_SELECTORS = [
  '#video-title',
  'a#video-title-link',
  '.yt-lockup-metadata-view-model__title',
  'h3 a',
  'h3',
];

const CHANNEL_SELECTORS = [
  'ytd-channel-name #text',
  '.yt-content-metadata-view-model__metadata-text',
];

function clean(s: string | null | undefined): string {
  return (s ?? '').replace(/\s+/g, ' ').trim();
}

/** Reads a card's kind, IDs, title and channel. Null if it isn't a loaded video or playlist. */
export function readCard(el: Element): Card | null {
  const a = el.querySelector('a[href*="/watch?v="]');
  if (!a) return null;
  let url: URL;
  try {
    url = new URL(a.getAttribute('href') ?? '', 'https://www.youtube.com');
  } catch {
    return null;
  }
  const id = url.searchParams.get('v');
  if (!id || !VIDEO_ID.test(id)) return null;
  const list = url.searchParams.get('list') ?? undefined;

  let title = '';
  for (const sel of TITLE_SELECTORS) {
    const n = el.querySelector(sel);
    title = clean(n?.getAttribute('title') || n?.textContent);
    if (title) break;
  }
  if (!title) return null;

  let channel = '';
  for (const sel of CHANNEL_SELECTORS) {
    channel = clean(el.querySelector(sel)?.textContent);
    if (channel) break;
  }
  return list ? { el, kind: 'playlist', id, list, title, channel } : { el, kind: 'video', id, title, channel };
}

/**
 * The outermost cards on the page (videos and playlists): never Shorts, and
 * never on an inactive (hidden) page that YouTube keeps around after navigation.
 */
export function findCards(root: ParentNode): Card[] {
  const cards: Card[] = [];
  for (const el of root.querySelectorAll(CARD_SELECTOR)) {
    if (el.parentElement?.closest(CARD_SELECTOR)) continue; // nested lockup
    if (el.closest('[hidden]')) continue;
    if (isShortCard(el)) continue;
    const card = readCard(el);
    if (card) cards.push(card);
  }
  return cards;
}

// ---- watch page ----

export interface WatchPage {
  id: string;
  title: string;
  channel: string;
}

/** The video on the current watch page, once YouTube has filled in its title. */
export function readWatchPage(doc: Document = document): WatchPage | null {
  const loc = doc.location;
  if (!loc || loc.pathname !== '/watch') return null;
  const id = new URLSearchParams(loc.search).get('v');
  if (!id || !VIDEO_ID.test(id)) return null;
  const title = clean(doc.querySelector('ytd-watch-metadata h1, #title h1')?.textContent);
  if (!title) return null;
  const channel = clean(doc.querySelector('ytd-watch-metadata ytd-channel-name a, #owner ytd-channel-name a')?.textContent);
  return { id, title, channel };
}

/** The main player's <video> element. */
export function mainVideo(doc: Document = document): HTMLVideoElement | null {
  return doc.querySelector<HTMLVideoElement>('#movie_player video, .html5-video-player video');
}

/** True while YouTube is playing an ad in the main player (ads don't count as watch time). */
export function isAdPlaying(doc: Document = document): boolean {
  return doc.querySelector('.html5-video-player.ad-showing, .html5-video-player.ad-interrupting') !== null;
}
