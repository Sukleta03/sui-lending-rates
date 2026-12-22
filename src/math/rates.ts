import type { RateModel } from '../model.ts';
import { SECONDS_PER_YEAR } from './time.ts';

/**
 * Pure rate math shared by the collector and the loop calculator in the browser.
 * Everything is plain floating point: this is a display product, not a settlement path.
 */

export function utilizationOf(borrowed: number, available: number): number {
  const total = borrowed + available;
  if (total <= 0) return 0;
  return clamp01(borrowed / total);
}

/** Borrow APR on the curve at the given utilization (linear between points). */
export function borrowAprAt(model: RateModel, utilization: number): number {
  const points = model.points;
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined) {
    throw new Error('rate model has no points');
  }
  const u = clamp01(utilization);
  if (u <= first.utilization) return first.borrowApr;
  for (let i = 1; i < points.length; i++) {
    const left = points[i - 1]!;
    const right = points[i]!;
    if (u <= right.utilization) {
      const span = right.utilization - left.utilization;
      if (span <= 0) return right.borrowApr;
      const weight = (u - left.utilization) / span;
      return left.borrowApr + weight * (right.borrowApr - left.borrowApr);
    }
  }
  return last.borrowApr;
}

/** Supply APR: what borrowers pay, spread over all suppliers, minus the protocol's cut. */
export function supplyAprAt(model: RateModel, utilization: number): number {
  const u = clamp01(utilization);
  return borrowAprAt(model, u) * u * (1 - model.reserveFactor);
}

/** APY for interest that compounds every second. */
export function aprToApyPerSecond(apr: number): number {
  return Math.expm1(SECONDS_PER_YEAR * Math.log1p(apr / SECONDS_PER_YEAR));
}

export interface PoolState {
  borrowed: number;
  available: number;
}

export interface Rates {
  utilization: number;
  borrowApr: number;
  supplyApr: number;
}

export function ratesFor(model: RateModel, pool: PoolState): Rates {
  const utilization = utilizationOf(pool.borrowed, pool.available);
  return {
    utilization,
    borrowApr: borrowAprAt(model, utilization),
    supplyApr: supplyAprAt(model, utilization),
  };
}

function clamp01(value: number): number {
  if (!(value > 0)) return 0;
  return value > 1 ? 1 : value;
}
