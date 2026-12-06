# Privacy

Deliberate runs entirely on your computer. It has no servers, no accounts, no analytics and
no tracking.

**What it stores, only on your computer**

- Your settings (in your browser's extension storage; Chrome may sync them between your own
  browsers if you use Chrome sync).
- The category of videos it has sorted (last 5,000), and your watch time per category per day
  (last 90 days). You can clear watch history in the settings.
- Transcripts of videos you asked about, in the companion's cache folder (30 days).

**What it sends, and to whom**

- **Your own Ollama** (on your computer, or an address you set): video titles, thumbnails,
  transcripts and your questions, so the local AI model can sort videos and answer.
- **YouTube** (`youtube.com`, `i.ytimg.com`): the companion downloads captions of videos you
  ask about, and the extension downloads thumbnails, just like your browser does when you
  visit YouTube.
- **GitHub** (`github.com`): the companion downloads and updates `yt-dlp` (and Deno, if your
  computer has no JavaScript runtime) from their official releases.

Nothing is sent to the developer or any other party.

**Permissions**

| Permission | Why |
| --- | --- |
| Read and change youtube.com | Hide Shorts, mask videos, add Ask buttons, measure watch time |
| `i.ytimg.com` | Fetch thumbnails for sorting |
| `localhost` / `127.0.0.1` | Talk to Ollama on your computer |
| Storage | Save settings, categories and watch time |
| Block and redirect content | Open `/shorts/` links in the normal player |
| Communicate with cooperating native applications (optional) | Talk to the companion app; asked for only when you turn on Ask video |
