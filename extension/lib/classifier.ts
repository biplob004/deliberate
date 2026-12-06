import { storage } from 'wxt/utils/storage';
import type { VideoInfo } from './messages';
import { Ollama, installOllamaOriginRule, toBase64 } from './ollama';
import {
  CLASSIFY_PROMPT_VERSION,
  CLASSIFY_SYSTEM,
  CLASSIFY_SYSTEM_LIGHT,
  classifySchema,
  classifyUserPrompt,
  parseCategory,
} from './prompts';
import { Scheduler, type PriorityLevel } from './scheduler';
import * as settings from './settings';
import { thumbnailUrl } from './youtube';

/** The shared AI queue (also used by Ask video in a later milestone). */
export const scheduler = new Scheduler(2);

interface Config {
  ollamaUrl: string;
  model: string;
  categories: string[];
  light: boolean;
}

async function loadConfig(): Promise<Config> {
  const [ollamaUrl, model, categories, light] = await Promise.all([
    settings.ollamaUrl.getValue(),
    settings.model.getValue(),
    settings.categories.getValue(),
    settings.lightMode.getValue(),
  ]);
  return { ollamaUrl, model, categories, light };
}

/** Saved results are only valid for the same prompt, model, mode and category list. */
export const cacheSignature = (c: Config) =>
  `v${CLASSIFY_PROMPT_VERSION}|${c.model}|${c.light ? 'title' : 'image'}|${c.categories.join('|')}`;

// ---- cache: video id -> category, last CACHE_MAX videos ----

const CACHE_MAX = 5000;
interface Cache {
  sig: string;
  map: Record<string, { c: string; t: number }>;
}
const cacheItem = storage.defineItem<Cache | null>('local:categoryCache', { fallback: null });
let cache: Cache | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

async function getCache(sig: string): Promise<Cache> {
  if (!cache) {
    const saved = await cacheItem.getValue();
    cache = saved?.sig === sig ? saved : { sig, map: {} };
  } else if (cache.sig !== sig) {
    cache = { sig, map: {} };
  }
  return cache;
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!cache) return;
    const keys = Object.keys(cache.map);
    if (keys.length > CACHE_MAX) {
      keys
        .sort((a, b) => cache!.map[a]!.t - cache!.map[b]!.t)
        .slice(0, keys.length - CACHE_MAX)
        .forEach((k) => delete cache!.map[k]);
    }
    void cacheItem.setValue(cache);
  }, 1000);
}

export async function clearCache() {
  cache = null;
  await cacheItem.removeValue();
}

// ---- Ollama access ----

let originRuleFor: string | null = null;
async function client(cfg: Config): Promise<Ollama> {
  if (originRuleFor !== cfg.ollamaUrl) {
    await installOllamaOriginRule(cfg.ollamaUrl);
    originRuleFor = cfg.ollamaUrl;
  }
  return new Ollama(cfg.ollamaUrl);
}

async function fetchThumbnail(id: string): Promise<string | null> {
  try {
    const r = await fetch(thumbnailUrl(id));
    return r.ok ? toBase64(await r.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

async function classifyNow(video: VideoInfo, cfg: Config): Promise<string> {
  const ollama = await client(cfg);
  const image = cfg.light ? null : await fetchThumbnail(video.id);
  const answer = await ollama.chat({
    model: cfg.model,
    system: cfg.light ? CLASSIFY_SYSTEM_LIGHT : CLASSIFY_SYSTEM,
    user: classifyUserPrompt(cfg.categories, { ...video, hasImage: !!image }),
    images: image ? [image] : undefined,
    format: classifySchema(cfg.categories, cfg.light),
  });
  return parseCategory(answer, cfg.categories);
}

/** The video's category: from the cache, or by asking the model (queued by priority). */
export async function classify(video: VideoInfo, priority: PriorityLevel): Promise<string> {
  const cfg = await loadConfig();
  const sig = cacheSignature(cfg);
  const c = await getCache(sig);
  const hit = c.map[video.id];
  if (hit) return hit.c;

  const category = await scheduler.run(`classify:${video.id}`, priority, () => classifyNow(video, cfg));
  const now = await getCache(sig);
  if (now.sig === sig) {
    now.map[video.id] = { c: category, t: Date.now() };
    scheduleSave();
  }
  return category;
}

/** Sorts a few known videos without the cache and returns the average time per video. */
export async function speedTest(): Promise<number> {
  const cfg = await loadConfig();
  const samples: VideoInfo[] = [
    { id: 'aircAruvnKk', kind: 'video', title: 'But what is a neural network? | Deep learning chapter 1', channel: '3Blue1Brown' },
    { id: 'dQw4w9WgXcQ', kind: 'video', title: 'Rick Astley - Never Gonna Give You Up (Official Video)', channel: 'Rick Astley' },
    { id: 'jNQXAC9IVRw', kind: 'video', title: 'Me at the zoo', channel: 'jawed' },
  ];
  await classifyNow(samples[0]!, cfg); // first call may load the model; don't count it
  const t = performance.now();
  for (const s of samples) await classifyNow(s, cfg);
  return (performance.now() - t) / samples.length;
}

/** Keep the Ollama Origin rule pointed at the configured URL. */
export function watchOllamaUrl() {
  settings.ollamaUrl.watch(() => {
    originRuleFor = null;
  });
}
