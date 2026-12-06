import { describe, expect, it } from 'vitest';
import { estimateTokens, splitByTokens } from '@/lib/budget';
import { timestamp } from '@/lib/prompts';

describe('token budget', () => {
  it('counts non-Latin text as more tokens per character', () => {
    expect(estimateTokens('a'.repeat(350))).toBe(101);
    expect(estimateTokens('न'.repeat(120))).toBe(101);
  });

  it('splits on line breaks into pieces under the budget, keeping all text', () => {
    const lines = Array.from({ length: 50 }, (_, i) => `[${i}:00] ${'word '.repeat(60)}`);
    const text = lines.join('\n');
    const pieces = splitByTokens(text, 400);
    expect(pieces.length).toBeGreaterThan(1);
    for (const p of pieces) expect(estimateTokens(p)).toBeLessThanOrEqual(400 + 1);
    expect(pieces.join('\n')).toBe(text);
  });

  it('breaks a single huge line into word runs', () => {
    const pieces = splitByTokens('word '.repeat(5000).trim(), 300);
    expect(pieces.length).toBeGreaterThan(5);
    expect(pieces.every((p) => estimateTokens(p) <= 301)).toBe(true);
  });
});

describe('timestamp', () => {
  it('formats m:ss and h:mm:ss', () => {
    expect(timestamp(65)).toBe('1:05');
    expect(timestamp(3725)).toBe('1:02:05');
  });
});
