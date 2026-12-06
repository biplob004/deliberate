# Install Deliberate

**Watch YouTube on purpose.** About 10 minutes, no terminal needed. Everything runs on
your own computer.

You need **Google Chrome** (or Edge, Brave or Chromium) on Windows, macOS or Linux. A
computer with a graphics card (NVIDIA or Apple Silicon) makes the AI fast; without one it
still works, just more slowly.

## 1. Add the extension

1. Download **`deliberate-extension-…-unpacked.zip`** from the
   [latest release](https://github.com/biplob004/deliberate/releases/latest).
2. Unzip it into a folder you'll keep (for example `Documents/Deliberate`). Chrome loads the
   extension from this folder, so don't delete or move it.
3. Open `chrome://extensions`, turn on **Developer mode** (top right), click
   **Load unpacked** and choose the unzipped folder.
4. Pin Deliberate from the puzzle-piece menu.

Shorts are now hidden. The **Setup** page opens and guides the rest.

## 2. Install Ollama (the local AI)

On the Setup page, click **Download Ollama** and run its installer. The page notices when
Ollama is running.

## 3. Download the AI model

Click **Download AI model** (about 2 GB, once). When it finishes, **Focus mode** is on:
refresh YouTube and every thumbnail becomes a category card.

Optional: **Run speed check**. On slow computers it offers Light mode, which sorts by title
only.

## 4. Turn on Ask video

1. Click **Turn on Ask video** and allow the permission Chrome asks for.
2. Click **Download companion**. It's a 3 MB helper that reads YouTube captions.
3. Run it once:
   - **Windows:** open the `.exe`. If Windows says it protected your PC, click
     **More info** → **Run anyway**.
   - **macOS:** open the zip, then right-click **deliberate-companion** → **Open** → **Open**.
     macOS asks once because the app isn't signed.
   - **Linux:** extract the archive and run **deliberate-companion** (file manager:
     right-click → Run, or in a terminal `./deliberate-companion`).

   It installs itself for your user only (no admin rights) and registers with your browsers.
4. Back on the Setup page the step turns green. On YouTube, every video now has a cyan
   **Ask** button.

## Using it

- **Focus mode:** pick a category in the bar at the bottom of YouTube to see those videos.
  **Load more** fetches one more batch; endless scrolling is off.
- **Ask video:** ask a question or press **Summarize**; choose **Text** or **Audio**.
  Answers come from the video's captions. Videos without captions can't be asked.
- **Watch time:** click the Deliberate icon to see how long you watched each category today,
  this week or this month.
- **Settings:** the icon's **Setup and settings** button.

## If something doesn't work

| What you see | Fix |
| --- | --- |
| "AI unavailable" in the category bar | Start Ollama (it normally starts with your computer). |
| Sorting or answers never finish | Quit Ollama and start it again. |
| "The Deliberate companion isn't installed" | Run the companion file once more (step 4). |
| "YouTube refused the request" | Wait a while and try again; the companion updates its YouTube downloader daily. |
| "This video has no captions" | Ask only works on videos with captions. |

## Uninstall

1. Remove Deliberate in `chrome://extensions`.
2. Run the companion with `uninstall` (`deliberate-companion uninstall`), or delete its folder:
   `%LOCALAPPDATA%\Deliberate` (Windows), `~/Library/Application Support/Deliberate` (macOS),
   `~/.local/share/deliberate` (Linux).
3. Optionally uninstall Ollama.
