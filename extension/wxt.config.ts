import { defineConfig } from 'wxt';

// Public half of the development key. It pins the unpacked extension's ID to
// dfognddmdpjplifhkdcmjbcakgeofdkg on every machine, which the companion's
// Native Messaging manifest relies on. Every build includes it, except store
// builds (DELIBERATE_STORE=1): the Chrome Web Store assigns its own key.
const DEV_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAxEPwjz3fjzuOmsyEcfVH+eNSaXw8O6bJ5RnHyvTxYIDKGs3B24CrmNcKrPfv0HT6AWiemtF1jNB0Zc2QK68w86GcxHzpzp33V7AzyGt2niwIcLtQ+5CroVHi8E4OHGw0GajsPSNTPLoVx4/lXsYcGVbcIgrwpxzKzzKqm2Kehq622tLyUolUIChhV9oHbk9AXFaoKs141i3WeV1qfc4eKHftw2Bt3YRFKFwaegS1qS4wJV2BYEHSLeU7hoqvoBbIyBujLHRXWoGGUl8hkcVT1fbX7VqTUUnL1NivEb2MinaQdUgs8ChByALCHCOlkmdCKaR9bLwJ56g3QVh4o8bNrwIDAQAB';

export default defineConfig({
  manifestVersion: 3,
  manifest: () => ({
    name: 'Deliberate',
    description: 'Watch YouTube on purpose. No Shorts, no doomscrolling, local AI.',
    ...(process.env.DELIBERATE_STORE ? {} : { key: DEV_KEY }),
    permissions: ['storage', 'declarativeNetRequest', 'declarativeNetRequestWithHostAccess'],
    host_permissions: [
      '*://*.youtube.com/*',
      'https://i.ytimg.com/*', // thumbnails for sorting
      'http://127.0.0.1/*', // Ollama
      'http://localhost/*',
    ],
    action: { default_title: 'Deliberate' },
    declarative_net_request: {
      rule_resources: [
        { id: 'shorts_redirect', enabled: false, path: 'rules/shorts-redirect.json' },
      ],
    },
  }),
});
