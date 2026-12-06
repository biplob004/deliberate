# Deliberate

**Watch YouTube on purpose.** A browser extension that removes Shorts, hides thumbnails and
titles until you choose what you came for, and lets you ask any video a question with local
AI. See [DESIGN.md](DESIGN.md) for the full design.

**To install it, follow [INSTALL.md](INSTALL.md)** (about 10 minutes, no terminal needed).
Privacy: [PRIVACY.md](PRIVACY.md). The rest of this page is for developers.

## Status

| Milestone | State |
| --- | --- |
| M1: Core (TypeScript + WXT skeleton, YouTube module, No Shorts, tests) | ✅ Done |
| M2: Focus mode (Setup page, AI queue, sorting, category bar, Load more) | ✅ Done |
| M3: Companion + Ask video (Go companion, answers from captions, Stop) | ✅ Done |
| Watch time per category in the popup; all settings on the Setup and settings page | ✅ Done |
| M4: Spoken answers (voice picker) and conversation memory per video | ✅ Done |
| M5: Installers and store release | Next |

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

### Ask video needs the companion

```bash
cd companion
go build -o bin/deliberate-companion ./cmd/deliberate-companion
./bin/deliberate-companion install     # copies itself to your user folder, registers with your browsers
```

Then open the extension's Setup page and click **Turn on Ask video**. The companion downloads
`yt-dlp` on first use (and Deno, if the computer has neither Node.js nor Deno). Ask answers
from the video's captions; videos without captions show "no captions".

| Companion command | What it does |
| --- | --- |
| `deliberate-companion` / `install` | Install for this user (no admin rights) |
| `deliberate-companion uninstall` | Remove it and its browser registrations |
| `deliberate-companion transcript VIDEO_ID` | Print a video's transcript (for testing) |
| `deliberate-companion version` | Print the version |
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
| `npm run e2e` | Builds a test variant (`.output-e2e`) and runs the end-to-end tests. Most use live YouTube and skip themselves if Google shows its "unusual traffic" check (it does after many automated runs); memory and speech tests use a saved page and a cached transcript instead. Focus and Ask tests need Ollama with `lfm3-omni`; Ask tests need the companion built in `../companion/bin`. |
| `go test ./...` (in `companion/`) | Companion unit tests; `go test -tags network ./internal/tools` also downloads Deno |

### Project layout

```
extension/
├── entrypoints/
│   ├── background.ts          Shorts redirect rule, AI sorting, message handlers
│   ├── shorts.content/        hides Shorts, rewrites and tags Shorts links
│   ├── focus.content/         masks cards, category bar, Load more
│   ├── ask.content/           Ask buttons and the Ask panel
│   ├── watchtime.content/     counts playing time of the watched video per category
│   ├── options/               Setup checklist + every setting
│   └── popup/                 watch time per category (today / 7 / 30 days)
├── lib/
│   ├── youtube.ts             the only file that knows YouTube's page structure
│   ├── settings.ts            typed settings
│   ├── ollama.ts              Ollama client (version, model download, chat, Origin rule)
│   ├── scheduler.ts           one priority queue for every AI request
│   ├── classifier.ts          sorting + saved results
│   ├── prompts.ts             versioned prompts and answer schema
│   ├── ask.ts                 Ask pipeline: transcript → (notes) → answer
│   ├── budget.ts              fitting long transcripts into the model's context
│   ├── companion.ts           Native Messaging client for the companion
│   ├── watchtime.ts           watch-time log: per day, per category, 90 days
│   ├── speech.ts              answer text → speakable pieces
│   ├── wav.ts                 joins Ollama's WAV pieces into one file
│   └── messages.ts            typed messages between the extension's parts
├── public/rules/              declarativeNetRequest redirect rule
├── tests/                     Vitest unit tests + saved YouTube pages
└── e2e/                       Playwright tests with the real extension

companion/                     Go, no dependencies outside the standard library
├── cmd/deliberate-companion/  install / uninstall / serve the browser
└── internal/
    ├── nativemsg/             length-prefixed JSON framing
    ├── selfinstall/           copy to the user folder, register with every browser
    ├── tools/                 yt-dlp (+ Deno) download, checksum check, daily update
    ├── transcript/            caption choice, json3 parsing, cache
    └── server/                request handling, progress, cancel
```

### When YouTube changes its layout

1. Re-capture the fixtures in `tests/fixtures/` (rendered pages with scripts removed).
2. Run `npm test`. Failing tests point at what changed.
3. Fix the selectors in `lib/youtube.ts`. No other file has YouTube selectors.
