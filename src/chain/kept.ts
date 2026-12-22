/** A finding is kept this long, so a pass does not ask again; one added later on chain is seen within it. */
const KEPT_MS = 60 * 60 * 1000;

/** What was found, or why finding it failed, then with the last finding where there is one. */
export type Finding<T> = { failed: false; value: T } | { failed: true; error: unknown; value: T | undefined };

/**
 * A finding by type, kept for an hour either way from when it was made: history reads walk days
 * backwards, and a finding from a later day is not current for them. A value `keep` refuses is
 * returned but looked for again next time.
 */
export function keptForAnHour<T>(keep: (value: T) => boolean = () => true) {
  let kept: { atMs: number; value: T } | null = null;
  return async (nowMs: number, find: () => Promise<T>): Promise<Finding<T>> => {
    if (kept !== null && Math.abs(nowMs - kept.atMs) < KEPT_MS) return { failed: false, value: kept.value };
    try {
      const value = await find();
      if (keep(value)) kept = { atMs: nowMs, value };
      return { failed: false, value };
    } catch (error) {
      return { failed: true, error, value: kept?.value };
    }
  };
}
