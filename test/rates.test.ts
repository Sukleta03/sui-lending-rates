import { describe, expect, it } from 'vitest';
import {
  aprToApyPerSecond,
  borrowAprAt,
  supplyAprAt,
  utilizationOf,
} from '../src/math/rates.ts';
import type { RateModel } from '../src/model.ts';

const model: RateModel = {
  points: [
    { utilization: 0, borrowApr: 0.02 },
    { utilization: 0.8, borrowApr: 0.1 },
    { utilization: 1, borrowApr: 0.5 },
  ],
  reserveFactor: 0.2,
};

describe('utilizationOf', () => {
  it('is borrowed over borrowed plus idle', () => {
    expect(utilizationOf(40, 60)).toBeCloseTo(0.4, 12);
  });

  it('is zero for an empty pool', () => {
    expect(utilizationOf(0, 0)).toBe(0);
  });
});

describe('borrowAprAt', () => {
  it('interpolates inside each segment', () => {
    expect(borrowAprAt(model, 0.4)).toBeCloseTo(0.06, 12);
    expect(borrowAprAt(model, 0.9)).toBeCloseTo(0.3, 12);
  });

  it('returns the point value at the breakpoints', () => {
    expect(borrowAprAt(model, 0)).toBeCloseTo(0.02, 12);
    expect(borrowAprAt(model, 0.8)).toBeCloseTo(0.1, 12);
    expect(borrowAprAt(model, 1)).toBeCloseTo(0.5, 12);
  });

  it('clamps utilization outside 0..1', () => {
    expect(borrowAprAt(model, -1)).toBeCloseTo(0.02, 12);
    expect(borrowAprAt(model, 1.5)).toBeCloseTo(0.5, 12);
  });

  it('refuses a model without points', () => {
    expect(() => borrowAprAt({ points: [], reserveFactor: 0 }, 0.5)).toThrow();
  });
});

describe('supplyAprAt', () => {
  it('is borrow APR times utilization minus the reserve factor', () => {
    expect(supplyAprAt(model, 0.4)).toBeCloseTo(0.06 * 0.4 * 0.8, 12);
  });

  it('is zero when nothing is borrowed', () => {
    expect(supplyAprAt(model, 0)).toBe(0);
  });
});

describe('aprToApyPerSecond', () => {
  it('matches continuous compounding closely', () => {
    expect(aprToApyPerSecond(0.1)).toBeCloseTo(Math.expm1(0.1), 8);
  });

  it('is zero for a zero rate', () => {
    expect(aprToApyPerSecond(0)).toBe(0);
  });
});
