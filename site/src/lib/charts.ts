import type { SiteHistory, SiteRates } from '../core/backend.ts';
import { DAY_MS } from '../core/data/format.ts';
import { depositAverage, RATE_LINE_AVERAGE_DAYS, type DepositAverage } from '../core/data/history.ts';
import { historyOf, type HistoryPoint } from '../core/data/strategy.ts';
import type { VaultHistory } from '../core/views/vaults.ts';
import type { SeriesPoint } from './edition.ts';

/**
 * The daily series the side sections derive with core's own functions. Nothing here invents a
 * number.
 */

/** The strategy id core gives a plain deposit of `symbol` in `protocol` (an app or a side market). */
export function depositId(protocol: string, symbol: string): string {
  return `deposit:${protocol}.${symbol}`;
}

/** The days a rate history chart shows. */
export const RATE_HISTORY_DAYS = 90;
/** The days of the daily record a chart reads: the 90 it shows and the 6 before, so its first day's average has its whole week. */
export const RATE_HISTORY_READ_DAYS = RATE_HISTORY_DAYS + RATE_LINE_AVERAGE_DAYS - 1;

/** The points of the last `days` days of `points`. */
export function lastDaysOf(points: SeriesPoint[], days: number): SeriesPoint[] {
  const last = points[points.length - 1];
  if (!last) return points;
  const from = last[0] - (days - 0.5) * DAY_MS;
  return points.filter(([atMs]) => atMs >= from);
}

/**
 * What a plain deposit of `symbol` in `protocol` paid on each day of the history (interest and the
 * bonus rewards of that day), worked out by core's `historyOf` on the deposit strategy; the last
 * `days` days. Rounded to 1e-6 so a server-rendered series and the browser's agree.
 */
export function depositSeries(rates: SiteRates, history: SiteHistory, protocol: string, symbol: string, days: number): SeriesPoint[] {
  const points: HistoryPoint[] = historyOf(depositId(protocol, symbol), rates, history, 1);
  return lastDaysOf(points.map((point): SeriesPoint => [point.atMs, Math.round(point.netApr * 1e6) / 1e6]), days);
}

/** A coin's rate history as a page carries it from the build: its apps' daily series. */
export interface BuiltRateHistory {
  symbol: string;
  lines: Record<string, SeriesPoint[]>;
}

/** The series of each app of `protocols` for `symbol`, as far back as a chart reads. */
export function rateLinesOf(rates: SiteRates, history: SiteHistory, symbol: string, protocols: readonly string[]): BuiltRateHistory['lines'] {
  return Object.fromEntries(protocols.map((protocol) => [protocol, depositSeries(rates, history, protocol, symbol, RATE_HISTORY_READ_DAYS)]));
}

/** The days the finder's average covers, and the least it takes to print one. */
const MONTH_DAYS = 30;
const MONTH_DAYS_LEAST = 14;

type MonthAverage = Pick<DepositAverage, 'apr' | 'days'>;

/** What a deposit of `symbol` in `protocol` paid on average over the last 30 days; null for one with fewer than 14 days of record. */
export function monthAverageOf(rates: SiteRates, history: SiteHistory, protocol: string, symbol: string): MonthAverage | null {
  const average = depositAverage(depositSeries(rates, history, protocol, symbol, MONTH_DAYS), MONTH_DAYS);
  return average === null || average.days < MONTH_DAYS_LEAST ? null : { apr: Math.round(average.apr * 1e4) / 1e4, days: average.days };
}

/** The finder's first coin as the page carries it from the build: its offers' averages, by app. */
export interface BuiltMonthAverages {
  symbol: string;
  apps: Record<string, MonthAverage | null>;
}

/**
 * The part of the history the vault charts read, slimmed for a page's props: the days' dates and
 * each vault's share price by day to nine significant digits (far finer than the hundredths of a
 * percent the charts print). The vaults page prints its charts from it before history.json loads.
 */
export function vaultHistoryOf(history: SiteHistory): VaultHistory {
  const vaultRates: Record<string, Array<number | null>> = {};
  for (const [id, rates] of Object.entries(history.vaultRates ?? {})) {
    vaultRates[id] = rates.map((rate) => (rate === null ? null : Number(rate.toPrecision(9))));
  }
  return { days: history.days.map((day) => ({ atMs: day.atMs })), vaultRates };
}
