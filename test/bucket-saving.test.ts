import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { quotedPrices, forgetQuotedPrices, type SwapQuoter } from '../src/swaps/quotes.ts';
import { bucketSaving, bucketSavingRate, USDB } from '../src/tokens/bucket-saving.ts';

/** Bucket's sUSDB savings pool, read on 2026-12-10. */
const fixture = JSON.parse(readFileSync(new URL('./fixtures/bucket-saving-pool.json', import.meta.url), 'utf8')) as { address: string; json: unknown };
const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';

describe('Bucket savings (sUSDB)', () => {
  it('prices a share as the USDB the pool holds over its shares', () => {
    const state = bucketSavingRate(fixture.json);
    expect(state.base).toBe(1_125_398_965_466n);
    expect(state.tokens).toBe(1_109_620_002_622n);
    expect(Number(state.base) / Number(state.tokens)).toBeCloseTo(1.01422, 5);
  });

  it('shows the pool as a vault with no cap, its price last moved when interest was last added', () => {
    const vault = bucketSaving(fixture.address, { deposit: USDB, share: fixture.address }, fixture.json, 6);
    expect(vault).toMatchObject({ provider: 'bucket', name: 'Bucket savings (sUSDB)', depositRoom: null, allocations: null, paused: false, priceUpdatedAtMs: 1_796_915_630_459 });
    expect(vault.assets).toBeCloseTo(1_125_398.965466, 6);
    expect(() => bucketSaving(fixture.address, { deposit: USDB, share: fixture.address }, fixture.json, 9)).toThrow('decimals');
  });
});

describe('quotedPrices', () => {
  afterEach(() => forgetQuotedPrices());
  const usdc = { coinType: USDC, priceUsd: 1, decimals: 6 };

  it('prices a coin at the middle of buying and selling it against a priced coin', async () => {
    // $1,000 of USDC buys 1,001 USDB; 1,001 USDB sell for 998 USDC.
    const quoter: SwapQuoter = {
      async quote(from, _to, amountIn) {
        return from === USDC ? (amountIn * 1001n) / 1000n : (amountIn * 998n) / 1001n;
      },
    };
    const { prices, problems } = await quotedPrices(quoter, [{ coinType: USDB, decimals: 6 }], usdc, 0);
    expect(problems).toEqual([]);
    expect(prices.get(USDB)).toBeCloseTo(Math.sqrt((1000 / 1001) * (998 / 1001)), 9);
  });

  it('gives no price without a route, and keeps the last one through a failed quote', async () => {
    const none: SwapQuoter = { async quote() { return null; } };
    expect((await quotedPrices(none, [{ coinType: USDB, decimals: 6 }], usdc, 0)).prices.size).toBe(0);

    const even: SwapQuoter = { async quote(_from, _to, amountIn) { return amountIn; } };
    expect((await quotedPrices(even, [{ coinType: '0x1::a::A', decimals: 6 }], usdc, 0)).prices.get('0x1::a::A')).toBe(1);
    const failing: SwapQuoter = { async quote() { throw new Error('HTTP 503'); } };
    const later = await quotedPrices(failing, [{ coinType: '0x1::a::A', decimals: 6 }], usdc, 20 * 60_000);
    expect(later.prices.get('0x1::a::A')).toBe(1);
    expect(later.problems).toEqual(['price of A: HTTP 503']);
  });

  it('waits its turn after a failed try, priced before or never priced', async () => {
    const even: SwapQuoter = { async quote(_from, _to, amountIn) { return amountIn; } };
    const none: SwapQuoter = { async quote() { return null; } };
    const calls: string[] = [];
    const counting: SwapQuoter = { async quote(from, to) { calls.push(`${from}>${to}`); return null; } };
    const priced = [{ coinType: '0x1::a::A', decimals: 6 }];
    const unpriced = [{ coinType: '0x1::b::B', decimals: 6 }];
    await quotedPrices(even, priced, usdc, 0);
    await quotedPrices(none, unpriced, usdc, 0);
    // Both fail 20 minutes later; the priced coin keeps its price.
    expect((await quotedPrices(none, priced, usdc, 20 * 60_000)).prices.get('0x1::a::A')).toBe(1);
    await quotedPrices(none, unpriced, usdc, 20 * 60_000);
    // A minute after that neither is tried again; 15 minutes after the failed try both are.
    await quotedPrices(counting, [...priced, ...unpriced], usdc, 21 * 60_000);
    expect(calls).toEqual([]);
    const retried = await quotedPrices(counting, [...priced, ...unpriced], usdc, 35 * 60_000);
    expect(calls).toHaveLength(2);
    expect(retried.prices.get('0x1::a::A')).toBe(1);
  });
});
