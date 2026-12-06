/**
 * Checks lib/youtube.ts against real YouTube pages saved in tests/fixtures
 * (rendered DOM with scripts removed). Refresh the fixtures when YouTube
 * changes its markup; these tests then show exactly what broke.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  SHORT_LINK,
  SHORT_MARK,
  SHORT_NAV_MARK,
  SHORTS_HIDE_SELECTORS,
  findCards,
  isShortCard,
  markTextLabelledShorts,
  rewriteShortsLinks,
  shortsIdFromUrl,
  watchUrl,
} from '@/lib/youtube';

type Page = 'search' | 'watch' | 'channel' | 'home';

function load(page: Page) {
  const html = readFileSync(resolve(process.cwd(), 'tests/fixtures', `${page}.html`), 'utf8');
  document.documentElement.innerHTML = html.replace(/^<!doctype html>\s*<html[^>]*>|<\/html>\s*$/gi, '');
}

const HIDDEN = SHORTS_HIDE_SELECTORS.join(', ');
/** True if the element would be hidden by the Shorts CSS (itself or an ancestor matches). */
const isHidden = (el: Element) => el.closest(HIDDEN) !== null;

describe('Shorts URLs', () => {
  it('extracts the ID from Shorts URLs only', () => {
    expect(shortsIdFromUrl('/shorts/aircAruvnKk')).toBe('aircAruvnKk');
    expect(shortsIdFromUrl('https://m.youtube.com/shorts/aircAruvnKk?feature=share')).toBe('aircAruvnKk');
    expect(shortsIdFromUrl('/watch?v=aircAruvnKk')).toBeNull();
    expect(shortsIdFromUrl('/shorts/not-an-id')).toBeNull();
  });

  it('builds a watch URL that keeps extra parameters', () => {
    const from = new URL('https://www.youtube.com/shorts/aircAruvnKk?t=12');
    expect(watchUrl('aircAruvnKk', from)).toBe('https://www.youtube.com/watch?v=aircAruvnKk&t=12');
  });
});

describe('search page', () => {
  beforeEach(() => load('search'));

  it('hides every Short and the Shorts shelf heading', () => {
    const shorts = [...document.querySelectorAll(SHORT_LINK)];
    expect(shorts.length).toBeGreaterThan(10);
    expect(shorts.filter((a) => !isHidden(a)).map((a) => a.getAttribute('href'))).toEqual([]);

    const headings = [...document.querySelectorAll('yt-section-header-view-model')].filter(
      (h) => h.textContent?.trim() === 'Shorts',
    );
    expect(headings.length).toBeGreaterThan(0);
    expect(headings.every(isHidden)).toBe(true);
  });

  it('never hides a normal video', () => {
    const cards = findCards(document);
    expect(cards.length).toBeGreaterThanOrEqual(10);
    expect(cards.filter((c) => isHidden(c.el)).map((c) => c.title)).toEqual([]);
  });

  it('reads id, title and channel for each video', () => {
    for (const c of findCards(document)) {
      expect(c.id).toMatch(/^[A-Za-z0-9_-]{11}$/);
      expect(c.title.length).toBeGreaterThan(3);
    }
    expect(findCards(document).filter((c) => c.channel).length).toBeGreaterThan(5);
  });

  it('still recognises Shorts after their links are rewritten to /watch', () => {
    const before = findCards(document).length;
    const rewritten = rewriteShortsLinks(document);
    expect(rewritten).toBeGreaterThan(10);
    // Only the sidebar's general "Shorts" menu link (/shorts/, no video) stays as is.
    expect([...document.querySelectorAll('a[href^="/shorts/"]')].map((a) => a.getAttribute('href'))).toEqual(['/shorts/']);

    const tagged = [...document.querySelectorAll(`a[${SHORT_MARK}]`)];
    expect(tagged.length).toBe(rewritten);
    expect(tagged.every((a) => a.getAttribute('href')!.startsWith('/watch?v='))).toBe(true);
    expect(tagged.every(isHidden)).toBe(true);
    // The prototype bug: rewritten Shorts were counted as normal videos.
    expect(findCards(document).length).toBe(before);
  });

  it('tags the "Shorts" search filter chip by its text', () => {
    markTextLabelledShorts(document);
    const chip = [...document.querySelectorAll('yt-chip-cloud-chip-renderer')].find(
      (c) => c.textContent?.trim() === 'Shorts',
    );
    expect(chip?.hasAttribute(SHORT_NAV_MARK)).toBe(true);
    expect(document.querySelectorAll(`ytd-video-renderer[${SHORT_NAV_MARK}]`).length).toBe(0);
  });
});

describe('watch page', () => {
  beforeEach(() => load('watch'));

  it('finds the sidebar videos, each once', () => {
    const videos = findCards(document).filter((c) => c.kind === 'video');
    expect(videos.length).toBeGreaterThanOrEqual(10);
    expect(new Set(videos.map((c) => c.id)).size).toBe(videos.length);
    expect(videos.some((c) => isShortCard(c.el))).toBe(false);
  });

  it('tells playlists apart from videos', () => {
    // Playlist cards link to their first video, so they can share a video ID.
    const playlists = findCards(document).filter((c) => c.kind === 'playlist');
    expect(playlists.length).toBeGreaterThan(0);
    expect(playlists.every((p) => p.list && p.list.length > 10)).toBe(true);
  });
});

describe.each(['home', 'channel', 'search'] as const)('%s page navigation', (page) => {
  beforeEach(() => load(page));

  it('hides the Shorts sidebar entries', () => {
    markTextLabelledShorts(document);
    const entries = [...document.querySelectorAll('ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer')].filter(
      (e) => e.querySelector('a[title="Shorts"]') || e.getAttribute('aria-label') === 'Shorts',
    );
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every(isHidden)).toBe(true);
  });
});

describe('channel page', () => {
  beforeEach(() => load('channel'));

  it('hides the Shorts tab', () => {
    markTextLabelledShorts(document);
    const tabs = [...document.querySelectorAll('yt-tab-shape')].filter((t) => t.textContent?.trim() === 'Shorts');
    expect(tabs.length).toBe(1);
    expect(tabs.every(isHidden)).toBe(true);
  });
});
