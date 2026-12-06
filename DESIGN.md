# Deliberate: design document

> **Watch YouTube on purpose.**
> A browser extension that removes Shorts, hides every thumbnail and title until you choose
> what you came for, and lets you ask any video a question (answered in text or speech) before
> you spend time watching it. All AI runs locally on your own machine.

| | |
| --- | --- |
| Status | Design for v1 (a rewrite of a working prototype) |
| Reference implementation | The `no-short` prototype repo: plain JavaScript extension + Python helper |
| Platforms | Chrome / Chromium-based browsers first, Firefox second |
| AI | Local only: Ollama with `lfm3-omni` (vision, speech-to-text, text-to-speech) |

---

## 1. The problem

YouTube is built to keep you watching. Three things do most of the work:

1. **Shorts:** an endless vertical feed with no natural stopping point.
2. **Thumbnails and titles:** designed to be clicked, often with exaggerated faces and
   shock text.
3. **Infinite scroll:** there is always one more row.

Blocking YouTube doesn't work for people who use it to learn. The goal is to keep the useful
part and remove the pull: you decide what kind of video you want *before* anything tempts you,
and you can find out what a video says *before* you give it 30 minutes.

## 2. What the product does

| Feature | What the user sees | Needs |
| --- | --- | --- |
| **No Shorts** | Shorts shelves, tabs, sidebar entries and cards are gone. `/shorts/` links open in the normal player. | Nothing |
| **Focus mode** | Every video card is a grey tile showing only its category. A bar lists the categories on the page; pick one to see those videos. No infinite scroll; **Load more** fetches one batch. | Ollama |
| **Ask video** | An **Ask** button on every card and on the watch page. Ask a question or get a summary, answered as text or spoken audio, with memory of the conversation. | Ollama + companion app |

The features are **tiered on purpose**. Each tier works without the ones below it, so someone
who only wants Shorts gone installs one extension and nothing else.

---

## 3. Name

**Deliberate**: *Watch YouTube on purpose.*

Why this name:

- It describes the behaviour change ("deliberate viewing") rather than the mechanism
  ("Shorts blocker", "AI filter"), so it still fits as features grow.
- It's one ordinary word, easy to say in a post or a demo.
- It avoids putting "YouTube" in the product name. Chrome Web Store policy restricts using
  another company's trademark in a way that suggests affiliation; "for YouTube" in the
  description is the accepted pattern.

Alternatives considered: *Intently*, *Purposeful*, *Unscroll*, *FocusFeed*.

**Before publishing:** search the Chrome Web Store, GitHub and a trademark database for
"Deliberate" to confirm it isn't already taken in this space.

| Item | Value |
| --- | --- |
| Extension name | Deliberate |
| Store subtitle | Watch YouTube on purpose. Local AI, no Shorts, no doomscrolling. |
| Companion app | `deliberate-companion` |
| Repo | `deliberate` |

---

## 4. Key decision: which language for what

The reference prototype used plain JavaScript for the extension and a Python HTTP server as
the helper. Each part was reconsidered from scratch.

### 4.1 The extension: TypeScript

A browser extension must run JavaScript, so the real choice is plain JS or TypeScript.

**Decision: TypeScript, built with [WXT](https://wxt.dev)** (a Vite-based framework for
Manifest V3 extensions).

- The extension passes many message shapes between content scripts, background worker,
  popup and companion. Typed messages catch mismatches at build time. The prototype had
  real bugs of this kind.
- WXT produces Chrome and Firefox builds from one codebase and handles manifest generation,
  hot reload and zip packaging for the stores.
- Fewer moving parts than a hand-rolled Vite config.

### 4.2 The companion: Go (single binary), over Native Messaging

