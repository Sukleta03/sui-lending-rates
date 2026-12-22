import { describeError } from '../chain/errors.ts';

/**
 * The collector's clock: one pass per interval, on round timestamps (every full minute for a
 * 60-second interval), so samples of different reserves and days line up.
 */

export interface LoopDeps {
  intervalMs: number;
  /** A pass still running after this long is treated as hung. */
  passTimeoutMs: number;
  /**
   * The same for the first pass after a start, which reads everything cold (package bytecode,
   * coin metadata) and takes most of a minute. Defaults to `passTimeoutMs`.
   */
  firstPassTimeoutMs?: number;
  now(): number;
  /** Resolves after `ms`, or at once when `signal` aborts. */
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  /** Does one pass for the given timestamp and returns a one-line summary for the log. */
  pass(takenAt: Date): Promise<string>;
  log(line: string): void;
  /** Aborting it stops the loop after the pass in progress. */
  signal: AbortSignal;
}

/**
 * Why the loop ended. `hung` means a pass did not finish in time; its work may still be
 * running, so the caller must end the process and let the service manager start a clean one.
 */
export type LoopEnd = 'stopped' | 'hung';

/** The first round timestamp at or after `nowMs`. */
export function nextTick(nowMs: number, intervalMs: number): number {
  return Math.ceil(nowMs / intervalMs) * intervalMs;
}

export async function runLoop(deps: LoopDeps): Promise<LoopEnd> {
  let lastTick = -Infinity;
  let timeoutMs = deps.firstPassTimeoutMs ?? deps.passTimeoutMs;
  while (!deps.signal.aborted) {
    // A pass that overran its interval skips the ticks it missed instead of catching up.
    const tick = Math.max(nextTick(deps.now(), deps.intervalMs), lastTick + deps.intervalMs);
    await deps.sleep(Math.max(0, tick - deps.now()), deps.signal);
    if (deps.signal.aborted) break;
    lastTick = tick;

    const takenAt = new Date(tick);
    const outcome = await settle(deps.pass(takenAt), timeoutMs);
    if (outcome.kind === 'timeout') {
      deps.log(`${takenAt.toISOString()} pass hung: no result after ${timeoutMs} ms`);
      return 'hung';
    }
    timeoutMs = deps.passTimeoutMs;
    // A failed pass is logged and the loop goes on: the next minute may well succeed.
    deps.log(`${takenAt.toISOString()} ${outcome.kind === 'done' ? outcome.summary : `pass failed: ${outcome.reason}`}`);
  }
  return 'stopped';
}

type Outcome = { kind: 'done'; summary: string } | { kind: 'failed'; reason: string } | { kind: 'timeout' };

function settle(pass: Promise<string>, timeoutMs: number): Promise<Outcome> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs);
    pass
      .then(
        (summary): Outcome => ({ kind: 'done', summary }),
        (error): Outcome => ({ kind: 'failed', reason: describeError(error) }),
      )
      .then((outcome) => {
        clearTimeout(timer);
        resolve(outcome);
      });
  });
}

/** `LoopDeps.sleep` on real timers. */
export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}
