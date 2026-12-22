import { describeError } from '../chain/errors.ts';

/**
 * A step of a pass that runs in the background, for work that can take longer than a pass may:
 * started when due, at most once every `everyMs` (`retryMs` after a failed run) and never twice
 * at once. Each call returns how the last run went, once.
 */
export function backgroundStep(everyMs: number, retryMs: number): (nowMs: number, run: () => Promise<string>) => string | undefined {
  let running = false;
  let dueMs = -Infinity;
  let note: string | undefined;
  return (nowMs, run) => {
    if (!running && nowMs >= dueMs) {
      running = true;
      dueMs = nowMs + everyMs;
      void run()
        .then((done) => {
          note = done;
        })
        .catch((error: unknown) => {
          dueMs = nowMs + retryMs;
          note = `failed("${describeError(error)}")`;
        })
        .finally(() => {
          running = false;
        });
    }
    const last = note;
    note = undefined;
    return last;
  };
}
