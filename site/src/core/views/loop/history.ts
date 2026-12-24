import { SMALLEST_SHOWN_APR, type SiteHistory, type SiteRates } from '../../backend.ts';
import { appOf, homeOf, OFF_RECORD_APPS } from '../../data/apps.ts';
import { dayText, percent, DAY_MS } from '../../data/format.ts';
import { seriesChart, type HistoryChartView } from '../../data/series-chart.ts';
import { averageOf, historyOf, type HistoryPoint, type Strategy } from '../../data/strategy.ts';
import { LOOP_COPY } from './copy.ts';

/**
 * How a loop paid before: the averages, the chart of its daily APR and what the record leaves out.
 * Numbers, words and rules only, no markup.
 */

/** The ranges of days the history offers, shortest first. */
export const HISTORY_RANGES: readonly number[] = [30, 90, 180];

/** The range shown before the visitor picks one, in days. */
export const DEFAULT_HISTORY_RANGE = 180;

/** The leverage must rest this long (ms) before the history is worked out again for it. */
export const HISTORY_SETTLE_MS = 180;

/** One average above the chart, which picks the chart's range when pressed. */
export interface HistoryAverage {
  /** The range it stands for, in days (30, 90 or 180). */
  days: number;
  /** The days it really covers: fewer than `days` when the history is younger. */
  coveredDays: number;
  /** The label: "Average, 30 days", or the days covered when the history is shorter: "Average, 41 days". */
  label: string;
  /** The mean daily net APR, a fraction per year. */
  apr: number;
  /** The mean as shown: "47.59%". */
  aprText: string;
  /** True for the range the chart shows; the longest average shown stands for every range above it. */
  active: boolean;
}

/** Averages over 30, 90 and 180 days; a longer one that covers no more days than the one before is left out. */
export function historyAverages(points: HistoryPoint[], range: number): HistoryAverage[] {
  const shown: Array<{ days: number; average: { apr: number; days: number } }> = [];
  for (const days of HISTORY_RANGES) {
    const average = averageOf(points, days);
    if (average !== null && average.days !== shown[shown.length - 1]?.average.days) shown.push({ days, average });
  }
  return shown.map(({ days, average }, i) => ({
    days,
    coveredDays: average.days,
    label: `Average, ${average.days < days - 1 ? `${average.days} days` : `${days} days`}`,
    apr: average.apr,
    aprText: `${percent(average.apr)}%`,
    active: range === days || (i === shown.length - 1 && range > days),
  }));
}

/** The points of the last `days` days, counted the way the averages count them; all of them when fewer than two fall inside. */
export function lastDays(points: HistoryPoint[], days: number): HistoryPoint[] {
  const last = points[points.length - 1];
  if (last === undefined) return points;
  const from = last.atMs - (days - 0.5) * DAY_MS;
  const inside = points.filter((point) => point.atMs >= from);
  return inside.length >= 2 ? inside : points;
}

/** The chart of `points` (two or more), with its scale and labels. */
export function historyChart(points: HistoryPoint[]): HistoryChartView {
  return seriesChart(
    points.map((point) => ({ atMs: point.atMs, value: point.netApr })),
    LOOP_COPY.chartLabel,
    (v) => `${percent(v)}%`,
    (v, step) => `${(v * 100).toFixed(step < 0.001 ? 2 : step < 0.01 ? 1 : 0)}%`,
  );
}

/** The history section: a message while there is nothing to draw, or the averages and the chart. */
export type HistorySectionView =
  | {
      /** 'loading' while history.json loads, 'failed' when it could not be read, 'empty' with fewer than two days. */
      state: 'loading' | 'failed' | 'empty';
      /** The section's heading. */
      heading: string;
      /** The leverage the history is worked out at: "at ×8.47". */
      hint: string;
      /** The sentence shown instead of the chart. */
      message: string;
      /** The note the averages get once they are there (`historyCaveat`); `null` when nothing. */
      caveat: string | null;
    }
  | {
      /** The history is there. */
      state: 'ready';
      /** The section's heading. */
      heading: string;
      /** The leverage the history is worked out at: "at ×8.47". */
      hint: string;
      /** The averages above the chart, each a button that picks the chart's range. */
      averages: HistoryAverage[];
      /** The last day of the record, next to the averages: the figure at the end of the chart's line. */
      lastDay: {
        /** "Last day, 22 Dec". */
        label: string;
        /** That day's net APR as shown: "48.75%". */
        aprText: string;
      };
      /** The chart of the range picked. */
      chart: HistoryChartView;
      /** What the record leaves out that the page's rate counts (`historyCaveat`), by the averages; `null` when nothing. */
      caveat: string | null;
    };

/**
 * The note by the averages of a loop that holds a coin in an app whose bonus is paid off the chain
 * (`OFF_RECORD_APPS`, Fluid's Merkl reward): the daily record has only that app's interest, while
 * the page's rate counts its bonus. `null` when every bonus the loop gets is on the record.
 */
export function historyCaveat(loop: Strategy, rates: Pick<SiteRates, 'legs'>): string | null {
  const apps = new Set<string>();
  for (const held of loop.holdings) {
    const home = homeOf(held.protocol);
    if (!OFF_RECORD_APPS.includes(home)) continue;
    const leg = rates.legs.find((candidate) => candidate.protocol === held.protocol && candidate.coinType === held.coinType);
    const side = held.side === 'deposit' ? 'supply' : 'borrow';
    const paysToday = (leg?.rewards ?? []).some((reward) => reward.side === side && (reward.todayApr ?? 0) >= SMALLEST_SHOWN_APR);
    if (held.rewardApr >= SMALLEST_SHOWN_APR || paysToday) apps.add(appOf(home).name);
  }
  if (apps.size === 0) return null;
  const names = [...apps].join(' and ');
  return `Interest only for ${names}, whose bonus is paid off the chain and has no daily record. The rate at the top of the page counts it.`;
}

