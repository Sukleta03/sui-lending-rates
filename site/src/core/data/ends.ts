import { DAY_MS, dayText } from './format.ts';

/**
 * When a bonus program ends: the day in UTC with its year, like the rest of the site ("13 Dec
 * 2026"), and how far off it is by UTC days from `nowMs`. `nowMs` is null on the server and before
 * the page is live: the day alone then, so the built page neither goes stale nor differs from the
 * first render.
 */
export function endText(endsAtMs: number | null, nowMs: number | null): string {
  if (endsAtMs === null) return 'No set end';
  const date = dayText(endsAtMs, true);
  if (nowMs === null) return date;
  if (endsAtMs <= nowMs) return `Ended ${date}`;
  const days = Math.floor(endsAtMs / DAY_MS) - Math.floor(nowMs / DAY_MS);
  return days === 0 ? `Today, ${date}` : `${date}, in ${days} day${days === 1 ? '' : 's'}`;
}

/** The same inside a line, where only the last day is pointed out: "until 13 Dec 2026", "until today, 22 Dec 2026". */
export function untilText(endsAtMs: number, nowMs: number): string {
  const today = Math.floor(endsAtMs / DAY_MS) === Math.floor(nowMs / DAY_MS);
  return `until ${today ? 'today, ' : ''}${dayText(endsAtMs, true)}`;
}
