import { useSyncExternalStore } from 'react';

/**
 * prefers-reduced-motion, for scripts. With it, ambient, scroll-linked and entrance motion stops
 * and every state change is instant. False on the server.
 */

const QUERY = '(prefers-reduced-motion: reduce)';

export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia(QUERY).matches;
}

function subscribe(listener: () => void): () => void {
  const list = window.matchMedia(QUERY);
  list.addEventListener('change', listener);
  return () => list.removeEventListener('change', listener);
}

/** The setting as React state: re-renders when the visitor changes it. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, reducedMotion, () => false);
}
