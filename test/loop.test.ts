import { describe, expect, it } from 'vitest';
import { nextTick, runLoop, type LoopDeps } from '../src/collector/loop.ts';

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 11, 9, 10, 0, 0);

/** A loop on a fake clock: sleeping moves the clock, and each pass may take simulated time. */
function harness(startMs: number, passes: Array<(takenAt: Date) => Promise<string> | string>, passTimeoutMs = 54_000) {
  let nowMs = startMs;
  const stop = new AbortController();
  const log: string[] = [];
  const ticks: string[] = [];
  const deps: LoopDeps = {
    intervalMs: MINUTE,
    passTimeoutMs,
    now: () => nowMs,
    sleep: async (ms) => {
      nowMs += ms;
    },
    pass: async (takenAt) => {
      ticks.push(takenAt.toISOString());
      const step = passes.shift();
      if (passes.length === 0) stop.abort();
      if (step === undefined) throw new Error('no more passes scripted');
      return step(takenAt);
    },
    log: (line) => log.push(line),
    signal: stop.signal,
  };
  return { deps, log, ticks, stop, advance: (ms: number) => (nowMs += ms) };
}

describe('nextTick', () => {
  it('rounds up to the interval and keeps an exact boundary', () => {
    expect(nextTick(T0 + 1, MINUTE)).toBe(T0 + MINUTE);
    expect(nextTick(T0 + 59_999, MINUTE)).toBe(T0 + MINUTE);
    expect(nextTick(T0, MINUTE)).toBe(T0);
  });
});

describe('runLoop', () => {
  it('runs one pass per round minute and logs each', async () => {
    const h = harness(T0 + 12_345, [() => 'pass ok a', () => 'pass ok b', () => 'pass ok c']);
    expect(await runLoop(h.deps)).toBe('stopped');
    expect(h.ticks).toEqual(['2026-12-09T10:01:00.000Z', '2026-12-09T10:02:00.000Z', '2026-12-09T10:03:00.000Z']);
    expect(h.log).toEqual([
      '2026-12-09T10:01:00.000Z pass ok a',
      '2026-12-09T10:02:00.000Z pass ok b',
      '2026-12-09T10:03:00.000Z pass ok c',
    ]);
  });

  it('goes on after a failed pass', async () => {
    const h = harness(T0, [
      () => {
        throw new Error('node unreachable');
      },
      () => 'pass ok',
    ]);
    expect(await runLoop(h.deps)).toBe('stopped');
    expect(h.log).toEqual([
      '2026-12-09T10:00:00.000Z pass failed: node unreachable',
      '2026-12-09T10:01:00.000Z pass ok',
    ]);
  });

  it('skips the ticks a slow pass ran over instead of catching up', async () => {
    const h = harness(T0, [() => 'first', () => 'second']);
    const slow = h.deps.pass;
    let first = true;
    h.deps.pass = async (takenAt) => {
      const summary = await slow(takenAt);
      if (first) h.advance(150_000);
      first = false;
      return summary;
    };
    await runLoop(h.deps);
    expect(h.ticks).toEqual(['2026-12-09T10:00:00.000Z', '2026-12-09T10:03:00.000Z']);
  });

  it('ends as hung when a pass does not finish in time', async () => {
    const h = harness(T0, [() => new Promise<string>(() => undefined), () => 'never reached'], 20);
    expect(await runLoop(h.deps)).toBe('hung');
    expect(h.log).toEqual(['2026-12-09T10:00:00.000Z pass hung: no result after 20 ms']);
    expect(h.ticks).toHaveLength(1);
  });

  it('gives the first pass its own, longer limit and the later ones the usual one', async () => {
    const late = (value: string) => () => new Promise<string>((resolve) => setTimeout(() => resolve(value), 60));
    const h = harness(T0, [late('cold pass ok'), late('never reached')], 20);
    h.deps.firstPassTimeoutMs = 500;
    expect(await runLoop(h.deps)).toBe('hung');
    expect(h.log).toEqual(['2026-12-09T10:00:00.000Z cold pass ok', '2026-12-09T10:01:00.000Z pass hung: no result after 20 ms']);
  });

  it('does not start a pass once stopped', async () => {
    const h = harness(T0, [() => 'unused']);
    h.stop.abort();
    expect(await runLoop(h.deps)).toBe('stopped');
    expect(h.ticks).toEqual([]);
  });
});
