import { averageOf, type SiteHistory } from '../backend.ts';
import { DAY_MS, percent } from './format.ts';

/** What the pages work out from the daily record of rates: the edition's number, trailing averages and a deposit's averages. */

/** The epoch of the last day of the history: the edition's number. */
export function lastEpoch(history: Pick<SiteHistory, 'days'> | null | undefined): number | null {
  const days = history?.days;
  return days && days.length > 0 ? days[days.length - 1]!.epoch : null;
}

/** The ranges a deposit's history is averaged over, shortest first. */
export const DEPOSIT_AVERAGE_DAYS = [30, 90] as const;

/** A deposit's mean daily rate over a range of days. */
export interface DepositAverage {
  /** The mean, a fraction per year. */
  apr: number;
  /** The days it covers, in words: the range's, or fewer when the record is younger. */
  days: number;
  /** The days of record it is the mean of. */
  read: number;
}

/**
 * The mean of a market's daily deposit rates (`points`: [atMs, apr] by day) over its last `days`
 * days, counted the way a loop page's averages are. Null without days.
 */
export function depositAverage(points: ReadonlyArray<readonly [number, number]>, days: number): DepositAverage | null {
  const average = averageOf(points.map(([atMs, netApr]) => ({ atMs, netApr })), days);
  return average === null ? null : { apr: average.apr, days: average.days < days - 1 ? average.days : days, read: average.days };
}

/**
 * A market's averages in one phrase: "NAVI 12.40% over 30 days and 11.02% over 90" (the daily cost
 * of a loan, on the borrow pages). A range covering no more days than the one before is left out,
 * and a short record names its days. Null without days.
 */
export function averagesText(name: string, points: ReadonlyArray<readonly [number, number]>): string | null {
  const averages = DEPOSIT_AVERAGE_DAYS.flatMap((days) => depositAverage(points, days) ?? []);
  const parts = averages
    .filter((average, i) => average.read !== averages[i - 1]?.read)
    .map((average, i) => `${percent(average.apr)}% over ${average.days}${i === 0 ? ' days' : ''}`);
  return parts.length === 0 ? null : `${name} ${parts.join(' and ')}`;
}

/** The days the rate history's lines average over: each point is the mean of the week ending that day. */
export const RATE_LINE_AVERAGE_DAYS = 7;

/**
 * `points` ([atMs, apr] by day, oldest first) as a trailing average: each day's value is the mean
 * of the points in the `days` days ending that day (half a day of slack, as `averageOf` counts:
 * epochs do not end at the same time each day). A day missing from the record is left missing; the
 * first days average the fewer points there are.
 */
export function trailingAverages(points: ReadonlyArray<readonly [number, number]>, days: number = RATE_LINE_AVERAGE_DAYS): Array<[number, number]> {
  const span = (days - 0.5) * DAY_MS;
  let from = 0;
  let sum = 0;
  return points.map(([atMs, apr], i) => {
    sum += apr;
    while (points[from]![0] < atMs - span) sum -= points[from++]![1];
    return [atMs, sum / (i - from + 1)];
  });
}
