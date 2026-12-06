import { describe, expect, it } from 'vitest';
import { addTo, dayKey, formatDuration, lastDays, summarize, type WatchLog } from '@/lib/watchtime';

const today = new Date(2026, 11, 6, 15, 0); // 6 Dec 2026, local time

describe('watch time', () => {
  it('uses local calendar days, newest first', () => {
    expect(dayKey(today)).toBe('2026-12-06');
    expect(lastDays(3, today)).toEqual(['2026-12-06', '2026-12-05', '2026-12-04']);
    expect(lastDays(7, new Date(2026, 0, 2)).at(-1)).toBe('2025-12-27'); // across a year
  });

  it('adds seconds per day and category and forgets days older than 90', () => {
    let log: WatchLog = { '2026-08-01': { Music: 50 } };
    log = addTo(log, '2026-12-06', 'Education', 30, today);
    log = addTo(log, '2026-12-06', 'Education', 15, today);
    expect(log['2026-12-06']).toEqual({ Education: 45 });
    expect(log['2026-08-01']).toBeUndefined();
  });

  it('summarizes a range, largest first', () => {
    const log: WatchLog = {
      '2026-12-06': { Education: 600, Music: 120 },
      '2026-12-05': { Music: 900, Gaming: 0.4 },
      '2026-11-01': { Gaming: 5000 },
    };
    expect(summarize(log, lastDays(1, today))).toEqual({
      total: 720,
      rows: [{ category: 'Education', seconds: 600 }, { category: 'Music', seconds: 120 }],
    });
    expect(summarize(log, lastDays(7, today)).rows.map((r) => r.category)).toEqual(['Music', 'Education']);
  });

  it('formats durations compactly', () => {
    expect(formatDuration(42)).toBe('42s');
    expect(formatDuration(12 * 60 + 5)).toBe('12m');
    expect(formatDuration(3900)).toBe('1h 05m');
  });
});
