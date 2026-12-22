import { describeError } from '../chain/errors.ts';
import type { TypedObject, TypeIndex } from '../chain/history.ts';
import { keptForAnHour } from '../chain/kept.ts';
import type { TrackedToken } from './rates.ts';

/**
 * Tokens of every object of one type, found through the index and kept for an hour. When the
 * index fails, the last finding is used, or none before the first, and a problem says so.
 */
export function tokensFoundByType(
  label: string,
  type: string,
  toToken: (object: TypedObject) => TrackedToken,
): (index: TypeIndex, nowMs: number, problems: string[]) => Promise<TrackedToken[]> {
  const kept = keptForAnHour<TrackedToken[]>();
  return async (index, nowMs, problems) => {
    const found = await kept(nowMs, async () => (await index.objectsOfType(type)).map(toToken));
    if (!found.failed) return found.value;
    const reason = describeError(found.error);
    problems.push(found.value === undefined ? `${label} not found by type: ${reason}` : `${label} not found by type, last finding used: ${reason}`);
    return found.value ?? [];
  };
}
