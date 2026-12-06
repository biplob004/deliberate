/**
 * Fitting long transcripts into the model's context. Every request uses
 * Ollama's default context (4096 tokens) so the model never reloads; longer
 * transcripts are condensed into notes piece by piece.
 */
export const CONTEXT_TOKENS = 4096;
/** Room left for the instructions and the answer. */
export const INPUT_BUDGET = CONTEXT_TOKENS - 1300;

/** Rough token count. Non-Latin scripts use many more tokens per character. */
export function estimateTokens(text: string): number {
  let ascii = 0;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) < 128) ascii++;
  return Math.floor(ascii / 3.5 + (text.length - ascii) / 1.2) + 1;
}

/** Splits text into pieces of at most `budget` tokens, on line breaks where possible. */
export function splitByTokens(text: string, budget: number): string[] {
  const units: string[] = [];
  for (const line of text.split('\n')) {
    const t = estimateTokens(line);
    if (t <= budget) {
      units.push(line);
      continue;
    }
    const words = line.split(' ');
    const step = Math.max(20, Math.floor((words.length * budget) / t));
    for (let i = 0; i < words.length; i += step) units.push(words.slice(i, i + step).join(' '));
  }
  const pieces: string[] = [];
  let cur: string[] = [];
  let curTokens = 0;
  for (const u of units) {
    const t = estimateTokens(u);
    if (cur.length && curTokens + t > budget) {
      pieces.push(cur.join('\n'));
      cur = [];
      curTokens = 0;
    }
    cur.push(u);
    curTokens += t;
  }
  if (cur.length) pieces.push(cur.join('\n'));
  return pieces;
}

/** One earlier question and answer in an Ask conversation. */
export interface Turn {
  q: string;
  a: string;
}

/** Tokens of earlier conversation sent with a question. */
export const HISTORY_BUDGET = 700;
/** Long earlier answers are shortened to this many characters. */
export const HISTORY_ANSWER_CHARS = 1200;

/** The newest turns that fit the history budget, oldest first, plus their token count. */
export function trimHistory(turns: Turn[], budget = HISTORY_BUDGET): { turns: Turn[]; tokens: number } {
  const kept: Turn[] = [];
  let used = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const q = turns[i]!.q.slice(0, 500);
    let a = turns[i]!.a;
    if (a.length > HISTORY_ANSWER_CHARS) a = `${a.slice(0, HISTORY_ANSWER_CHARS)} …`;
    const t = estimateTokens(q + a);
    if (used + t > budget) break;
    kept.unshift({ q, a });
    used += t;
  }
  return { turns: kept, tokens: used };
}
