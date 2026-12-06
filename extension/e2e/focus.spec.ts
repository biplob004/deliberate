import type { Page } from '@playwright/test';
import { expect, openYouTube, test } from './fixtures';

/**
 * Needs Ollama running locally with lfm3-omni (the real model sorts the
 * videos). Skips itself when Ollama isn't reachable.
 */
test.beforeAll(async () => {
  const up = await fetch('http://127.0.0.1:11434/api/version').then((r) => r.ok, () => false);
  test.skip(!up, 'Ollama is not running');
});

const CARDS = 'ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, ytd-compact-video-renderer, yt-lockup-view-model';

/** State of the outermost, visible-on-page cards and the bar. */
function snapshot(page: Page) {
  return page.evaluate((sel) => {
    const cards = [...document.querySelectorAll(sel)].filter(
      (el) => !el.parentElement?.closest(sel) && el.hasAttribute('data-dlb-key'),
    );
    const bar = document.querySelector('deliberate-focus-bar')?.shadowRoot;
    return {
      total: cards.length,
      sorted: cards.filter((c) => c.hasAttribute('data-dlb-cat')).length,
      shown: cards.filter((c) => c.hasAttribute('data-dlb-show') && c.checkVisibility()).map((c) => c.getAttribute('data-dlb-cat')),
      laidOut: cards.filter((c) => c.checkVisibility()).length,
      // a masked card's content must be invisible (thumbnail, title)
      leakedTitles: cards.filter(
        (c) => !c.hasAttribute('data-dlb-show') && [...c.querySelectorAll('h3, #video-title')].some((t) => t.checkVisibility({ visibilityProperty: true })),
      ).length,
      chips: [...(bar?.querySelectorAll('.chip') ?? [])].map((b) => ({
        name: (b as HTMLElement).dataset.cat!,
        count: Number(b.querySelector('.n')?.textContent),
        pressed: b.getAttribute('aria-pressed') === 'true',
      })),
      status: bar?.querySelector('.status')?.textContent ?? '',
    };
  }, CARDS);
}

/** Waits until YouTube has stopped adding cards (no change for 3 s) and every card is sorted. */
async function waitSettled(page: Page) {
  let last = -1;
  let stableSince = Date.now();
  await expect
    .poll(async () => {
      const s = await snapshot(page);
      if (s.total !== last) {
        last = s.total;
        stableSince = Date.now();
      }
      return s.total > 0 && s.sorted === s.total && Date.now() - stableSince >= 3000;
    }, { timeout: 90_000, intervals: [1000] })
    .toBe(true);
}

test('Setup page finds Ollama and the model', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  await expect(page.locator('li[data-step="ollama"]')).toHaveAttribute('data-state', 'ok', { timeout: 15_000 });
  await expect(page.locator('li[data-step="model"]')).toHaveAttribute('data-state', 'ok');
  await page.getByRole('button', { name: 'Run speed check' }).click();
  await expect(page.locator('li[data-step="speed"]')).toHaveAttribute('data-state', /ok|todo/, { timeout: 60_000 });
  console.log('speed:', await page.locator('li[data-step="speed"] .detail').textContent());
});

test('masks every card, sorts them, and shows only the picked category', async ({ context }) => {
  const page = await context.newPage();
  await openYouTube(page, 'https://www.youtube.com/watch?v=aircAruvnKk', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-dlb-key]', { timeout: 30_000 });
  await waitSettled(page);

  let s = await snapshot(page);
  console.log('chips:', s.chips.map((c) => `${c.name} ${c.count}`).join(', '));
  expect(s.leakedTitles).toBe(0);
  expect(s.chips.reduce((n, c) => n + c.count, 0)).toBe(s.total); // counts match the cards
  expect(s.shown).toEqual([]);

  const pick = s.chips.sort((a, b) => b.count - a.count)[0]!;
  await page.locator('deliberate-focus-bar .chip', { hasText: pick.name }).click();
  await expect.poll(async () => (await snapshot(page)).shown.length).toBe(pick.count);
  s = await snapshot(page);
  expect(new Set(s.shown)).toEqual(new Set([pick.name]));
  expect(s.laidOut).toBe(pick.count); // every other card is collapsed

  // The pick is kept across a refresh.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-dlb-key]', { timeout: 30_000 });
  await waitSettled(page);
  await expect.poll(async () => (await snapshot(page)).chips.find((c) => c.pressed)?.name).toBe(pick.name);

  // Clicking it again hides everything.
  await page.locator('deliberate-focus-bar .chip', { hasText: pick.name }).click();
  await expect.poll(async () => (await snapshot(page)).shown.length).toBe(0);
});

test('endless scrolling is off; Load more fetches one batch', async ({ context }) => {
  const page = await context.newPage();
  await openYouTube(page, 'https://www.youtube.com/results?search_query=science+experiments', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-dlb-key]', { timeout: 30_000 });
  await waitSettled(page);

  // Pick the smallest category so the page is as short as possible.
  const smallest = (await snapshot(page)).chips.sort((a, b) => a.count - b.count)[0]!;
  await page.locator('deliberate-focus-bar .chip', { hasText: smallest.name }).click();
  const before = (await snapshot(page)).total;
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 5000);
    await page.waitForTimeout(1000);
  }
  expect((await snapshot(page)).total).toBe(before);

  await page.locator('deliberate-focus-bar .more').click();
  await expect.poll(async () => (await snapshot(page)).total, { timeout: 15_000 }).toBeGreaterThan(before);
  await waitSettled(page); // the batch arrives over a few seconds
  const after = (await snapshot(page)).total;
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 5000);
    await page.waitForTimeout(1000);
  }
  expect((await snapshot(page)).total).toBe(after);
  console.log(`cards: ${before} → ${after} after one Load more`);
});
