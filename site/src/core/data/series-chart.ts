import { MONTHS, runsOf } from '../backend.ts';
import { DAY_MS, dayText } from './format.ts';

/** A daily series as the history chart draws it: points, breaks, scale and labels. No geometry. */

/** One day on the history chart. */
export interface ChartPointView {
  /** The day's time, ms since 1970. */
  atMs: number;
  /** The day's figure: a position's net APR as a fraction per year, or an app's TVL in dollars. */
  value: number;
  /** The value as shown: "47.59%". */
  valueText: string;
  /** What the chart calls out for this day under the pointer: "8 Dec: 47.59%" (with the year over spans longer than 300 days, or when asked for). */
  tipText: string;
}

/** A grid line across the chart. */
export interface ChartTickY {
  /** The value it marks, in the series' units. */
  value: number;
  /** Its label: "40%", "4.5%" when the step is under one percent, "$500M". */
  text: string;
}

/** A label under the chart. */
export interface ChartTickX {
  /** The day it marks, ms since 1970. */
  atMs: number;
  /** Its label: a year, a month, or a day ("8 Dec"). */
  text: string;
}

/** The history chart as data: points, breaks, scale and labels. No geometry. */
export interface HistoryChartView {
  /** What the chart shows, for screen readers. */
  label: string;
  /** The full description: "Daily APR of this position from 1 Jul 2026 to 10 Dec 2026, between 3.10% and 52.00%". */
  summary: string;
  /** Every day shown, oldest first. */
  points: ChartPointView[];
  /** The points split where days are missing: draw each run as its own line; a run of one is a lone dot. */
  runs: ChartPointView[][];
  /** The first day shown. */
  first: ChartPointView;
  /** The last day shown. */
  last: ChartPointView;
  /** The day with the lowest value. */
  lowest: ChartPointView;
  /** The day with the highest value. */
  highest: ChartPointView;
  /** Days between the first and last point. */
  spanDays: number;
  /** The value scale: it takes in zero (the area is filled from zero), rounded out to whole steps. */
  domain: {
    /** The bottom of the scale, a fraction per year: the lower of the lowest value and zero, rounded down to a whole step. */
    low: number;
    /** The top of the scale, a fraction per year: the higher of the highest value and zero, times 1.02, rounded up to a whole step. */
    high: number;
  };
  /** The value between two grid lines, a fraction per year. */
  step: number;
  /** The value the area is filled from: zero, or the bottom of the scale when it is above zero. */
  floor: number;
  /** The grid lines, bottom first. */
  ticksY: ChartTickY[];
  /** The day labels: years over spans longer than 730 days, quarters over 240, months over 60, every other Monday below. */
  ticksX: ChartTickX[];
}

/** The smallest 1, 2 or 5 times a power of ten that splits `range` into five steps or fewer. */
function niceStep(range: number): number {
  if (!(range > 0)) return 1;
  const base = 10 ** Math.floor(Math.log10(range / 5));
  return [1, 2, 5, 10].map((multiple) => multiple * base).find((step) => range / step <= 5) ?? 10 * base;
}

/**
 * Any daily series (two or more days) as the history chart's view: the scale takes in zero and is
 * rounded out to whole steps, `value` writes a day's figure and `tick` a grid line's (given the
 * step between lines); `label` names the series ("Daily APR of this position"). `tipYear` puts the
 * year in every day's call-out, however short the series.
 */
export function seriesChart(
  points: Array<{ atMs: number; value: number }>,
  label: string,
  value: (v: number) => string,
  tick: (v: number, step: number) => string,
  { tipYear = false }: { tipYear?: boolean } = {},
): HistoryChartView {
  const firstMs = points[0]!.atMs;
  const lastMs = points[points.length - 1]!.atMs;
  const span = (lastMs - firstMs) / DAY_MS;
  const shown: ChartPointView[] = points.map((point) => ({
    atMs: point.atMs,
    value: point.value,
    valueText: value(point.value),
    tipText: `${dayText(point.atMs, tipYear || span > 300)}: ${value(point.value)}`,
  }));
  const own = points.map((point) => point.value);
  const values = [...own, 0];
  const high = Math.max(...values);
  const low = Math.min(...values);
  const step = niceStep(high - low);
  const topValue = Math.ceil((high * 1.02) / step) * step;
  const bottomValue = Math.floor(low / step) * step;
  const ticksY: ChartTickY[] = [];
  for (let v = bottomValue; v <= topValue + step / 2; v += step) ticksY.push({ value: v, text: tick(v, step) });
  const ticksX: ChartTickX[] = [];
  for (let atMs = firstMs; atMs <= lastMs; atMs += DAY_MS) {
    const date = new Date(atMs);
    const on =
      span > 730
        ? date.getUTCDate() === 1 && date.getUTCMonth() === 0
        : span > 240
          ? date.getUTCDate() === 1 && date.getUTCMonth() % 3 === 0
          : span > 60
            ? date.getUTCDate() === 1
            : date.getUTCDay() === 1 && Math.round((atMs - firstMs) / DAY_MS) % 14 < 7;
    if (on) ticksX.push({ atMs, text: tickText(atMs, span) });
  }
  const minOwn = Math.min(...own);
  const maxOwn = Math.max(...own);
  return {
    label,
    summary: `${label} from ${dayText(firstMs, true)} to ${dayText(lastMs, true)}, between ${value(minOwn)} and ${value(maxOwn)}`,
    points: shown,
    runs: runsOf(shown),
    first: shown[0]!,
    last: shown[shown.length - 1]!,
    lowest: shown[own.indexOf(minOwn)]!,
    highest: shown[own.indexOf(maxOwn)]!,
    spanDays: span,
    domain: { low: bottomValue, high: topValue },
    step,
    floor: Math.max(0, bottomValue),
    ticksY,
    ticksX,
  };
}

/**
 * The index of the point nearest to `atMs` (ms since 1970), the day the chart calls out under the
 * pointer; the earlier point wins a tie. Turning the pointer's place into `atMs` is the drawing's job.
 */
export function nearestPointIndex(points: ReadonlyArray<{ atMs: number }>, atMs: number): number {
  let nearest = 0;
  points.forEach((point, i) => {
    if (Math.abs(point.atMs - atMs) < Math.abs(points[nearest]!.atMs - atMs)) nearest = i;
  });
  return nearest;
}

function tickText(atMs: number, span: number): string {
  const date = new Date(atMs);
  if (span > 730) return String(date.getUTCFullYear());
  if (span > 240) return date.getUTCMonth() === 0 ? String(date.getUTCFullYear()) : MONTHS[date.getUTCMonth()]!;
  return span > 60 ? MONTHS[date.getUTCMonth()]! : dayText(atMs);
}
