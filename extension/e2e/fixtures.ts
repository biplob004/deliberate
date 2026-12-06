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
