import { changeOver, shortUsd } from '../../backend.ts';
import { DAY_MS } from '../../data/format.ts';
import { seriesChart, type HistoryChartView } from '../../data/series-chart.ts';

/**
 * An app's money held, day by day: the days shown, the change over them and the chart of them.
 */

/** "−51%": the change over the last `days` days; null when it cannot be told. */
export function changeText(series: Array<[number, number]>, days: number, now?: number): string | null {
  const change = changeOver(series, days, now);
  if (change === null) return null;
  return `${change >= 0 ? '+' : '−'}${Math.round(Math.abs(change) * 100)}%`;
}

/** The points of the last `days` days; all of them for `Infinity`. */
export function lastDays(series: Array<[number, number]>, days: number): Array<[number, number]> {
  const last = series[series.length - 1];
  if (last === undefined || !Number.isFinite(days)) return series;
  return series.filter(([atMs]) => atMs >= last[0] - days * DAY_MS);
}

/**
 * A day-by-day series cut to its last `days` days, keeping the day at or before the cut: a change
 * over `days` days or fewer, and the value on any later day, read the same as on the whole series.
 */
export function seriesSince(series: Array<[number, number]>, days: number): Array<[number, number]> {
  const last = series[series.length - 1];
  if (last === undefined) return series;
  const from = series.findLastIndex(([atMs]) => atMs <= last[0] - days * DAY_MS);
  return from <= 0 ? series : series.slice(from);
}

/** Days of the chain's TVL any apps page reads: its change over 90 days. */
export const CHAIN_DAYS = 90;

/** A value-axis label: "$0", or the short dollars without ".0". */
function tvlTick(value: number): string {
  return value === 0 ? '$0' : shortUsd(value).replace('.0', '');
}

/** The chart of TVL by day; null for fewer than two days (no chart is drawn). */
export function tvlChartView(series: Array<[number, number]>, label: string): HistoryChartView | null {
  if (series.length < 2) return null;
  const points = series.map(([atMs, value]) => ({ atMs, value }));
  // Every date carries its year: the first and last are printed as text under the small charts.
  return seriesChart(points, label, shortUsd, tvlTick, { tipYear: true });
}