Ask video needs something outside the browser, because browsers can no longer fetch
YouTube captions or audio (see [Lessons](#11-lessons-from-the-prototype)). That something has
to run `yt-dlp` and `ffmpeg`.

| Option | Pros | Cons |
| --- | --- | --- |
| **Python HTTP server** (prototype) | `yt-dlp` is a Python library; fastest to build | Users must install Python and a venv; needs an always-running service and an open port; port must be protected from websites |
| **Python via Native Messaging** | Same code, no port | Still needs Python installed; packaging (PyInstaller) is fiddly per OS |
| **Node.js companion** | Same language as the extension | Still needs a runtime installed or a large bundled binary |
| **Go via Native Messaging** ✅ | One small static binary per OS; no runtime to install; trivial cross-compiling; no port or service | Second language in the repo; `yt-dlp` runs as a subprocess instead of a library |

**Decision: a Go binary, connected with Chrome
[Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging).**

- **No background service and no port.** The browser starts the companion when the extension
  connects and stops it when the extension disconnects. Only the extension IDs listed in the
  companion's manifest can talk to it, so websites can't reach it at all. This removes the
  prototype's systemd unit, the port and the `Origin` checks.
- **Easy for others to install.** One file per OS that installs itself when run (see
  [Installation](#9-installation-from-a-linkedin-link-to-working-in-10-minutes)), instead of
  "install Python, create a venv, enable a service". This is the deciding reason.
- **`yt-dlp` stays current.** The companion downloads the official standalone `yt-dlp`
  binary on first run and runs `yt-dlp -U` at most once a day. YouTube changes often, and
  an outdated `yt-dlp` was the prototype's most common failure.
- **`ffmpeg`:** uses the system's copy when present; otherwise downloads a static build on first
  use.

Python remains a good choice for a personal tool, and the prototype proves the pipeline.
For something other people install from a LinkedIn link, a single binary is the better
experience.

### 4.3 The AI: local Ollama with `lfm3-omni`

- **Local only.** Viewing habits are personal data; nothing goes to a cloud API.
- **One model for everything.** `lfm3-omni` (1.7B parameters, about 2 GB) handles images,
  speech-to-text and text-to-speech, so one download covers all features and fits a
  consumer GPU.
- **Behind an interface.** All AI calls go through one `AiProvider` module, so LM Studio,
  llama.cpp's server, or a larger model can be added later without touching features.

---

## 5. Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser: Deliberate extension (TypeScript)"]
    CS1["shorts.content.ts<br/>hide Shorts, rewrite links"]
    CS2["focus.content.ts<br/>mask cards, category bar"]
    CS3["ask.content.ts<br/>Ask buttons + panel"]
    BG["background.ts<br/>scheduler · cache · AI client"]
    POP["popup + options pages"]
  end
  subgraph Local["Your machine"]
    OL["Ollama<br/>lfm3-omni"]
    CO["deliberate-companion (Go)"]
    YT["yt-dlp + ffmpeg"]
  end
  CS2 -- "classify(video)" --> BG
  CS3 -- "ask(video, question)" --> BG
  BG -- "HTTP /api/chat (images)" --> OL
  BG -- "HTTP /api/chat (answers), /v1/audio/speech" --> OL
  BG -- "Native Messaging" --> CO
  CO --> YT
  CO -- "/v1/audio/transcriptions" --> OL
  POP --> BG
```

### 5.1 Components

| Component | Responsibility |
| --- | --- |
| `shorts.content.ts` | Marks the page, applies Shorts-hiding CSS, rewrites `/shorts/` links and tags them as Shorts. |
| `focus.content.ts` | Finds video cards, masks them, shows the category bar, blocks infinite scroll. |
| `ask.content.ts` | Adds Ask buttons, renders the panel, keeps the conversation for each video. |
| `background.ts` | Owns all outgoing traffic: an **AI scheduler**, the category cache, and the companion connection. |
| `lib/youtube.ts` | **The only file that knows YouTube's page structure** (selectors for cards, titles, Shorts). |
| `deliberate-companion` | **Only** gets transcripts: captions, or audio transcribed by Ollama. Answering and speech happen in the extension, so every answer request goes through the AI scheduler and the prompts stay in one language. |

### 5.2 The AI scheduler (new in the redesign)

In the prototype, Focus mode and Ask video sent requests to Ollama independently. When they
overlapped with different settings, Ollama reloaded the model repeatedly and once stalled
completely. The redesign routes every extension-side AI call through one queue:

- **Priorities:** Ask requests, then cards on screen, then cards below the fold
  (found with `IntersectionObserver`, so sorting follows what you can see).
- **Concurrency of 2**, and classification pauses while an Ask request is running.
- **One fixed context size for every request**, so the model is never reloaded.
- **Deduplication:** the same video requested by two tabs is sorted once.

---

## 6. How each feature works

### 6.1 No Shorts

1. At `document_start`, set `<html data-deliberate-shorts="hide">`; CSS hides every known
   Shorts surface before it paints.
2. A `declarativeNetRequest` rule redirects `/shorts/<id>` to `/watch?v=<id>`.
3. In-page Shorts links are rewritten to `/watch` **and tagged `data-short`**, so Focus mode
   and Ask never mistake a rewritten Short for a normal video.

### 6.2 Focus mode

1. **Mask early.** CSS hides card contents as soon as the page loads, before any script runs,
   so thumbnails never flash.
2. **Collect.** For each card: video ID, title, channel. The thumbnail URL comes from the ID
   (`i.ytimg.com/vi/<id>/mqdefault.jpg`).
3. **Classify.** The background fetches the thumbnail and calls `/api/chat` with the image. The
   response is constrained by a JSON schema whose fields come in a fixed order:
   1. `thumbnail`: one sentence describing what is visible.
   2. `title_meaning`: what the title says the video is about.
   3. `category`: an `enum` of the user's categories.

   Writing the observations first makes the model look before it decides.
4. **Cache.** Results are stored per video, keyed by model, category list and prompt version,
   so changing any of these re-sorts automatically.
5. **Reveal.** Choosing a category shows those cards. The selection is shared by all tabs and
   survives refreshes.
6. **No infinite scroll.** YouTube's loading spinner is hidden while Focus mode is on;
   **Load more** shows it for exactly one batch.

Default categories: Education · Science & Tech · News & Politics · Music · Gaming ·
Comedy & Entertainment · Sports · Food & Cooking · Lifestyle & Vlogs · Clickbait & Drama ·
Other. Users can edit them.

### 6.3 Ask video

```mermaid
sequenceDiagram
  participant P as Ask panel
  participant B as Background
  participant C as Companion (Go)
  participant Y as yt-dlp / ffmpeg
  participant O as Ollama (lfm3-omni)
  P->>B: ask(videoId, question) over a port
  Note over B: pause card sorting
  B->>C: {type:"transcript", videoId} via Native Messaging
  alt transcript cached
    C-->>B: progress "Using saved transcript"
  else captions exist
    C->>Y: yt-dlp -J, then the best caption track (json3)
  else no captions
    C->>Y: download audio, split into 3-min pieces
    C->>O: /v1/audio/transcriptions (per piece)
  end
  C-->>B: transcript (in parts under 1 MB)
  opt transcript longer than context
    B->>O: /api/chat — notes per piece (scheduler, Ask priority)
  end
  B->>O: /api/chat — answer
  opt output = audio (M4)
    B->>O: /v1/audio/speech
  end
  B-->>P: progress, then the answer
  Note over B: resume card sorting
```

- **Caption choice:** manual captions in the video's language, then English, then the
  auto-generated original-language track (`<lang>-orig`). Never machine translations; they
  are rate-limited and less accurate.
- **Long videos:** the transcript is split by an estimated token count (non-Latin scripts
  count as more tokens per character) and condensed into notes, repeating until it fits.
- **Conversation memory:** the panel keeps each video's conversation for the session. The
  last turns are sent as real `user`/`assistant` messages, trimmed to a token budget; the
  transcript goes in the system message.
- **Timestamps:** text answers cite `[m:ss]`; the panel turns these into links that jump to
  that moment.
- **Speech:** the answer is written for listening (plain sentences, no markdown or
  timestamps, under 150 words), then spoken in pieces by Ollama's `/v1/audio/speech` in the
  voice chosen in settings (the list comes from the model via `/api/show`). Ollama only returns
  WAV or raw PCM, so the extension joins the WAV pieces itself and writes one header with the
  right sizes; no ffmpeg is involved. The panel plays it and pauses the YouTube video.
- **Stop:** closing the panel's connection aborts the Ollama request and sends the companion a
  `cancel`, which kills the running `yt-dlp`/`ffmpeg`.

### 6.4 Extension ↔ companion protocol

Every message carries a request `id`. All messages are JSON.

| Request (→ companion) | Replies (← companion) |
| --- | --- |
| `{id, type:"hello"}` | `{id, type:"hello", version, tools:{ytdlp, ffmpeg, jsRuntime}}` |
| `{id, type:"prepare"}` (download/update tools) | `{id, type:"progress", msg}`…, then `{id, type:"ready", tools}` |
| `{id, type:"transcript", videoId, ollamaUrl, model}` | `{id, type:"progress", msg}`…, then `{id, type:"transcript", meta:{title, channel, duration, language, source}, parts}` and `{id, type:"text", seq, text}` × parts |
| `{id, type:"cancel", target}` | stops request `target` |

Any request can end with `{id, type:"error", code, msg}`. Codes are stable so the panel can
show a specific fix: `COMPANION_MISSING`, `COMPANION_PERMISSION`, `TOOLS_MISSING`,
`FFMPEG_MISSING`, `YTDLP_BLOCKED`, `VIDEO_UNAVAILABLE`, `NO_SPEECH`, `TOO_LONG`, `OLLAMA_DOWN`,
`MODEL_MISSING`, `CANCELLED`.

Transcript text is split into parts of 256 KB so no message reaches Native Messaging's 1 MB
limit.

---

## 7. Data and storage

| Data | Where | Lifetime |
| --- | --- | --- |
| Settings (categories, model, voice, toggles) | `chrome.storage.sync` | Follows the user's browser profile |
| Category per video | `chrome.storage.local`, keyed by `v{prompt}:{model}:{categories hash}` | Last 5,000 videos |
| Selected category | `chrome.storage.local` | Until changed |
| Ask conversations | Tab memory | Until the tab closes |
| Transcripts | Companion cache directory (per OS) | 30 days, maximum 500 MB |
| Downloaded audio | Temporary directory | Deleted after transcription |

Nothing is sent anywhere except the user's own Ollama and, through `yt-dlp`, YouTube itself.
No analytics or telemetry.

---

## 8. Permissions and security

| Permission | Why |
| --- | --- |
| `storage` | Settings and caches |
| `declarativeNetRequest` | Shorts redirect; set `Origin` on the extension's own requests to Ollama |
| `nativeMessaging` | Talk to the companion (optional permission, requested when Ask is first used) |
| Host: `*.youtube.com` | Content scripts |
| Host: `i.ytimg.com` | Fetch thumbnails for classification |
| Host: `127.0.0.1`, `localhost` | Reach Ollama |

- **Native Messaging** restricts the companion to Deliberate's extension IDs. No website can
  reach it.
- The companion validates video IDs (`^[A-Za-z0-9_-]{11}$`) and never passes user text to a
  shell.
- The `Origin` change applies only to requests *initiated by the extension itself*
  (`initiatorDomains: [extension id]`), so websites cannot use it to reach Ollama.

---

## 9. Installation: from a LinkedIn link to working in 10 minutes

**Goal:** someone who has never opened a terminal can install Deliberate on Windows, macOS or
Linux in about 10 minutes, and every step after the first one is guided by the extension
itself.

### 9.1 What the user does

| Step | User action | Unlocks |
| --- | --- | --- |
| 1 | Click **Add to Chrome** on the Chrome Web Store page | No Shorts, immediately. The **Setup** page opens. |
| 2 | Click **Download Ollama**, run its installer | (Setup page detects Ollama automatically) |
| 3 | Click **Download AI model (2 GB)** and wait for the progress bar | Focus mode |
| 4 | Click **Download companion**, run the file once | Ask video |

The user never types a command, edits a config file or installs Python.

### 9.2 The Setup page

A page inside the extension (`setup.html`) that opens on install and stays available from the
popup. It runs a checklist and shows exactly one next action at a time:

| Check | How it's detected | If it fails |
| --- | --- | --- |
| Ollama installed and running | `GET http://127.0.0.1:11434/api/version` | **Download Ollama** button, linked to the right installer for the user's OS. The page re-checks every 3 seconds, so it turns green as soon as the installer finishes. |
| Ollama new enough | Version ≥ 0.40.13 | "Update Ollama" with the same link |
| Model downloaded | `GET /api/tags` lists `lfm3-omni` | **Download AI model** button. The extension calls `POST /api/pull` itself and shows a live progress bar, so the user never runs `ollama pull`. |
| Speed test | Sorts 3 sample videos and times them | On slow machines (no GPU, over 3 s per video), offers **Light mode**: sort by title only, without the image. |
| Companion connected | Native Messaging `hello` | **Download companion** for the detected OS, with one line of instructions |
| `yt-dlp` and `ffmpeg` ready | Reported by the companion's `hello` | The companion downloads them itself; the page shows its progress. |

When every check passes, the page shows a short tour of the three features and closes.

### 9.3 The companion installs itself

There is no separate installer program. The companion is one file per platform, published on
GitHub Releases by a build pipeline:

| Platform | File |
| --- | --- |
| Windows (x64) | `deliberate-companion-windows-x64.exe` |
| macOS (Apple Silicon / Intel) | `deliberate-companion-macos-arm64` / `-x64` |
| Linux (x64 / ARM64) | `deliberate-companion-linux-x64` / `-arm64` |

**Running it once, by double-clicking, installs it:**

1. It copies itself into the user's own application folder, so no administrator rights are
   needed:
   - Windows: `%LOCALAPPDATA%\Deliberate`
   - macOS: `~/Library/Application Support/Deliberate`
   - Linux: `~/.local/share/deliberate`
2. It registers itself with **every browser it finds**: Chrome, Chromium, Edge, Brave and
   Firefox. This means writing the Native Messaging manifest into each browser's folder
   (on Windows, a registry key under `HKEY_CURRENT_USER`).
3. It shows a "Deliberate companion installed. You can close this window." message. The
   Setup page in the browser turns green.

After that, the browser starts the companion when it's needed and stops it afterwards. There's
no background service and nothing to start at login.

**On first use**, the companion downloads the standalone `yt-dlp` and, if the system has
none, a static `ffmpeg` build into its own folder. It keeps `yt-dlp` current (at most one
update check a day), and checks GitHub Releases for a newer companion when the extension
connects.

**Uninstall:** run it with `--uninstall`, or use **Remove companion** on the Setup page. This
removes the browser registrations and its folder.

### 9.4 Things that make or break installation

- **Fixed extension ID.** Native Messaging only accepts listed extension IDs. The Chrome Web
  Store ID is built into the companion. Development builds set a fixed `key` in the manifest
  so the ID never changes between machines.
- **Unsigned-download warnings.** Windows SmartScreen and macOS Gatekeeper warn about
  unsigned programs. Code signing (a Windows certificate; Apple's developer program with
  notarization) removes the warnings but costs money every year. Until then, the Setup page
  shows the exact clicks to allow it ("More info → Run anyway" on Windows; "Open Anyway" in
  System Settings → Privacy & Security on macOS).
- **No GPU.** Everything still works on a CPU, just slower. The speed test sets expectations
  instead of letting the feature feel broken.
- **Ollama elsewhere.** Advanced users can point the Ollama URL at another machine on their
  network, or at any server with an Ollama-compatible API.
- **Why not Docker or a Python package?** Both assume a developer's tools. The target user
  has a browser and can run a downloaded file, nothing more.

---

## 10. Repository layout

```
deliberate/
├── extension/                    TypeScript · WXT
│   ├── entrypoints/
│   │   ├── background.ts
│   │   ├── shorts.content.ts
│   │   ├── focus.content.ts
│   │   ├── ask.content.ts
│   │   ├── popup/
│   │   ├── setup/                checklist + one-click model download
│   │   └── options/
│   ├── lib/
│   │   ├── youtube.ts            the only file with YouTube selectors
│   │   ├── scheduler.ts          priority queue for AI calls
│   │   ├── ai-provider.ts        Ollama client behind an interface
│   │   ├── companion.ts          Native Messaging client
│   │   ├── messages.ts           typed message definitions
│   │   └── storage.ts
│   └── tests/                    Vitest unit tests
├── companion/                    Go
│   ├── cmd/deliberate-companion/
│   ├── internal/
│   │   ├── nativemsg/            length-prefixed JSON framing
│   │   ├── tools/                download + update yt-dlp, find ffmpeg
│   │   ├── transcript/           caption selection, json3 parsing, audio fallback
│   │   ├── answer/               token budgeting, note condensing, history
│   │   └── speech/               TTS, PCM → MP3, chunking
│   │   ├── selfinstall/          copy to user folder, register with every browser, uninstall
│   │   └── update/               companion + yt-dlp updates
├── e2e/                          Playwright tests with the real extension loaded
└── docs/
```

---

## 11. Lessons from the prototype

These came up while building and testing the prototype. Each one shaped a decision above.

1. **Browsers can no longer fetch YouTube captions.** The caption URL returns `200 OK` with an
   empty body unless it carries a proof-of-origin token that only YouTube's own player can
   create. The internal transcript API returns `400`. → A companion running `yt-dlp` is
   required.
2. **Hiding cards triggers endless loading.** Collapsing hidden cards makes the page short, so
   YouTube's loader is always in view and loads forever (250+ videos in testing). → Focus mode
   blocks automatic loading and offers **Load more**.
3. **Fixing one feature broke another.** Rewriting Shorts links to `/watch` made Focus mode
   count hidden Shorts as normal videos ("6 videos" with 1 visible). → Rewritten links are
   tagged, and all YouTube knowledge lives in one module.
4. **Ollama reloads the model whenever the context size changes.** Speech and transcription
   always use the default size; mixing them with larger-context chat reloaded the model each
   time and once stalled Ollama completely. → One fixed context size; long transcripts are
   condensed piece by piece instead.
5. **Ollama rejects requests from extensions by default** (403 for `chrome-extension://`
   origins). → The extension sets `Origin` on its own requests, so users don't need to change
   Ollama's settings.
6. **Asking the model to describe before deciding improved categories.** A schema with
   `thumbnail` → `title_meaning` → `category` gave sensible, explainable results at about
   0.4 seconds per video on an RTX 3060.
7. **`yt-dlp` goes out of date quickly.** A nine-month-old version got `403` on audio
   downloads; the current one worked. → The companion updates it automatically.

---

## 12. Testing

| Level | What | Tool |
| --- | --- | --- |
| Unit | Caption choice, json3 parsing, token estimates, splitting, history trimming, message types | Vitest, `go test` |
| Fixtures | Saved YouTube HTML for home, search, watch page and channel; checks that `youtube.ts` finds the right cards and Shorts | Vitest + saved pages |
| End to end | Real browser with the extension: masking, category counts match visible cards, Load more loads one batch, Ask answers with text and audio, conversation survives switching videos | Playwright |
| Daily canary | The end-to-end suite runs once a day against live YouTube to catch layout changes early | GitHub Actions |

The prototype's manual checks become automated tests. For example, "chip counts equal
visible cards" and "no Shorts counted" were the checks that caught real bugs.

---

## 13. Performance targets

Measured on the prototype (RTX 3060, `lfm3-omni`):

| Task | Target |
| --- | --- |
| Masking visible on page load | Before first paint |
| Category for one video | < 1 s (sorted on-screen cards first) |
| Answer, 20-minute video with captions | < 10 s |
| Summary, 1-hour video | < 25 s |
| Spoken answer | + 2–5 s |
| No captions | ~1 s per minute of audio + download |

---

## 14. Milestones

| Milestone | Scope |
| --- | --- |
| **M1: Core** | WXT + TypeScript skeleton, `youtube.ts`, No Shorts, fixture tests |
| **M2: Focus** | Setup page (Ollama check, one-click model download, speed test), AI scheduler, classification with schema + cache, category bar, Load more |
| **M3: Companion** | Go companion that installs itself, Native Messaging, captions → audio fallback, text answers |
| **M4: Voice + memory** | Speech output, conversation history, timestamp links |
| **M5: Ship** | Companion builds for Windows, macOS and Linux on GitHub Releases, Chrome Web Store listing, Firefox build, install tested on a clean PC per OS, daily canary |

Ideas after v1:

- Ask "what are you here for?" when YouTube opens, and pre-select that category.
- Daily time limits per category.
- A weekly summary of time saved and clickbait avoided.
- Translation of answers and summaries into the user's language.

---

## 15. Project summary (for sharing)

**Deliberate: watch YouTube on purpose.**
A browser extension that removes Shorts and hides every thumbnail and title until you pick
what you came for. A local vision model sorts videos into categories, and you can ask any
video a question, answered in text or speech, before you watch it. Captions are used when
available; otherwise the audio is transcribed. Everything runs on your own machine with
Ollama and `lfm3-omni`: no cloud, no tracking. Setup takes about 10 minutes and is guided by
the extension, with no terminal needed.

**Built with:** TypeScript (WXT, Manifest V3) · Go · Chrome Native Messaging · Ollama ·
`lfm3-omni` · yt-dlp · ffmpeg · Playwright
