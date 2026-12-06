import { describe, expect, it } from 'vitest';
import { classifySchema, classifyUserPrompt, parseCategory } from '@/lib/prompts';
import { compareVersions } from '@/lib/ollama';
import { DEFAULT_CATEGORIES } from '@/lib/settings';

describe('parseCategory', () => {
  const cats = DEFAULT_CATEGORIES;
  it('matches the category case-insensitively', () => {
    expect(parseCategory('{"thumbnail":"x","category":"science & tech"}', cats)).toBe('Science & Tech');
  });
  it('falls back to Other for unknown or broken answers', () => {
    expect(parseCategory('{"category":"Cooking shows"}', cats)).toBe('Other');
    expect(parseCategory('not json', cats)).toBe('Other');
    expect(parseCategory('{"category":"Fun"}', ['A', 'B'])).toBe('B');
  });
});

describe('classification prompt', () => {
  it('asks for observations before the category, limited to the list', () => {
    const schema = classifySchema(['A', 'B'], false) as { properties: Record<string, { enum?: string[] }>; required: string[] };
    expect(Object.keys(schema.properties)).toEqual(['thumbnail', 'title_meaning', 'category']);
    expect(schema.properties.category!.enum).toEqual(['A', 'B']);
    expect(schema.required).toEqual(['thumbnail', 'title_meaning', 'category']);
  });
  it('drops the thumbnail field in light mode', () => {
    const schema = classifySchema(['A'], true) as { properties: object };
    expect(Object.keys(schema.properties)).toEqual(['title_meaning', 'category']);
  });
  it('names playlists and mentions the image only when there is one', () => {
    const p = classifyUserPrompt(['A', 'B'], { title: 'Neural networks', channel: '3B1B', kind: 'playlist', hasImage: false });
    expect(p).toContain('Playlist title: "Neural networks"');
    expect(p).toContain('Channel: "3B1B"');
    expect(p).not.toContain('thumbnail');
    expect(p).not.toMatch(/\n\n\n/);
  });
});

describe('compareVersions', () => {
  it('compares dotted versions numerically', () => {
    expect(compareVersions('0.40.21', '0.40.13')).toBe(1);
    expect(compareVersions('0.40.13', '0.40.13')).toBe(0);
    expect(compareVersions('0.9.0', '0.40.13')).toBe(-1);
    expect(compareVersions('1.0', '0.40.13')).toBe(1);
  });
});
