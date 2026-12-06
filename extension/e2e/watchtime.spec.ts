import { expect, openYouTube, test } from './fixtures';

test.beforeAll(async () => {
  const up = await fetch('http://127.0.0.1:11434/api/version').then((r) => r.ok, () => false);
  test.skip(!up, 'Ollama is not running');
});

test('counts playing time per category and shows it in the popup', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await openYouTube(page, 'https://www.youtube.com/watch?v=aircAruvnKk', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#movie_player video', { timeout: 30_000 });

  // Play muted, wait out any ad, then let ~20 s of the real video play.
  const playing = () =>
    page.evaluate(() => {
      const v = document.querySelector<HTMLVideoElement>('#movie_player video')!;
      v.muted = true;
      if (v.paused) void v.play();
      return !document.querySelector('.html5-video-player.ad-showing') && !v.paused && v.currentTime > 0;
    });
  await expect.poll(playing, { timeout: 60_000, intervals: [1000] }).toBe(true);
  const start = await page.evaluate(() => document.querySelector<HTMLVideoElement>('#movie_player video')!.currentTime);
  await page.waitForTimeout(20_000);
  const played = (await page.evaluate(() => document.querySelector<HTMLVideoElement>('#movie_player video')!.currentTime)) - start;

  // Pause: nothing more should be counted.
  await page.evaluate(() => document.querySelector<HTMLVideoElement>('#movie_player video')!.pause());

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.locator('#bars li')).toHaveCount(1, { timeout: 10_000 });
  const row = popup.locator('#bars li').first();
  const category = await row.locator('.name').textContent();
  const total = await popup.locator('#total').textContent();
  console.log(`played ${played.toFixed(1)} s; popup: ${total} under "${category}"`);
  expect(category).toBe('Science & Tech');
  const secs = Number(total!.replace(/s$/, ''));
  expect(secs).toBeGreaterThanOrEqual(14); // flushed at least once (every 15 s)
  expect(secs).toBeLessThanOrEqual(Math.ceil(played) + 2);
  await popup.screenshot({ path: 'test-results/popup-watchtime.png' });
});
