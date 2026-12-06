import { browser } from 'wxt/browser';
import { Ollama, compareVersions, ollamaFor } from '@/lib/ollama';
import { parseWav, joinWav } from '@/lib/wav';
import { send } from '@/lib/messages';
import * as settings from '@/lib/settings';
import { watchLog } from '@/lib/watchtime';

type StepState = 'ok' | 'todo' | 'error' | 'working' | 'idle';
const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

function step(name: string) {
  const li = $(`li[data-step="${name}"]`);
  return {
    li,
    set(state: StepState, detail: string, ...actions: HTMLElement[]) {
      li.dataset.state = state;
      li.querySelector('.detail')!.textContent = detail;
      li.querySelector('.actions')!.replaceChildren(...actions);
    },
    progress: li.querySelector('progress'),
  };
}

function button(text: string, onClick: () => void, primary = false) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  if (primary) b.className = 'primary';
  b.addEventListener('click', onClick);
  return b;
}

function link(text: string, href: string) {
  const a = document.createElement('a');
  a.className = 'button primary';
  a.textContent = text;
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

function ollamaDownloadUrl() {
  const p = navigator.platform.toLowerCase();
  if (p.startsWith('win')) return 'https://ollama.com/download/windows';
  if (p.startsWith('mac')) return 'https://ollama.com/download/mac';
  return 'https://ollama.com/download/linux';
}

// ---- Setup checklist ----

const ollamaStep = step('ollama');
const modelStep = step('model');
const speedStep = step('speed');
let pulling = false;
let polling: ReturnType<typeof setTimeout> | undefined;

async function check() {
  clearTimeout(polling);
  const [url, modelName] = await Promise.all([settings.ollamaUrl.getValue(), settings.model.getValue()]);
  const ollama = await ollamaFor(url);

  const version = await ollama.version();
  if (!version) {
    ollamaStep.set('todo', `Not found at ${url}. Install Ollama, then come back. This page checks again every few seconds.`,
      link('Download Ollama', ollamaDownloadUrl()));
    modelStep.set('idle', 'Waiting for Ollama.');
    speedStep.set('idle', 'Waiting for the model.');
    polling = setTimeout(check, 3000);
    return;
  }
  if (compareVersions(version, settings.MIN_OLLAMA_VERSION) < 0) {
    ollamaStep.set('todo', `Version ${version} is too old. Deliberate needs ${settings.MIN_OLLAMA_VERSION} or later.`,
      link('Update Ollama', ollamaDownloadUrl()));
    polling = setTimeout(check, 5000);
    return;
  }
  ollamaStep.set('ok', `Running, version ${version}.`);

  if (pulling) return;
  let has = false;
  try {
    has = await ollama.hasModel(modelName);
  } catch (e) {
    modelStep.set('error', (e as Error).message);
    return;
  }
  if (!has) {
    modelStep.set('todo', `"${modelName}" isn't downloaded yet. It's about 2 GB.`,
      button('Download AI model', () => void pull(ollama, modelName), true));
    speedStep.set('idle', 'Waiting for the model.');
    return;
  }
  modelStep.set('ok', `"${modelName}" is ready.`);
  if (speedStep.li.dataset.state !== 'ok') {
    speedStep.set('todo', 'Sorts three sample videos to see how fast your computer is.',
      button('Run speed check', () => void speedTest(), true));
  }
}

async function pull(ollama: Ollama, modelName: string) {
  pulling = true;
  const bar = modelStep.progress!;
  bar.hidden = false;
  bar.removeAttribute('value');
  modelStep.set('working', 'Starting download…');
  try {
    await ollama.pull(modelName, (fraction, status) => {
      if (fraction === null) {
        bar.removeAttribute('value');
        modelStep.li.querySelector('.detail')!.textContent = status || 'Preparing…';
      } else {
        bar.value = fraction;
        modelStep.li.querySelector('.detail')!.textContent = `Downloading: ${Math.round(fraction * 100)}%`;
      }
    });
    bar.hidden = true;
  } catch (e) {
    modelStep.set('error', `Download failed: ${(e as Error).message}`,
      button('Try again', () => void pull(ollama, modelName), true));
    bar.hidden = true;
    pulling = false;
    return;
  }
  pulling = false;
  await check();
}

async function speedTest() {
  speedStep.set('working', 'Sorting three sample videos… (the first run also loads the model)');
  const res = await send('speed-test', {});
  if ('error' in res) {
    speedStep.set('error', res.error, button('Try again', () => void speedTest(), true));
    return;
  }
  const s = res.msPerVideo / 1000;
  const light = await settings.lightMode.getValue();
  if (s > 3 && !light) {
    speedStep.set('todo', `${s.toFixed(1)} s per video. That's slow for Focus mode; Light mode sorts by title only and is much faster.`,
      button('Turn on Light mode', async () => {
        await settings.lightMode.setValue(true);
        $<HTMLInputElement>('#lightMode').checked = true;
        speedStep.set('ok', 'Light mode is on.');
      }, true));
  } else {
    speedStep.set('ok', `${s.toFixed(1)} s per video. Focus mode is ready: open YouTube and refresh.`);
  }
}

// ---- Ask video: permission + companion ----

const companionStep = step('companion');
const howto = companionStep.li.querySelector<HTMLElement>('.howto')!;
let companionPoll: ReturnType<typeof setTimeout> | undefined;

function companionHowTo(): string {
  const p = navigator.platform.toLowerCase();
  const file = p.startsWith('win')
    ? 'deliberate-companion-windows-x64.exe'
    : p.startsWith('mac')
      ? 'deliberate-companion-macos-arm64 (Apple Silicon) or -x64 (Intel)'
      : 'deliberate-companion-linux-x64';
  return [
    `1. Download ${file} from the project's Releases page.`,
    '2. Run it once (double-click). It installs itself for your user and',
    '   registers with your browsers. No admin rights needed.',
    '3. Come back here. This page checks again every few seconds.',
    '',
    'Building from source instead:',
    '  cd companion && go build -o bin/deliberate-companion ./cmd/deliberate-companion',
    '  ./bin/deliberate-companion install',
  ].join('\n');
}

async function checkCompanion() {
  clearTimeout(companionPoll);
  howto.hidden = true;
  const res = await send('companion-status', {});
  if (res.state === 'permission') {
    companionStep.set('todo', 'Allow Deliberate to talk to its companion app.',
      button('Turn on Ask video', async () => {
        if (await browser.permissions.request({ permissions: ['nativeMessaging'] })) void checkCompanion();
      }, true));
    return;
  }
  if (res.state === 'missing') {
    companionStep.set('todo', 'The companion app isn\'t installed yet.');
    howto.textContent = companionHowTo();
    howto.hidden = false;
    companionPoll = setTimeout(checkCompanion, 3000);
    return;
  }
  if (res.state !== 'ok') {
    companionStep.set('error', res.msg, button('Check again', () => void checkCompanion()));
    return;
  }
  const { tools } = res;
  const notes = [`Companion ${res.version} is installed.`];
  if (!tools.ffmpeg) notes.push('ffmpeg wasn\'t found, so videos without captions can\'t be transcribed yet.');
  if (!tools.ytdlp) {
    companionStep.set('todo', `${notes.join(' ')} It still needs to download yt-dlp (about 40 MB, one time).`,
      button('Download now', async () => {
        companionStep.set('working', 'Downloading yt-dlp…');
        const r = await send('companion-prepare', {});
        if ('error' in r) companionStep.set('error', r.error, button('Try again', () => void checkCompanion(), true));
        else void checkCompanion();
      }, true));
    return;
  }
  notes.push(`yt-dlp ${tools.ytdlp}${tools.jsRuntime ? ` with ${tools.jsRuntime}` : ''} is ready.`);
  companionStep.set(tools.ffmpeg ? 'ok' : 'todo', notes.join(' '));
}

// ---- Focus settings ----

const form = $<HTMLFormElement>('#settings');
const statusEl = $('#status');

function flash(msg: string, isErr = false) {
  statusEl.textContent = msg;
  statusEl.classList.toggle('err', isErr);
  if (!isErr) setTimeout(() => (statusEl.textContent = ''), 2500);
}

async function loadForm() {
  $<HTMLInputElement>('#focusMode').checked = await settings.focusMode.getValue();
  $<HTMLInputElement>('#lightMode').checked = await settings.lightMode.getValue();
  $<HTMLTextAreaElement>('#categories').value = (await settings.categories.getValue()).join('\n');
  $<HTMLInputElement>('#ollamaUrl').value = await settings.ollamaUrl.getValue();
  $<HTMLInputElement>('#model').value = await settings.model.getValue();
}

$<HTMLInputElement>('#focusMode').addEventListener('change', (e) =>
  void settings.focusMode.setValue((e.target as HTMLInputElement).checked).then(() => flash('Saved')));
$<HTMLInputElement>('#lightMode').addEventListener('change', (e) =>
  void settings.lightMode.setValue((e.target as HTMLInputElement).checked).then(() => flash('Saved')));

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const cats = [...new Set($<HTMLTextAreaElement>('#categories').value.split('\n').map((s) => s.trim()).filter(Boolean))];
  if (cats.length < 2) return flash('Add at least two categories.', true);
  if (cats.length > 30) return flash('Use 30 categories or fewer.', true);

  const url = $<HTMLInputElement>('#ollamaUrl').value.trim().replace(/\/+$/, '');
  try {
    if (!/^https?:$/.test(new URL(url).protocol)) throw new Error();
  } catch {
    return flash('The Ollama address must start with http:// or https://', true);
  }
  const modelName = $<HTMLInputElement>('#model').value.trim();
  if (!modelName) return flash('Enter a model name.', true);

  await Promise.all([
    settings.categories.setValue(cats),
    settings.ollamaUrl.setValue(url),
    settings.model.setValue(modelName),
  ]);
  $<HTMLTextAreaElement>('#categories').value = cats.join('\n');
  flash('Saved');
  void check();
});

