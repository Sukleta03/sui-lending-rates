import { describeError } from '../chain/errors.ts';
import type { ChainHistory, EpochEnd } from '../chain/history.ts';
import { DAY_MS } from '../math/time.ts';
import type { ReserveSnapshot, RewardHistorySource, RewardStream } from '../model.ts';

/**
 * How much of a reward program's APR the comparisons count.
 *
 * A bonus program can be a one-day promotion or a standing program renewed every two weeks;
 * today's APR alone cannot tell them apart, and a short promotion would show as a yearly return
 * nobody gets. So every program is counted for the part of a 30-day window it is backed by:
 *
 * - looking back: the share of the last 30 days its line paid at least today's rate, from the
 *   chain's own history (the line's emission at the end of each of the last 30 epochs, each
 *   capped at today's emission);
 * - looking ahead: the share of the next 30 days it is funded for, where the program has an
 *   end (Suilend's programs and Scallop's points run out at a known time).
 * - for a program paid off chain (Merkl), whose past the chain does not hold: the share of the
 *   last 30 days it says it has paid at its rate (`paidSinceMs`), in place of the history.
 *
 * The larger share counts. A program paid for months and renewed counts in full; a new one-day
 * promotion counts for about 1/30 of its APR; a new program funded for a year counts in full.
 * Nothing is listed by hand: lines come from the readers, history from the chain.
 */
const REWARD_WINDOW_DAYS = 30;
const WINDOW_MS = REWARD_WINDOW_DAYS * DAY_MS;
/** Past states asked for in one request, unless the source says fewer. */
const DEFAULT_KEYS_PER_REQUEST = 30;

/** Past emissions by source and checkpoint. Past states never change, so they are kept. */
const pastEmissions = new Map<string, Map<string, number> | 'unreadable'>();
/** The last counted share of each line, used when the history cannot be read. */
const lastShares = new Map<string, number>();

/**
 * Sets `countedApr` and `countedShare` on every reward stream of the reserves, from the history of
 * the lines the sources describe. Returns problems. A line whose history cannot be read keeps its
 * last good share, or without one `fallbackShare`, and says so.
 */
export async function countRewards(
  reserves: ReserveSnapshot[],
  sources: RewardHistorySource[],
  history: ChainHistory,
  currentEpoch: number,
  nowMs: number,
): Promise<string[]> {
  const problems: string[] = [];
  const streams = reserves.flatMap((reserve) => [...reserve.supplyRewards, ...reserve.borrowRewards]);
  if (streams.length === 0) return problems;

  let past: LineHistory | null = null;
  try {
    const ends = await history.epochEnds(
      Array.from({ length: REWARD_WINDOW_DAYS }, (_, i) => currentEpoch - REWARD_WINDOW_DAYS + i),
    );
    past = await lineHistory(sources, ends, history, problems);
  } catch (error) {
    problems.push(`reward history unread, last counted shares kept: ${describeError(error)}`);
  }

  const byLine = new Map<string, RewardStream[]>();
  for (const stream of streams) byLine.set(stream.line, [...(byLine.get(stream.line) ?? []), stream]);

  for (const [line, programs] of byLine) {
    const protocol = line.slice(0, line.indexOf('|'));
    const now = programs.reduce((sum, stream) => sum + emissionOf(stream), 0);
    const back = past === null || past.failed.has(protocol) ? null : backShare(past.lines.get(line), now);
    let shares: number[];
    if (back === null) {
      const last = lastShares.get(line);
      shares = programs.map((stream) => last ?? fallbackShare(stream, nowMs));
    } else {
      shares = lineShares(programs, back, nowMs);
      // Kept for the line as a whole: the share of its emission counted.
      lastShares.set(line, now > 0 ? programs.reduce((sum, stream, i) => sum + emissionOf(stream) * shares[i]!, 0) / now : back);
    }
    programs.forEach((stream, i) => {
      const share = Math.max(shares[i]!, paidShare(stream, nowMs));
      stream.countedShare = share;
      stream.countedApr = stream.apr === null ? null : stream.apr * share;
    });
  }
  return problems;
}

/** A program's emission a year for counting: an unknown one counts as none. */
function emissionOf(stream: Pick<RewardStream, 'emissionRawPerYear'>): number {
  return stream.emissionRawPerYear ?? 0;
}

/**
 * Each program's share of one line, given the share of the line's emission its history backs.
 * Programs on the same line at once (a standing one and a short promotion) do not take one
 * common share: the emission the history backs goes first to the program funded longest (no end,
 * then the latest end), as the one most likely to be what was paid all along, and what is left
 * to the next. Each also counts for its own funded share ahead, where that is larger. A line of
 * one program gets `max(back, ahead)` as before.
 */
export function lineShares(programs: Array<Pick<RewardStream, 'emissionRawPerYear' | 'endsAtMs'>>, back: number, nowMs: number): number[] {
  const now = programs.reduce((sum, stream) => sum + emissionOf(stream), 0);
  let covered = back * now;
  const shares = programs.map(() => 0);
  const longestFirst = programs
    .map((stream, i) => ({ stream, i }))
    .sort((a, b) => (b.stream.endsAtMs ?? Infinity) - (a.stream.endsAtMs ?? Infinity));
  for (const { stream, i } of longestFirst) {
    const emission = emissionOf(stream);
    const own = emission > 0 ? Math.min(1, covered / emission) : back;
    covered = Math.max(0, covered - own * emission);
    shares[i] = Math.max(own, aheadShare(stream, nowMs));
  }
  return shares;
}

/**
 * Counts rewards without their history (the chain position, and so the window, is unknown):
 * each line keeps its last good share, or without one `fallbackShare`.
 */
