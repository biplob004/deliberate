import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';
import { hideShorts, redirectShorts } from '@/lib/settings';
import { classify, clearCache, speedTest } from '@/lib/classifier';
import { AiError } from '@/lib/ollama';
import { ASK_PORT, handle } from '@/lib/messages';
import { recordWatchTime } from '@/lib/watchtime';
import { ask, type AskRequest } from '@/lib/ask';
import { companion, CompanionError } from '@/lib/companion';

const SHORTS_RULESET = 'shorts_redirect';

/** Turn the /shorts/ → /watch redirect rule on or off to match settings. */
async function syncShortsRedirect() {
  const shouldEnable = (await hideShorts.getValue()) && (await redirectShorts.getValue());
  const enabled = await browser.declarativeNetRequest.getEnabledRulesets();
  const isOn = enabled.includes(SHORTS_RULESET);
  if (shouldEnable === isOn) return;
  await browser.declarativeNetRequest.updateEnabledRulesets(
    shouldEnable ? { enableRulesetIds: [SHORTS_RULESET] } : { disableRulesetIds: [SHORTS_RULESET] },
  );
}

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(({ reason }) => {
    void syncShortsRedirect();
    if (reason === 'install') void browser.runtime.openOptionsPage(); // the Setup page
  });
  browser.runtime.onStartup.addListener(syncShortsRedirect);
  hideShorts.watch(syncShortsRedirect);
  redirectShorts.watch(syncShortsRedirect);

  handle({
    async classify({ video, priority }) {
      try {
        return { category: await classify(video, priority) };
      } catch (e) {
        return { error: (e as Error).message, code: e instanceof AiError ? e.code : undefined };
      }
    },
    async 'speed-test'() {
      try {
        return { msPerVideo: await speedTest() };
      } catch (e) {
        return { error: (e as Error).message };
      }
    },
    async 'clear-cache'() {
      await clearCache();
      return { ok: true };
    },
    async 'open-setup'() {
      await browser.runtime.openOptionsPage();
      return { ok: true };
    },
    async 'watch-time'({ day, category, seconds }) {
      await recordWatchTime(day, category, seconds);
      return { ok: true };
    },
    async 'companion-status'() {
      try {
        const { version, tools } = await companion.hello();
        return { state: 'ok', version, tools };
      } catch (e) {
        const code = e instanceof CompanionError ? e.code : '';
        const state = code === 'COMPANION_PERMISSION' ? 'permission' : code === 'COMPANION_MISSING' ? 'missing' : 'error';
        return { state, msg: (e as Error).message };
      }
    },
    async 'companion-prepare'() {
      try {
        return { tools: await companion.prepare(() => {}) };
      } catch (e) {
        return { error: (e as Error).message };
      }
    },
  });

  // One connection per Ask from a YouTube tab; closing it (Stop, tab closed) cancels the work.
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== ASK_PORT) return;
    const ctrl = new AbortController();
    port.onDisconnect.addListener(() => ctrl.abort());
    port.onMessage.addListener((req: AskRequest) => {
      void ask(req, (e) => {
        try {
          port.postMessage(e);
        } catch {
          ctrl.abort(); // tab went away
        }
      }, ctrl.signal);
    });
  });
});
