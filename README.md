# Deliberate

**Watch YouTube on purpose.** A browser extension that removes Shorts, hides thumbnails and
titles until you choose what you came for, and lets you ask any video a question with local
AI. See [DESIGN.md](DESIGN.md) for the full design.

## Status

| Milestone | State |
| --- | --- |
| M1: Core (TypeScript + WXT skeleton, YouTube module, No Shorts, tests) | ✅ Done |
| M2: Focus mode (Setup page, AI queue, sorting, category bar, Load more) | ✅ Done |
| M3: Companion + Ask video | Next |
| M4: Voice + conversation memory | Planned |
| M5: Installers and store release | Planned |

## Use it now

```bash
cd extension
npm install
npm run build              # builds .output/chrome-mv3 with the fixed development ID
```

Then in Chrome: `chrome://extensions` → turn on **Developer mode** → **Load unpacked** →
choose `extension/.output/chrome-mv3`. The extension ID will be
`dfognddmdpjplifhkdcmjbcakgeofdkg`.

After changing code, run `npm run build` again and click reload on the extension.
For live reloading while developing, use `npm run dev`, which opens a browser with the
extension loaded.

## Develop

| Command | What it does |
| --- | --- |
| `npm run dev` | Development browser with hot reload |
| `npm run build` | Build for loading unpacked (fixed extension ID) |
| `npm run build:store` / `npm run zip` | Build / package for the Chrome Web Store (no `key`) |
| `npm run build:firefox` | Firefox build |
| `npm run compile` | Type-check |
| `npm test` | Unit tests: YouTube module against saved pages, AI queue, prompts |
| `npm run e2e` | End-to-end tests on live YouTube with the built extension (run `npm run build` first). The Focus tests need Ollama with `lfm3-omni`. |

### Project layout

```
extension/
├── entrypoints/
│   ├── background.ts          Shorts redirect rule, AI sorting, message handlers
│   ├── shorts.content/        hides Shorts, rewrites and tags Shorts links
│   ├── focus.content/         masks cards, category bar, Load more
│   ├── options/               Setup checklist + Focus settings
│   └── popup/                 quick switches
├── lib/
│   ├── youtube.ts             the only file that knows YouTube's page structure
│   ├── settings.ts            typed settings
│   ├── ollama.ts              Ollama client (version, model download, chat, Origin rule)
│   ├── scheduler.ts           one priority queue for every AI request
│   ├── classifier.ts          sorting + saved results
│   ├── prompts.ts             versioned prompts and answer schema
│   └── messages.ts            typed messages between the extension's parts
├── public/rules/              declarativeNetRequest redirect rule
├── tests/                     Vitest unit tests + saved YouTube pages
└── e2e/                       Playwright tests with the real extension
```

### When YouTube changes its layout

1. Re-capture the fixtures in `tests/fixtures/` (rendered pages with scripts removed).
2. Run `npm test`. Failing tests point at what changed.
3. Fix the selectors in `lib/youtube.ts`. No other file has YouTube selectors.
