import { useSyncExternalStore } from 'react';
import type { SiteHistory } from '../core/backend.ts';
import { lastEpoch } from '../core/data/history.ts';

/**
 * The edition's own shared state, one copy per page like core's rates store: the epoch of the
 * last day of history.json. An island that loads the history publishes it; the edition line
 * shows the build-time epoch until then.
 */

let epoch: number | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Call with the history an island has loaded; the edition line follows. */
export function publishHistory(history: SiteHistory | null | undefined): void {
  const next = lastEpoch(history);
  if (next === null || next === epoch) return;
  epoch = next;
  for (const listener of listeners) listener();
}

/** The epoch of the edition: the latest published, or `initial` (from the build). */
export function useEpoch(initial: number | null): number | null {
  return useSyncExternalStore(
    subscribe,
    () => epoch ?? initial,
    () => initial,
  );
}
