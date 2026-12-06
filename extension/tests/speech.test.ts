import { describe, expect, it } from 'vitest';
import { joinWav, parseWav, wavSeconds } from '@/lib/wav';
import { speakableText, splitForSpeech } from '@/lib/speech';
import { trimHistory } from '@/lib/budget';

/** A WAV like Ollama streams it: sizes set to 0xFFFFFFFF. */
function streamedWav(samples: number[], rate = 24000): ArrayBuffer {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const w = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 0xffffffff, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, 0xffffffff, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, s, true));
  return buf;
}

describe('WAV', () => {
  it('reads a streamed WAV with unknown sizes', () => {
    const p = parseWav(streamedWav([1, 2, 3]));
    expect(p).toMatchObject({ sampleRate: 24000, channels: 1, bitsPerSample: 16 });
    expect(p.data.length).toBe(6);
  });

  it('joins pieces into one WAV with correct sizes', () => {
    const joined = joinWav([parseWav(streamedWav([1, 2])), parseWav(streamedWav([3, 4, 5]))]);
    const v = new DataView(joined.buffer);
    expect(v.getUint32(4, true)).toBe(36 + 10);
    expect(v.getUint32(40, true)).toBe(10);
    const back = parseWav(joined.buffer);
    expect([...new Int16Array(back.data.slice().buffer)]).toEqual([1, 2, 3, 4, 5]);
    expect(wavSeconds(back)).toBeCloseTo(5 / 24000);
  });

  it('refuses pieces with different formats', () => {
    expect(() => joinWav([parseWav(streamedWav([1])), parseWav(streamedWav([1], 16000))])).toThrow(/different formats/);
  });
});

describe('speech text', () => {
  it('drops markdown, bullets and timestamps', () => {
    expect(speakableText('**Main points**\n- Neurons hold numbers [1:05]\n2. Layers connect [1:02:03].')).toBe(
      'Main points Neurons hold numbers Layers connect .',
    );
  });

  it('splits long text at sentence ends under the limit', () => {
    const text = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} is here.`).join(' ');
    const pieces = splitForSpeech(text, 200);
    expect(pieces.length).toBeGreaterThan(3);
    expect(pieces.every((p) => p.length <= 200 && p.endsWith('.'))).toBe(true);
    expect(pieces.join(' ')).toBe(text);
  });
});

describe('conversation history', () => {
  it('keeps the newest turns that fit, oldest first, shortening long answers', () => {
    const turns = Array.from({ length: 10 }, (_, i) => ({ q: `question ${i}`, a: 'answer '.repeat(i === 9 ? 400 : 20) }));
    const { turns: kept, tokens } = trimHistory(turns, 700);
    expect(kept.at(-1)!.q).toBe('question 9');
    expect(kept.at(-1)!.a.length).toBeLessThanOrEqual(1202);
    expect(kept.length).toBeLessThan(10);
    expect(tokens).toBeLessThanOrEqual(700);
    expect(kept.map((t) => t.q)).toEqual([...kept.map((t) => t.q)].sort());
  });
});
