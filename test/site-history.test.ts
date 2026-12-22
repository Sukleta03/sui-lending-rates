import { describe, expect, it } from 'vitest';
import { runsOf, vaultGrowthOf } from '../src/site/history.ts';
import { netAprOf } from '../src/site/loops.ts';
import type { SiteLeg } from '../src/site/types.ts';

const USDC = '0xa::usdc::USDC';
const USDT = '0xb::usdt::USDT';

function leg(overrides: Partial<SiteLeg>): SiteLeg {
  return {
    protocol: 'navi',
    coinType: USDC,
    symbol: 'USDC',
    kind: 'stablecoin',
    priceUsd: 1,
    supplyApr: 0.1,
    supplyRewardApr: 0,
    collateralEarns: true,
    borrowApr: 0.05,
    borrowRewardApr: 0,
    openLtv: 0.8,
    liquidationThreshold: 0.85,
    borrowFee: 0,
    depositRoomUsd: null,
    borrowRoomUsd: 1e9,
    ...overrides,
  };
}

describe('runsOf', () => {
  const DAY = 86_400_000;
  const at = (...days: number[]) => days.map((day) => ({ atMs: day * DAY }));

  it('breaks a daily series where days are missing and keeps it whole otherwise', () => {
    expect(runsOf(at(1, 2, 3, 6, 7, 9)).map((run) => run.map((point) => point.atMs / DAY))).toEqual([[1, 2, 3], [6, 7], [9]]);
    expect(runsOf(at(1, 2, 3))).toHaveLength(1);
    expect(runsOf([])).toEqual([]);
  });

  it('takes the usual step from the series, so a weekly one is not cut at every point', () => {
    expect(runsOf(at(0, 7, 14, 21, 42)).map((run) => run.length)).toEqual([4, 1]);
  });
});

describe('vaultGrowthOf', () => {
  const DAY = 86_400_000;
  const days = [1, 2, 3, 4, 5].map((n) => ({ epoch: n, atMs: n * DAY }));

  it("measures a vault's share price from the first day it had one, leaving out days without", () => {
    // Not created on day 1 (0), not read on day 3 (null).
    const points = vaultGrowthOf('0xv', { days, vaultRates: { '0xv': [0, 1.25, null, 1.2625, 1.275] } });
    expect(points.map((point) => point.atMs)).toEqual([2 * DAY, 4 * DAY, 5 * DAY]);
    expect(points.map((point) => point.growth)).toEqual([0, expect.closeTo(0.01, 12), expect.closeTo(0.02, 12)]);
  });

  it('has nothing for a vault the file does not hold, or a file from before vaults', () => {
    expect(vaultGrowthOf('0xv', { days, vaultRates: {} })).toEqual([]);
    expect(vaultGrowthOf('0xv', { days })).toEqual([]);
  });
});
