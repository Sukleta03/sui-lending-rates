import type { SiteRates } from '../backend.ts';

/**
 * Which rates files hold the same figures, so that work on the figures is done once. The store
 * takes note of them; apart from it, with no React, so the collector's side can work loops out too.
 */

/** A rates file whose figures equal an earlier one's, and that earlier file. */
const sameData = new WeakMap<SiteRates, SiteRates>();

/** Takes note that `next` differs from `earlier` only in its time. */
export function keepData(next: SiteRates, earlier: SiteRates): void {
  sameData.set(next, dataOf(earlier));
}

/**
 * The first rates file holding the same figures as `of`: `of` itself, unless the collector has
 * rewritten the file since with nothing but a new time. Caches of work on the figures key on it.
 */
export function dataOf(of: SiteRates): SiteRates {
  return sameData.get(of) ?? of;
}
