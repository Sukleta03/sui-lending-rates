import { DAY_MS } from '../math/time.ts';
import type { SiteProfile } from '../profiles/types.ts';

/** Reading day-by-day series of dollars, as a profile carries them: [day start in ms, dollars]. */

/**
 * How far a day-by-day series moved over the last `days` days, to `now` (its last day's value
 * when not given): 0.1 is up 10%. `null` without a value that many days back.
 */
export function changeOver(series: Array<[number, number]>, days: number, now?: number): number | null {
  const last = series[series.length - 1];
  if (last === undefined) return null;
  const fromMs = last[0] - days * DAY_MS;
  // A series that starts later (an app younger than the window) has no value that far back.
  if (Number.isFinite(days) && series[0]![0] > fromMs + DAY_MS) return null;
  const from = seriesAt(series, fromMs);
  return from === null || from <= 0 ? null : (now ?? last[1]) / from - 1;
}

/** TVL on the last day at or before `atMs`; the first day's when it is earlier than all. */
export function tvlAt(profile: SiteProfile, atMs: number): number {
  return seriesAt(profile.tvl, atMs) ?? profile.tvlUsd;
}

/** A day-by-day series' value on the last day at or before `atMs`; the first when earlier than all; null when empty. */
function seriesAt(series: Array<[number, number]>, atMs: number): number | null {
  let found = series[0]?.[1] ?? null;
  for (const [day, usd] of series) {
    if (day > atMs) break;
    found = usd;
  }
  return found;
}
