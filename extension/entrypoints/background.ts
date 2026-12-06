import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';
import { hideShorts, redirectShorts } from '@/lib/settings';
import { classify, clearCache, speedTest, watchOllamaUrl } from '@/lib/classifier';
import { AiError } from '@/lib/ollama';
import { handle } from '@/lib/messages';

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
  watchOllamaUrl();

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
  });
});
