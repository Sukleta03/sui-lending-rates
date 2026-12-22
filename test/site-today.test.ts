import { describe, expect, it } from 'vitest';
import { borrowRowsOf } from '../site/src/core/views/borrow.ts';
import { offerSplit } from '../site/src/core/views/earn/finder.ts';
import { uncountedApr } from '../src/site/today.ts';
import type { SiteLeg, SiteOffer, SiteRates, SiteReward } from '../src/site/types.ts';

const reward = (over: Partial<SiteReward>): SiteReward => ({ side: 'supply', symbol: 'SUI', todayApr: 0.0548, countedApr: 0.0442, endsAtMs: null, ...over });

describe("today's rate beside the counted one", () => {
  it('is the uncounted part of the bonuses of one side', () => {
    expect(uncountedApr([reward({}), reward({ side: 'borrow', todayApr: 0.5 })], 'supply')).toBeCloseTo(0.0106, 9);
    // A reward coin without a price is in neither rate; a gap too small to tell apart is none.
    expect(uncountedApr([reward({ todayApr: null, countedApr: null })], 'supply')).toBe(0);
    expect(uncountedApr([reward({ countedApr: 0.0544 })], 'supply')).toBe(0);
    expect(uncountedApr(undefined, 'supply')).toBe(0);
  });

  it('is printed under a deposit rate only where the export gives one', () => {
    const offer: SiteOffer = { protocol: 'current', interestApr: 0.0224, rewardApr: 0.0442, totalApr: 0.0666, roomUsd: null, suppliedUsd: 1e6 };
    expect(offerSplit({ ...offer, todayApr: 0.0772 }).todayText).toBe('7.72% today');
    expect(offerSplit(offer).todayText).toBeNull();
  });

  it('is lower than the counted cost of a loan', () => {
    const leg = (over: Partial<SiteLeg>): SiteLeg => ({
      protocol: 'navi', coinType: '0x1::usdc::USDC', symbol: 'USDC', kind: 'stablecoin', priceUsd: 1, supplyApr: 0.05, supplyRewardApr: 0, collateralEarns: true,
      borrowApr: 0.0904, borrowRewardApr: 0.0326, openLtv: 0.8, liquidationThreshold: 0.85, borrowFee: 0, depositRoomUsd: null, borrowRoomUsd: 1e6, ...over,
    });
    const rates = {
      updatedAtMs: 0, coins: [], pairs: [], vaults: [], markets: {},
      legs: [leg({ rewards: [reward({ side: 'borrow', todayApr: 0.0398, countedApr: 0.0326 })] }), leg({ coinType: '0x2::sui::SUI', symbol: 'SUI', kind: 'sui' })],
    } as unknown as SiteRates;
    const [row] = borrowRowsOf(rates, '0x1::usdc::USDC');
    expect(row).toMatchObject({ costText: '5.78', todayText: '5.06% today' });
    expect(borrowRowsOf(rates, '0x2::sui::SUI')[0]!.todayText).toBeNull();
  });
});
