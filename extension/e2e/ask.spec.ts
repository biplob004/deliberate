import type { Page } from '@playwright/test';
import { expect, hasCompanion, test } from './fixtures';

/** Needs the companion built in ../companion/bin and Ollama with lfm3-omni. */
test.beforeAll(async () => {
  test.skip(!hasCompanion, 'companion not built (go build in ../companion)');
  const up = await fetch('http://127.0.0.1:11434/api/version').then((r) => r.ok, () => false);
  test.skip(!up, 'Ollama is not running');
});

const panel = (page: Page) => page.locator('deliberate-ask .panel');

async function lastAnswer(page: Page) {
  const answer = panel(page).locator('.a').last();
  await expect(answer).toBeVisible({ timeout: 120_000 });
  return {
    text: (await answer.textContent()) ?? '',
    source: (await panel(page).locator('.meta').last().textContent()) ?? '',
  };
}

test('Setup page shows the companion as installed', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  const step = page.locator('li[data-step="companion"]');
  await expect(step).toHaveAttribute('data-state', /ok|todo/, { timeout: 30_000 });
  console.log('companion:', await step.locator('.detail').textContent());
  await expect(step.locator('.detail')).toContainText('is installed');
});

test('asks a watch-page video a question and gets an answer from its captions', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('https://www.youtube.com/watch?v=aircAruvnKk', { waitUntil: 'domcontentloaded' });
  const fab = page.locator('deliberate-ask .fab');
  await expect(fab).toBeVisible({ timeout: 30_000 });
  await fab.click();
  await expect(panel(page)).toBeVisible();
  await expect(fab).toBeHidden();

  await panel(page).locator('textarea').fill('How many neurons are in the output layer, and what does each one stand for?');
  await panel(page).locator('.ask').click();
  await expect(panel(page).locator('.ask')).toHaveText('Stop');
  const a = await lastAnswer(page);
  console.log('answer:', a.text.slice(0, 300), '|', a.source);
  expect(a.text).toMatch(/\b10\b|ten/i);
  expect(a.source).toContain('captions (en)');
  await expect(panel(page).locator('.ask')).toHaveText('Ask');
});

test('the Ask button works on a masked Focus-mode card', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('https://www.youtube.com/watch?v=aircAruvnKk', { waitUntil: 'domcontentloaded' });
  const btn = page.locator('.dlb-ask').first();
  await expect(btn).toBeVisible({ timeout: 30_000 });
  const card = btn.locator('xpath=..');
  await expect(card).not.toHaveAttribute('data-dlb-show', ''); // still masked

  await btn.click();
  await expect(panel(page)).toBeVisible();
  const title = (await panel(page).locator('.v').textContent()) ?? '';
  expect(title.length).toBeGreaterThan(3);
  expect(title).not.toContain('neural network? | Deep learning chapter 1'); // the card's video, not the page's

  await panel(page).locator('.sum').click();
  const a = await lastAnswer(page);
  console.log(`summary of "${title}":`, a.text.slice(0, 200), '|', a.source);
  expect(a.text.length).toBeGreaterThan(80);
});

test('Stop cancels a running question', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('https://www.youtube.com/watch?v=zjkBMFhNj_g', { waitUntil: 'domcontentloaded' }); // 1-hour talk
  await page.locator('deliberate-ask .fab').click({ timeout: 30_000 });
  await panel(page).locator('.sum').click();
  await expect(panel(page).locator('.status')).toBeVisible();
  await page.waitForTimeout(1500);
  await panel(page).locator('.ask').click(); // "Stop"
  await expect(panel(page).locator('.status.err')).toHaveText('Stopped.');
  await expect(panel(page).locator('.ask')).toHaveText('Ask');
});
