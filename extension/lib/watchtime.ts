import { storage } from 'wxt/utils/storage';

/** Seconds watched, per local day ("2026-12-06"), per category. */
export type WatchLog = Record<string, Record<string, number>>;

export const KEEP_DAYS = 90;
export const watchLog = storage.defineItem<WatchLog>('local:watchLog', { fallback: {} });

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(d: Date = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** The `n` day keys ending today, newest first. */
export function lastDays(n: number, today: Date = new Date()): string[] {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    return dayKey(d);
  });
}

export interface CategoryTime {
  category: string;
  seconds: number;
}

/** Totals per category over the given days, largest first. */
export function summarize(log: WatchLog, days: string[]): { total: number; rows: CategoryTime[] } {
  const sums = new Map<string, number>();
  for (const day of days) {
    for (const [cat, sec] of Object.entries(log[day] ?? {})) sums.set(cat, (sums.get(cat) ?? 0) + sec);
  }
  const rows = [...sums]
    .map(([category, seconds]) => ({ category, seconds }))
    .filter((r) => r.seconds >= 1)
    .sort((a, b) => b.seconds - a.seconds || a.category.localeCompare(b.category));
  return { total: rows.reduce((n, r) => n + r.seconds, 0), rows };
}

/** "45s", "12m", "1h 05m". */
export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** Adds watched seconds and drops days older than KEEP_DAYS. Pure, for testing. */
export function addTo(log: WatchLog, day: string, category: string, seconds: number, today = new Date()): WatchLog {
  const next: WatchLog = { ...log, [day]: { ...log[day], [category]: (log[day]?.[category] ?? 0) + seconds } };
  const keep = new Set(lastDays(KEEP_DAYS, today));
  for (const d of Object.keys(next)) if (!keep.has(d)) delete next[d];
  return next;
}

// All tabs report to the background worker, which applies updates one at a time.
let chain: Promise<unknown> = Promise.resolve();
export function recordWatchTime(day: string, category: string, seconds: number): Promise<void> {
  const run = chain.then(async () => {
    if (!(seconds > 0 && seconds < 3600)) return; // ignore nonsense
    await watchLog.setValue(addTo(await watchLog.getValue(), day, category, seconds));
  });
  chain = run.catch(() => {});
  return run;
}
