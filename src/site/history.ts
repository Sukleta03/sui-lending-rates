import { DAY_MS } from '../math/time.ts';
import { netAprOf } from './loops.ts';
import type { SiteHistory, SiteLeg, SiteRates } from './types.ts';

/** The history of a strategy: its arithmetic on each day's rates. Runs in the browser. */

export interface HistoryPoint {
  atMs: number;
  netApr: number;
}

/**
 * The strategy's net APR on each day of the history: that day's rates and bonus programs, at
 * `level` with today's terms (borrow limits, pair modes). The position's own size is not counted.
 * A day on which a leg it needs was not listed is left out.
 */
export function historyOf(id: string, rates: Pick<SiteRates, 'legs' | 'pairs'>, history: SiteHistory, level: number): HistoryPoint[] {
  const points: HistoryPoint[] = [];
  // Only the legs the strategy names ("loop:navi.USDC:navi.USDT"): the others change nothing in it.
  const named = new Set(id.split(':').slice(1));
  const own = rates.legs.filter((leg) => named.has(`${leg.protocol}.${leg.symbol}`));
  history.days.forEach((day, i) => {
    const legs: SiteLeg[] = [];
    for (const leg of own) {
      const row = history.legs[`${leg.protocol}|${leg.coinType}`]?.[i];
      if (row == null) continue;
      legs.push({ ...leg, supplyApr: row[0], supplyRewardApr: row[1], borrowApr: row[2], borrowRewardApr: row[3], tokenApr: row[4] });
    }
    const netApr = netAprOf(id, { legs, pairs: rates.pairs }, level);
    if (netApr !== null) points.push({ atMs: day.atMs, netApr });
  });
  return points;
}

/**
 * The mean daily APR over the last `days` days of `points`, and how many days it covers: fewer
 * than asked when the history, or the loop, is younger. `null` without points.
 */
export function averageOf(points: HistoryPoint[], days: number): { apr: number; days: number } | null {
  const last = points[points.length - 1];
  if (last === undefined) return null;
  // Half a day of slack: epochs do not end at exactly the same time each day.
  const from = last.atMs - (days - 0.5) * DAY_MS;
  const inside = points.filter((point) => point.atMs >= from);
  return { apr: inside.reduce((sum, point) => sum + point.netApr, 0) / inside.length, days: inside.length };
}

/**
 * Points by day split where days are missing: a step longer than one and a half times the usual
 * one (the median step, a day for daily series) starts a new run, so a chart does not bridge it.
 */
export function runsOf<T extends { atMs: number }>(points: T[]): T[][] {
  const steps = points.slice(1).map((point, i) => point.atMs - points[i]!.atMs).sort((a, b) => a - b);
  const usual = steps[Math.floor(steps.length / 2)] ?? 0;
  const runs: T[][] = [];
  points.forEach((point, i) => {
    if (i === 0 || point.atMs - points[i - 1]!.atMs > usual * 1.5) runs.push([point]);
    else runs[runs.length - 1]!.push(point);
  });
  return runs;
}

/**
 * A vault's share price by day as its growth since the first day it had one, so a price an
 * operator posts shows whether it grows evenly. Days without a price are left out.
 */
export function vaultGrowthOf(id: string, history: Pick<SiteHistory, 'days' | 'vaultRates'>): Array<{ atMs: number; growth: number }> {
  const rates = history.vaultRates?.[id] ?? [];
  const priced = history.days.flatMap((day, i) => {
    const rate = rates[i];
    return rate != null && rate > 0 ? [{ atMs: day.atMs, rate }] : [];
  });
  const first = priced[0]?.rate ?? 1;
  return priced.map((day) => ({ atMs: day.atMs, growth: day.rate / first - 1 }));
}
