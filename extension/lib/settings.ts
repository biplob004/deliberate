import { storage } from 'wxt/utils/storage';

// ---- No Shorts ----

/** Hide Shorts everywhere on YouTube. */
export const hideShorts = storage.defineItem<boolean>('sync:hideShorts', { fallback: true });

/** Open /shorts/ links in the normal player. Only applies while Shorts are hidden. */
export const redirectShorts = storage.defineItem<boolean>('sync:redirectShorts', { fallback: true });

// ---- Focus mode ----

export const DEFAULT_CATEGORIES = [
  'Education',
  'Science & Tech',
  'News & Politics',
  'Music',
  'Gaming',
  'Comedy & Entertainment',
  'Sports',
  'Food & Cooking',
  'Lifestyle & Vlogs',
  'Clickbait & Drama',
  'Other',
];

/** Hide thumbnails and titles until a category is picked. */
export const focusMode = storage.defineItem<boolean>('sync:focusMode', { fallback: true });

/** Categories the model chooses from. Keep an "Other". */
export const categories = storage.defineItem<string[]>('sync:categories', { fallback: DEFAULT_CATEGORIES });

/** Sort by title only, without the thumbnail. Faster on computers without a GPU. */
export const lightMode = storage.defineItem<boolean>('sync:lightMode', { fallback: false });

/** The category currently shown. Shared by all tabs and kept across refreshes. */
export const activeCategory = storage.defineItem<string | null>('local:activeCategory', { fallback: null });

// ---- Watch time ----

/** Count how long videos of each category are watched (stored only on this computer). */
export const trackWatchTime = storage.defineItem<boolean>('sync:trackWatchTime', { fallback: true });

/** Which range the popup shows. */
export const statsRange = storage.defineItem<'today' | 'week' | 'month'>('local:statsRange', { fallback: 'today' });

// ---- Ask video ----

/** Answer as written text or as speech (plus the text). */
export const askOutput = storage.defineItem<'text' | 'audio'>('sync:askOutput', { fallback: 'text' });

/** Voice for spoken answers (one of the model's voices). */
export const voice = storage.defineItem<string>('sync:voice', { fallback: 'female-american-english' });

// ---- AI ----

export const ollamaUrl = storage.defineItem<string>('sync:ollamaUrl', { fallback: 'http://127.0.0.1:11434' });
export const model = storage.defineItem<string>('sync:model', { fallback: 'lfm3-omni' });

/** Oldest Ollama release that runs lfm3-omni with speech. */
export const MIN_OLLAMA_VERSION = '0.40.13';