$('#clearCache').addEventListener('click', async () => {
  await send('clear-cache', {});
  flash('Done. Refresh YouTube to sort its videos again.');
});

// ---- Shorts and watch time: switches save immediately ----

function bindSwitch(id: string, item: { getValue(): Promise<boolean>; setValue(v: boolean): Promise<void> }, after?: () => void) {
  const box = $<HTMLInputElement>(`#${id}`);
  void item.getValue().then((v) => {
    box.checked = v;
    after?.();
  });
  box.addEventListener('change', () => void item.setValue(box.checked).then(() => {
    flash('Saved');
    after?.();
  }));
}

const syncRedirect = () => {
  const redirect = $<HTMLInputElement>('#redirectShorts');
  redirect.disabled = !$<HTMLInputElement>('#hideShorts').checked;
  redirect.closest('label')!.style.opacity = redirect.disabled ? '0.55' : '';
};
bindSwitch('hideShorts', settings.hideShorts, syncRedirect);
bindSwitch('redirectShorts', settings.redirectShorts, syncRedirect);
bindSwitch('trackWatchTime', settings.trackWatchTime);

// Two clicks to clear, so one stray click can't wipe 90 days of history.
const clearBtn = $<HTMLButtonElement>('#clearWatch');
let confirmTimer: ReturnType<typeof setTimeout> | undefined;
clearBtn.addEventListener('click', async () => {
  const status = $('#watchStatus');
  if (!clearBtn.classList.contains('danger')) {
    clearBtn.classList.add('danger');
    clearBtn.textContent = 'Click again to clear all watch history';
    confirmTimer = setTimeout(() => {
      clearBtn.classList.remove('danger');
      clearBtn.textContent = 'Clear watch history';
    }, 4000);
    return;
  }
  clearTimeout(confirmTimer);
  await watchLog.setValue({});
  clearBtn.classList.remove('danger');
  clearBtn.textContent = 'Clear watch history';
  status.textContent = 'Watch history cleared.';
  setTimeout(() => (status.textContent = ''), 2500);
});