/** A loop's record that ends this many days or more before the site's own has stopped. */
const STOPPED_DAYS = 3;

/**
 * The note by a chart that ends early: a day on which a market of the loop was not listed has no
 * figure. `null` while the loop's record reaches the site's last days.
 */
export function historyStopped(points: readonly HistoryPoint[], history: Pick<SiteHistory, 'days'>): string | null {
  const last = points[points.length - 1];
  const end = history.days[history.days.length - 1];
  if (last === undefined || end === undefined || end.atMs - last.atMs < STOPPED_DAYS * DAY_MS) return null;
  return `The record stops on ${dayText(last.atMs, true)}: after that day a market this loop needs was not listed. The averages count back from there.`;
}

/** The notes there are, one after another; null for none. */
export function joinNotes(...notes: Array<string | null>): string | null {
  return notes.filter((note) => note !== null).join(' ') || null;
}

/** What the build works out of a loop's history for its page, until the browser's arrives. */
export interface BuiltHistory {
  /** The loop's 90-day average at its highest leverage; `null` when it has none. */
  average: PastAverage | null;
  /** [ms, net APR] per day at the leverage the page opens at (`openingLevel`). */
  points: Array<[number, number]>;
  /** That the record stopped (`historyStopped`); `null` while it goes on. */
  stopped: string | null;
}

/** The days the average beside a loop's rate of today covers. */
export const PAST_DAYS = 90;

/** With fewer days of history than this a loop gets no average beside its rate. */
const PAST_DAYS_LEAST = 14;

/** What a loop paid on average at its highest leverage, beside what it pays today. */
export interface PastAverage {
  /** The mean daily net APR, a fraction per year. */
  apr: number;
  /** The mean of a plain deposit of its start coin over the same days. */
  plainApr: number;
  /** The days it covers: `PAST_DAYS`, or fewer when the loop is younger. */
  days: number;
}

/**
 * The loop's average over the last `PAST_DAYS` days, with today's terms and before the visitor's own
 * money; `null` for a loop too young, for one whose record has stopped (`historyStopped`), and for
 * one whose bonus has no daily record (`historyCaveat`): its average would leave out what today counts.
 */
export function pastAverage(loop: Strategy, rates: SiteRates, history: SiteHistory): PastAverage | null {
  if (historyCaveat(loop, rates) !== null) return null;
  const points = historyOf(loop.id, rates, history, 1);
  if (historyStopped(points, history) !== null) return null;
  const average = averageOf(points, PAST_DAYS);
  if (average === null || average.days < PAST_DAYS_LEAST) return null;
  const inside = new Set(points.slice(-average.days).map((point) => point.atMs));
  const first = loop.holdings[0]!;
  const plain = historyOf(`deposit:${first.protocol}.${first.symbol}`, rates, history, 1).filter((point) => inside.has(point.atMs));
  const plainApr = plain.reduce((sum, point) => sum + point.netApr, 0) / plain.length;
  return { apr: average.apr, plainApr, days: average.days };
}

/** The averages of `loops` as a page carries them from the build, by loop id: APRs to a hundredth of a percent. */
export function pastAverages(loops: Strategy[], rates: SiteRates, history: SiteHistory | null): Record<string, PastAverage> {
  const out: Record<string, PastAverage> = {};
  if (history === null) return out;
  const round = (value: number) => Math.round(value * 1e4) / 1e4;
  for (const loop of loops) {
    const average = pastAverage(loop, rates, history);
    if (average !== null) out[loop.id] = { apr: round(average.apr), plainApr: round(average.plainApr), days: average.days };
  }
  return out;
}

/** An average in words, and whether a plain deposit paid more over the same days. */
export function pastText({ apr, plainApr, days }: PastAverage): { text: string; below: boolean } {
  const covered = days < PAST_DAYS - 1 ? days : PAST_DAYS;
  return { text: `${covered}-day avg ${percent(apr)}%`, below: apr < plainApr };
}

/**
 * The history section. `history` is `undefined` while loading and `null` when it failed; `past`
 * the loop's daily APR at the settled leverage; `caveat` the note by the averages (`historyCaveat`).
 */
export function historySection(
  loop: Strategy,
  history: SiteHistory | null | undefined,
  past: HistoryPoint[],
  range: number,
  caveat: string | null = null,
): HistorySectionView {
  const heading = LOOP_COPY.historyHeading;
  const hint = `at ×${loop.leverage.toFixed(2)}, bonuses in full, before your own money moves the rates`;
  if (history === undefined) return { state: 'loading', heading, hint, message: LOOP_COPY.historyLoading, caveat };
  if (history === null) return { state: 'failed', heading, hint, message: LOOP_COPY.historyFailed, caveat };
  if (past.length < 2) return { state: 'empty', heading, hint, message: LOOP_COPY.historyEmpty, caveat };
  return readySection(heading, hint, past, range, joinNotes(historyStopped(past, history), caveat));
}

/** The history section of `points` (two or more). */
export function readySection(heading: string, hint: string, points: HistoryPoint[], range: number, caveat: string | null): HistorySectionView {
  const last = points[points.length - 1]!;
  return {
    state: 'ready',
    heading,
    hint,
    averages: historyAverages(points, range),
    lastDay: { label: `${LOOP_COPY.lastDay}, ${dayText(last.atMs)}`, aprText: `${percent(last.netApr)}%` },
    chart: historyChart(lastDays(points, range)),
    caveat,
  };
}
