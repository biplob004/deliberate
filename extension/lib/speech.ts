/** Turning a written answer into something a voice can read. */

/** Removes markdown, bullets and [m:ss] timestamps, which sound wrong when spoken. */
export function speakableText(answer: string): string {
  return answer
    .replace(/\[(?:\d{1,2}:)?\d{1,2}:\d{2}\]/g, '')
    .replace(/[*_#`>|]+/g, '')
    .replace(/^\s*(?:[-•]|\d+[.)])\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Splits text at sentence ends into pieces of at most `max` characters. */
export function splitForSpeech(text: string, max = 1200): string[] {
  const pieces: string[] = [];
  let cur = '';
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    if (cur && cur.length + sentence.length + 1 > max) {
      pieces.push(cur);
      cur = '';
    }
    if (sentence.length > max) {
      // A run-on "sentence": cut at spaces.
      for (const word of sentence.split(' ')) {
        if (cur && cur.length + word.length + 1 > max) {
          pieces.push(cur);
          cur = '';
        }
        cur = cur ? `${cur} ${word}` : word;
      }
      continue;
    }
    cur = cur ? `${cur} ${sentence}` : sentence;
  }
  if (cur) pieces.push(cur);
  return pieces;
}
