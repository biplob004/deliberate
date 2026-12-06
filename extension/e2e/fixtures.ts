import { test as base, chromium, type BrowserContext } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** The end-to-end build of the extension (`npm run build:e2e`). */
export const EXTENSION = resolve(process.cwd(), '.output-e2e/chrome-mv3');

/** A development build of the companion (`go build` in ../companion). */
export const COMPANION = resolve(process.cwd(), '../companion/bin/deliberate-companion');
export const hasCompanion = existsSync(COMPANION);

/** A browser with Deliberate loaded, plus its extension ID. */
export const test = base.extend<{ context: BrowserContext; extensionId: string }>({
  context: async ({}, use) => {
    const profile = mkdtempSync(join(tmpdir(), 'deliberate-'));
    // Chromium looks for Native Messaging hosts in <profile>/NativeMessagingHosts.
    if (hasCompanion) execFileSync(COMPANION, ['register', join(profile, 'NativeMessagingHosts')]);
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      headless: true,
      locale: 'en-US',
      viewport: { width: 1280, height: 900 },
      args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
    });
    await use(context);
    await context.close();
  },
  extensionId: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use(new URL(worker.url()).host);
  },
});

export const expect = test.expect;

type GotoOptions = Parameters<import('@playwright/test').Page['goto']>[1];

/**
 * Opens a live YouTube page, skipping the test when Google answers with its
 * "unusual traffic" check (it does after many automated runs from one IP).
 */
export async function openYouTube(page: import('@playwright/test').Page, url: string, opts?: GotoOptions) {
  await page.goto(url, opts);
  test.skip(page.url().includes('/sorry/'), 'YouTube is rate-limiting this computer (Google "unusual traffic" page)');
}

/**
 * Opens a saved YouTube page (tests/fixtures) at a real YouTube URL, without
 * contacting YouTube: the page request is answered locally and other YouTube
 * requests are blocked. Content scripts still run, because the URL matches.
 */
export async function openSaved(page: import('@playwright/test').Page, fixture: 'watch' | 'search' | 'home' | 'channel', url: string) {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(resolve(process.cwd(), 'tests/fixtures', `${fixture}.html`), 'utf8');
  await page.route(/youtube\.com|ytimg\.com|googlevideo\.com|doubleclick|google\.com/, (route) =>
    route.request().resourceType() === 'document' && route.request().url().startsWith('https://www.youtube.com/')
      ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html })
      : route.abort(),
  );
  await page.goto(url, { waitUntil: 'domcontentloaded' });
}
