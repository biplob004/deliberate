/**
 * Prompts live here, versioned. Bump CLASSIFY_PROMPT_VERSION whenever the
 * classification prompt or schema changes: saved categories are keyed by it,
 * so every video is re-sorted with the new prompt.
 */
export const CLASSIFY_PROMPT_VERSION = 1;

export const CLASSIFY_SYSTEM = [
  'You sort YouTube videos into exactly one category.',
  'Work in this order and fill the JSON fields in this order:',
  '1. "thumbnail": in one short sentence, describe what is actually visible in the thumbnail ' +
    '(people, objects, setting, any text written on it, the style such as screenshot, diagram, shocked face, game footage).',
  '2. "title_meaning": in one short sentence, say what the title tells you the video is about, ignoring hype words.',
  '3. "category": using both, choose the one category that best describes the video\'s real content. ' +
    'When the thumbnail and title disagree, trust the specific subject over the style.',
  'Exaggerated faces, all-caps shock text, rage-bait or gossip with little real content belong in a ' +
    'clickbait/drama category if one exists.',
  'Reply only with JSON.',
].join('\n');

/** Light mode: no image, so the model works from the title alone. */
export const CLASSIFY_SYSTEM_LIGHT = [
  'You sort YouTube videos into exactly one category from their title.',
  'Fill the JSON fields in order: "title_meaning" (one short sentence on what the video is about, ignoring hype words), ' +
    'then "category" (the one category that best fits).',
  'Sensational, rage-bait or gossip titles belong in a clickbait/drama category if one exists.',
  'Reply only with JSON.',
].join('\n');

export interface ClassifyInput {
  title: string;
  channel: string;
  kind: 'video' | 'playlist';
  hasImage: boolean;
}

export function classifyUserPrompt(categories: string[], v: ClassifyInput): string {
  return [
    `Categories: ${categories.join(', ')}`,
    '',
    `${v.kind === 'playlist' ? 'Playlist' : 'Video'} title: ${JSON.stringify(v.title)}`,
    v.channel ? `Channel: ${JSON.stringify(v.channel)}` : '',
    v.hasImage ? "The attached image is the thumbnail." : '',
    '',
    v.hasImage
      ? 'Look at the thumbnail, read the title, then pick the single best category.'
      : 'Read the title, then pick the single best category.',
  ]
    .filter((l, i, a) => l !== '' || a[i - 1] !== '')
    .join('\n');
}

/** JSON schema for the answer. Field order makes the model observe before it decides. */
export function classifySchema(categories: string[], light: boolean) {
  const properties: Record<string, object> = light
    ? { title_meaning: { type: 'string' }, category: { type: 'string', enum: categories } }
    : {
        thumbnail: { type: 'string' },
        title_meaning: { type: 'string' },
        category: { type: 'string', enum: categories },
      };
  return { type: 'object', properties, required: Object.keys(properties) };
}

/**
 * The category from the model's JSON answer, matched case-insensitively to
 * the list. Anything unusable falls back to "Other" (or the last category).
 */
export function parseCategory(answer: string, categories: string[]): string {
  let raw = '';
  try {
    raw = String((JSON.parse(answer) as { category?: unknown }).category ?? '');
  } catch {
    /* not JSON */
  }
  const norm = raw.trim().toLowerCase();
  return (
    categories.find((c) => c.toLowerCase() === norm) ??
    categories.find((c) => c.toLowerCase() === 'other') ??
    categories[categories.length - 1]!
  );
}

// ---- Ask video ----

export const DEFAULT_QUESTION = 'Summarize this video: the main points and the conclusion.';

export const NOTES_SYSTEM =
  'You take notes on part of a YouTube video transcript. Keep facts, names, numbers and the [timestamps]. ' +
  'Write compact bullet notes, focusing on anything related to the question.';

/**
 * System prompt for the answer. `source` is "transcript" or "notes taken from
 * the transcript"; the video's text itself is appended after these rules.
 */
export function answerSystem(source: string, output: 'text' | 'audio'): string {
  const style =
    output === 'audio'
      ? 'Your answer will be read aloud. Write plain spoken sentences: no markdown, no bullet symbols, ' +
        'no timestamps in brackets. Keep it under 150 words.'
      : 'Be concise. Use short paragraphs or bullet points. Mention [m:ss] timestamps from the transcript ' +
        'when they help the viewer jump to the right moment.';
  return (
    `You answer questions about a YouTube video using only the ${source} below. ` +
    "If it doesn't contain the answer, say so plainly. Answer in the same language as the question. " +
    'Use the earlier conversation to understand follow-up questions. ' +
    style
  );
}

export interface VideoHeader {
  title: string;
  channel: string;
  duration: number;
}

export function videoHeader(v: VideoHeader): string {
  return `Video: ${v.title}\nChannel: ${v.channel}\nLength: ${timestamp(v.duration)}`;
}

/** Seconds as m:ss or h:mm:ss. */
export function timestamp(sec: number): string {
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
