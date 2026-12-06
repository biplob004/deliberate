import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const SEARCH = 'https://www.youtube.com/results?search_query=learn+python';

/** Shorts the viewer can actually see (original or rewritten links, Shorts lockups). */
function visibleShorts(page: Page) {
  return page.evaluate(() =>
    [
      ...document.querySelectorAll(
        'a[href^="/shorts/"], a[data-deliberate-short], ytm-shorts-lockup-view-model, yt-section-header-view-model',
      ),
    ].filter((el) => {
      if (el.matches('yt-section-header-view-model') && el.textContent?.trim() !== 'Shorts') return false;
      if (el.matches('a[href="/shorts/"]')) return false; // sidebar menu link, checked separately
      return el.checkVisibility();
    }).length,
  );
}

function visibleVideos(page: Page) {
  return page.evaluate(
    () =>
      [...document.querySelectorAll('ytd-video-renderer')].filter(
        (el) => el.checkVisibility() && !el.querySelector('a[data-deliberate-short]'),
      ).length,
  );
}

async function loadSearch(page: Page) {
  await page.goto(SEARCH, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('ytd-video-renderer', { timeout: 30_000 });
  await page.waitForTimeout(3000); // let the Shorts shelf render
}

test('search results show videos but no Shorts', async ({ context }) => {
  const page = await context.newPage();
  await loadSearch(page);
  const shortsInPage = await page.locator('ytm-shorts-lockup-view-model').count();
  test.skip(shortsInPage === 0, 'YouTube served no Shorts shelf for this search');

  expect(await visibleShorts(page)).toBe(0);
  expect(await visibleVideos(page)).toBeGreaterThanOrEqual(5);
  const chip = page.locator('yt-chip-cloud-chip-renderer', { hasText: /^Shorts$/ });
  if (await chip.count()) await expect(chip.first()).toBeHidden();
});

test('a /shorts/ URL opens in the normal player', async ({ context, extensionId }) => {
  expect(extensionId).toMatch(/^[a-p]{32}$/); // service worker is up, rules are synced
  const page = await context.newPage();
  await page.goto('https://www.youtube.com/shorts/aircAruvnKk', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/watch\?v=aircAruvnKk/);
});

test('turning "Hide Shorts" off in the popup shows them again', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await loadSearch(page);
  test.skip((await page.locator('ytm-shorts-lockup-view-model').count()) === 0, 'no Shorts shelf served');
  expect(await visibleShorts(page)).toBe(0);

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.locator('#hideShorts')).toBeChecked();
  await popup.locator('#hideShorts').uncheck();
  await expect(popup.locator('#redirectShorts')).toBeDisabled();

  await page.bringToFront();
  await expect.poll(() => visibleShorts(page), { timeout: 10_000 }).toBeGreaterThan(0);
});