export function countRewardsUnread(reserves: ReserveSnapshot[], nowMs: number): void {
  for (const reserve of reserves) {
    for (const stream of [...reserve.supplyRewards, ...reserve.borrowRewards]) {
      const share = lastShares.get(stream.line) ?? fallbackShare(stream, nowMs);
      stream.countedShare = share;
      stream.countedApr = stream.apr === null ? null : stream.apr * share;
    }
  }
}

/**
 * The share of a program whose history is not known: a program with an end counts for the part
 * of the window it is funded for (a promotion ending tomorrow stays small), one without an end
 * (NAVI's standing programs) in full.
 */
export function fallbackShare(stream: Pick<RewardStream, 'endsAtMs' | 'paidSinceMs'>, nowMs: number): number {
  return stream.endsAtMs === null ? 1 : Math.max(aheadShare(stream, nowMs), paidShare(stream, nowMs));
}

/** The share of the last window an off-chain program says it paid at its rate; 0 when it says nothing. */
function paidShare(stream: Pick<RewardStream, 'paidSinceMs'>, nowMs: number): number {
  if (stream.paidSinceMs === undefined) return 0;
  return Math.min(1, Math.max(0, (nowMs - stream.paidSinceMs) / WINDOW_MS));
}

/**
 * The share of the window the line paid at least today's rate: each day's emission over
 * today's, capped at 1, averaged over the days that could be read. A day nobody paid counts 0.
 * `null` when no day of the window could be read: the history says nothing.
 */
export function backShare(days: Array<number | null> | undefined, now: number): number | null {
  if (days === undefined || now <= 0) return 0;
  const read = days.filter((day): day is number => day !== null);
  if (read.length === 0) return null;
  return read.reduce((sum, day) => sum + Math.min(1, day / now), 0) / read.length;
}

/** The share of the next window the program is funded for; 0 when it states no end. */
export function aheadShare(stream: Pick<RewardStream, 'endsAtMs'>, nowMs: number): number {
  if (stream.endsAtMs === null) return 0;
  return Math.min(1, Math.max(0, (stream.endsAtMs - nowMs) / WINDOW_MS));
}

interface LineHistory {
  lines: Map<string, Array<number | null>>;
  /** Protocols whose history could not be read at all. */
  failed: Set<string>;
}

/**
 * Each line's emission at every epoch end: a number, 0 when the line paid nothing then, or
 * `null` when that day's states could not be read. A source that fails leaves only its own
 * protocol's lines unread.
 */
async function lineHistory(sources: RewardHistorySource[], ends: EpochEnd[], history: ChainHistory, problems: string[]): Promise<LineHistory> {
  const days = await Promise.allSettled(sources.map((source) => sourceDays(source, ends, history)));
  const lines = new Map<string, Array<number | null>>();
  const failed = new Set<string>();
  sources.forEach((source, s) => {
    const settled = days[s]!;
    if (settled.status === 'rejected') {
      failed.add(source.protocol);
      problems.push(`${source.protocol} reward history unread, last counted shares kept: ${describeError(settled.reason)}`);
      return;
    }
    const sourceDays = settled.value;
    const unreadable = sourceDays.filter((day) => day === 'unreadable').length;
    if (unreadable > 0) {
      problems.push(`${source.protocol} reward history: ${unreadable} of ${ends.length} days unreadable, left out`);
    }
    const sourceLines = new Set(sourceDays.flatMap((day) => (day === 'unreadable' ? [] : [...day.keys()])));
    for (const line of sourceLines) {
      lines.set(
        line,
        sourceDays.map((day) => (day === 'unreadable' ? null : (day.get(line) ?? 0))),
      );
    }
  });
  return { lines, failed };
}

/** One source's emissions at every epoch end, read once and then kept. */
async function sourceDays(
  source: RewardHistorySource,
  ends: EpochEnd[],
  history: ChainHistory,
): Promise<Array<Map<string, number> | 'unreadable'>> {
  const key = (end: EpochEnd) => `${source.protocol}|${[...source.objectIds].sort().join(',')}@${end.checkpoint}`;
  const missing = ends.filter((end) => !pastEmissions.has(key(end)));
  const perRequest = source.keysPerRequest ?? DEFAULT_KEYS_PER_REQUEST;
  const keys = missing.flatMap((end) => source.objectIds.map((objectId) => ({ objectId, checkpoint: end.checkpoint })));
  const states: Array<unknown | Error> = [];
  for (let start = 0; start < keys.length; start += perRequest) {
    states.push(...(await history.objectsAt(keys.slice(start, start + perRequest))));
  }
  missing.forEach((end, e) => {
    const objects = new Map<string, unknown>();
    source.objectIds.forEach((objectId, o) => {
      const state = states[e * source.objectIds.length + o];
      // An object the service has no state for did not exist then.
      if (!(state instanceof Error)) objects.set(objectId, state);
    });
    try {
      pastEmissions.set(key(end), source.emissionsAt(objects, end.atMs));
    } catch {
      pastEmissions.set(key(end), 'unreadable');
    }
  });
  pruneKept(ends[0]?.checkpoint ?? 0);
  return ends.map((end) => pastEmissions.get(key(end))!);
}

/** Drops kept days that have left the window. */
function pruneKept(oldestCheckpoint: number): void {
  for (const key of pastEmissions.keys()) {
    const checkpoint = Number(key.slice(key.lastIndexOf('@') + 1));
    if (checkpoint < oldestCheckpoint) pastEmissions.delete(key);
  }
}

/** Sum of the counted APRs, falling back to today's APR where history was not applied. */
export function countedAprOf(streams: RewardStream[]): number {
  return streams.reduce((sum, stream) => sum + ((stream.countedApr === undefined ? stream.apr : stream.countedApr) ?? 0), 0);
}
