import { describe, expect, it } from 'vitest';
import { offerAtSize } from '../src/site/pool-rates.ts';
import type { SiteCoin, SiteLeg, SiteOffer, SiteRates } from '../src/site/types.ts';
import { largeDepositOffer, lowerLargeOffer, offersAtSize } from '../site/src/core/data/deposit-size.ts';
import { finderView } from '../site/src/core/views/earn/finder.ts';

/** What a deposit gets once its own money is in the pool: less interest, and a bonus shared by more dollars. */

const USDC = '0x1::usdc::USDC';

/** A pool lending `borrowed` of `supplied` at a straight curve to 20%, with a bonus of `reward`. */
function place(protocol: SiteOffer['protocol'], supplied: number, borrowed: number, reward: number, roomUsd: number | null = null): { leg: SiteLeg; offer: SiteOffer } {
  const used = borrowed / supplied;
  const supplyApr = used * 0.2 * used;
  const pool = { suppliedUsd: supplied, borrowedUsd: borrowed, reserveFactor: 0, curve: [[0, 0], [1, 0.2]] };
  const leg = { protocol, coinType: USDC, symbol: 'USDC', kind: 'stablecoin', priceUsd: 1, supplyApr, supplyRewardApr: reward, borrowApr: used * 0.2, borrowRewardApr: 0, pool } as unknown as SiteLeg;
  const offer: SiteOffer = { protocol, interestApr: supplyApr, rewardApr: reward, totalApr: supplyApr + reward, roomUsd, suppliedUsd: supplied };
  return { leg, offer };
}

const small = place('current', 600_000, 540_000, 0);
const large = place('navi', 50_000_000, 30_000_000, 0.04);
const coin = { coinType: USDC, symbol: 'USDC', kind: 'stablecoin', priceUsd: 1, suppliedUsd: 50_600_000, offers: [small.offer, large.offer] } as SiteCoin;
const rates = { updatedAtMs: Date.UTC(2026, 11, 22), coins: [coin], legs: [small.leg, large.leg], pairs: [] } as unknown as SiteRates;

describe('a deposit offer at a size', () => {
  it('is itself for a small deposit or a pool whose curve is not known', () => {
    expect(offerAtSize(small.leg, small.offer, 0)).toBe(small.offer);
    const { pool: _unknown, ...bare } = small.leg;
    expect(offerAtSize(bare, small.offer, 1e6)).toBe(small.offer);
    expect(offerAtSize(small.leg, small.offer, 1).totalApr).toBeCloseTo(small.offer.totalApr, 5);
  });

  it('pays less interest as the money lowers how much of the pool is lent', () => {
    // 540K of 700K lent at 0.2 × 0.771.
    const used = 540 / 700;
    expect(offerAtSize(small.leg, small.offer, 100_000).interestApr).toBeCloseTo(used * used * 0.2, 6);
  });

  it('shares the bonus among more dollars, the part not counted too, and keeps the price growth', () => {
    const paid = { ...large.offer, tokenApr: 0.01, totalApr: large.offer.totalApr + 0.01, todayApr: large.offer.totalApr + 0.03 };
    const at = offerAtSize(large.leg, paid, 50_000_000);
    expect(at.rewardApr).toBeCloseTo(0.02, 6);
    expect(at.tokenApr).toBe(0.01);
    expect(at.totalApr).toBeCloseTo(at.interestApr + 0.02 + 0.01, 9);
    expect(at.todayApr! - at.totalApr).toBeCloseTo(0.01, 6);
  });
});

describe('the best place for a large deposit', () => {
  it('ranks the offers by what the whole amount gets', () => {
    expect(offersAtSize(rates, coin, 1).map((offer) => offer.protocol)).toEqual(['current', 'navi']);
    expect(offersAtSize(rates, coin, 200_000).map((offer) => offer.protocol)).toEqual(['navi', 'current']);
  });

  it('is said only where it differs from the best rate for a small one', () => {
    expect(largeDepositOffer(rates, coin)!.protocol).toBe('current');
    expect(lowerLargeOffer(rates, coin)!.totalApr).toBeLessThan(small.offer.totalApr * 0.9);
    expect(lowerLargeOffer(rates, { ...coin, offers: [large.offer] })).toBeNull();
    // No pool takes it whole.
    expect(largeDepositOffer(rates, { ...coin, offers: [{ ...small.offer, roomUsd: 50_000 }] })).toBeNull();
  });
});

describe('the deposit finder at the typed amount', () => {
  it('moves to the place that pays more for that amount and says what the money costs', () => {
    const little = finderView(rates, 'USDC', '100')!;
    expect(little.bestProtocol).toBe('current');
    expect(finderView(rates, 'USDC', '1')!.loweredText).toBeNull();
    const much = finderView(rates, 'USDC', '200,000')!;
    expect(much.bestProtocol).toBe('navi');
    expect(much.offers.map((offer) => offer.protocol)).toEqual(['navi', 'current']);
    expect(much.earnings.earnedUsd).toBeCloseTo(200_000 * offerAtSize(large.leg, large.offer, 200_000).totalApr, 4);
    const middle = finderView(rates, 'USDC', '100000')!;
    expect(middle.bestProtocol).toBe('current');
    expect(middle.loweredText).toBe('Your money lowers this rate: a small deposit gets 16.20%.');
  });
});
