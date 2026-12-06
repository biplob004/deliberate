import { defineConfig } from 'wxt';

// Public half of the development key. It pins the unpacked extension's ID to
// dfognddmdpjplifhkdcmjbcakgeofdkg on every machine, which the companion's
// Native Messaging manifest relies on. Every build includes it, except store
// builds (DELIBERATE_STORE=1): the Chrome Web Store assigns its own key.
const DEV_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAxEPwjz3fjzuOmsyEcfVH+eNSaXw8O6bJ5RnHyvTxYIDKGs3B24CrmNcKrPfv0HT6AWiemtF1jNB0Zc2QK68w86GcxHzpzp33V7AzyGt2niwIcLtQ+5CroVHi8E4OHGw0GajsPSNTPLoVx4/lXsYcGVbcIgrwpxzKzzKqm2Kehq622tLyUolUIChhV9oHbk9AXFaoKs141i3WeV1qfc4eKHftw2Bt3YRFKFwaegS1qS4wJV2BYEHSLeU7hoqvoBbIyBujLHRXWoGGUl8hkcVT1fbX7VqTUUnL1NivEb2MinaQdUgs8ChByALCHCOlkmdCKaR9bLwJ56g3QVh4o8bNrwIDAQAB';

// End-to-end test builds (DELIBERATE_E2E=1) go to their own folder and request
// nativeMessaging up front, because a headless browser can't click the
// permission prompt that normally appears when Ask video is turned on.
const E2E = !!process.env.DELIBERATE_E2E;

export default defineConfig({
  manifestVersion: 3,
  // Separate folders so test and store builds never replace the build loaded in Chrome.
  outDir: E2E ? '.output-e2e' : process.env.DELIBERATE_STORE ? '.output-store' : '.output',
  manifest: ({ browser }) => ({
    name: 'Deliberate',
    description: 'Watch YouTube on purpose. No Shorts, no doomscrolling, local AI.',
    ...(process.env.DELIBERATE_STORE ? {} : { key: DEV_KEY }),
    permissions: [
      'storage',
      'declarativeNetRequest',
      'declarativeNetRequestWithHostAccess',
      ...(E2E ? ['nativeMessaging'] : []),
    ],
    host_permissions: [
      '*://*.youtube.com/*',
      'https://i.ytimg.com/*', // thumbnails for sorting
      'http://127.0.0.1/*', // Ollama
      'http://localhost/*',
    ],
    ...(E2E ? {} : { optional_permissions: ['nativeMessaging'] }), // asked for when Ask video is turned on
    action: { default_title: 'Deliberate' },
    // Firefox needs a fixed ID; the companion's Firefox manifest allows exactly this one.
    ...(browser === 'firefox' ? { browser_specific_settings: { gecko: { id: 'deliberate@deliberate-extension' } } } : {}),
    declarative_net_request: {
      rule_resources: [
        { id: 'shorts_redirect', enabled: false, path: 'rules/shorts-redirect.json' },
      ],
    },
  }),
});
