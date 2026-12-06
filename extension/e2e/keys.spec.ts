import { expect, openYouTube, test } from './fixtures';

test("typing in the Ask box doesn't trigger YouTube's keyboard shortcuts", async ({ context }) => {
  const page = await context.newPage();
  await openYouTube(page, 'https://www.youtube.com/watch?v=aircAruvnKk', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#movie_player video', { timeout: 30_000 });
  const state = () =>
    page.evaluate(() => {
      const v = document.querySelector<HTMLVideoElement>('#movie_player video')!;
      return { paused: v.paused, muted: v.muted, time: v.currentTime, fullscreen: !!document.fullscreenElement };
    });
  // Play muted and wait out any ad.
  await expect
    .poll(async () => {
      await page.evaluate(() => {
        const v = document.querySelector<HTMLVideoElement>('#movie_player video')!;
        v.muted = true;
        if (v.paused) void v.play();
      });
      const s = await state();
      return !s.paused && !(await page.locator('.html5-video-player.ad-showing').count());
    }, { timeout: 60_000, intervals: [1000] })
    .toBe(true);

  await page.locator('deliberate-ask .fab').click();
  const box = page.locator('deliberate-ask textarea');
  await box.click();
  const before = await state();
  const text = 'what does this video say about k means and f l j m';
  await page.keyboard.type(text, { delay: 20 });
  await page.keyboard.press('ArrowLeft');
  const after = await state();

  expect(await box.inputValue()).toBe(text);
  expect(after.paused).toBe(false); // space / k would have paused it
  expect(after.muted).toBe(before.muted); // m would have toggled mute
  expect(after.fullscreen).toBe(false); // f would have gone fullscreen
  expect(after.time).toBeGreaterThan(before.time); // j / l / arrows would have jumped
  expect(after.time - before.time).toBeLessThan(15);

  // Escape still closes the panel.
  await page.keyboard.press('Escape');
  await expect(page.locator('deliberate-ask .panel')).toBeHidden();
});