// ---- Voice ----

const voiceSel = $<HTMLSelectElement>('#voice');
const voiceStatus = $('#voiceStatus');

async function loadVoices() {
  const [url, modelName, current] = await Promise.all([
    settings.ollamaUrl.getValue(),
    settings.model.getValue(),
    settings.voice.getValue(),
  ]);
  let voices: string[] = [];
  try {
    voices = await (await ollamaFor(url)).voices(modelName);
  } catch {
    /* Ollama not running: show the saved voice only */
  }
  if (!voices.includes(current)) voices.unshift(current);
  voiceSel.replaceChildren(...voices.map((v) => new Option(v.replace(/-/g, ' '), v, false, v === current)));
}

voiceSel.addEventListener('change', () => void settings.voice.setValue(voiceSel.value).then(() => flash('Saved')));

$('#playVoice').addEventListener('click', async () => {
  voiceStatus.textContent = 'Speaking…';
  voiceStatus.classList.remove('err');
  try {
    const [url, modelName] = await Promise.all([settings.ollamaUrl.getValue(), settings.model.getValue()]);
    const wav = await (await ollamaFor(url)).speech(modelName, 'This is how your spoken answers will sound.', voiceSel.value);
    const audio = new Audio(URL.createObjectURL(new Blob([joinWav([parseWav(wav)])], { type: 'audio/wav' })));
    await audio.play();
    voiceStatus.textContent = '';
  } catch (e) {
    voiceStatus.textContent = (e as Error).message;
    voiceStatus.classList.add('err');
  }
});

void loadVoices();
void loadForm();
void check();
void checkCompanion();
