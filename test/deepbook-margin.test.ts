import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TypeIndex } from '../src/chain/history.ts';
import { MS_PER_YEAR } from '../src/math/time.ts';
import { pythStateId } from '../src/protocols/deepbook-margin/discovery.ts';
import { parseDeepbookFeeds, parseDeepbookPair, parseDeepbookPool, parsePythPrice } from '../src/protocols/deepbook-margin/parse.ts';
import {
  deepbookBorrowRate,
  deepbookPairModes,
  deepbookPoolUnusable,
  deepbookReserveToSnapshot,
} from '../src/protocols/deepbook-margin/reserve.ts';

/** The USDC margin pool, the registry's Pyth config and pool terms, and SUI's Pyth price, 2026-12-10. */
const fixture = JSON.parse(readFileSync(new URL('./fixtures/deepbook-margin.json', import.meta.url), 'utf8'));
const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
const SUI = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';
const REGISTRY = '0x0e40998b359a9ccbab22a98ed21bd4346abf19158bc7980c8291908086b3a742';

const pool = parseDeepbookPool(fixture.usdcPool.json, fixture.usdcPool.type);
const usdcPrice = { usd: 1, emaUsd: 1, timestampMs: pool.lastUpdateMs };

describe('deepbook margin pools', () => {
  it('reads a pool: amounts, curve, spread and the withdrawal bucket', () => {
    expect(pool).toMatchObject({
      coinType: USDC,
      totalSupply: 160_399_567_813n,
      totalBorrow: 83_858_785_483n,
      supplyCap: 2_000_000_000_000n,
      maxUtilization: 0.9,
      spread: 0.2,
      rates: { base: 0, baseSlope: 0.15, optimal: 0.8, excessSlope: 5 },
      withdrawLimit: { capacity: 400_000_000_000n, refillPerMs: 18_518n, enabled: true },
      suppliers: 2413,
    });
  });

  it('follows the kinked curve on both sides of the optimal utilization', () => {
    expect(deepbookBorrowRate(pool.rates, 0.5)).toBeCloseTo(0.075, 12);
    expect(deepbookBorrowRate(pool.rates, 0.9)).toBeCloseTo(0.12 + 0.1 * 5, 12);
  });

  it('pays suppliers the borrow rate times utilization, less the spread', () => {
    const reserve = deepbookReserveToSnapshot(pool, REGISTRY, { nowMs: pool.lastUpdateMs, decimals: 6, price: usdcPrice });
    const utilization = 83_858.785483 / 160_399.567813;
    expect(reserve.supplied).toBeCloseTo(160_399.567813, 6);
    expect(reserve.utilization).toBeCloseTo(utilization, 12);
    expect(reserve.borrowApr).toBeCloseTo(utilization * 0.15, 12);
    expect(reserve.supplyApr).toBeCloseTo(utilization * 0.15 * utilization * 0.8, 12);
    // Loans stop at 90% utilization; deposits at the 2M cap.
    expect(reserve.borrowCapacity).toBeCloseTo(160_399.567813 * 0.9 - 83_858.785483, 6);
    expect(reserve.depositCapacity).toBeCloseTo(2_000_000 - 160_399.567813, 6);
    // The bucket refilled long ago: all 400k may leave, and it refills in six hours.
    expect(reserve).toMatchObject({ outflowLimit: 400_000, outflowUsed: 0, outflowWindowSeconds: 21_601, collateralEarnsInterest: false, openLtv: 0, priceTrusted: true });
  });

  it('adds the interest a later update would, the spread kept out of the supply', () => {
    const day = 24 * 60 * 60 * 1000;
    const reserve = deepbookReserveToSnapshot(pool, REGISTRY, { nowMs: pool.lastUpdateMs + day, decimals: 6, price: usdcPrice });
    const interest = 83_858.785483 * deepbookBorrowRate(pool.rates, 83_858.785483 / 160_399.567813) * (day / MS_PER_YEAR);
    expect(reserve.borrowed).toBeCloseTo(83_858.785483 + interest, 6);
    expect(reserve.supplied).toBeCloseTo(160_399.567813 + interest * 0.8, 6);
  });

  it('distrusts a price older than a day and has none without a feed', () => {
    const old = deepbookReserveToSnapshot(pool, REGISTRY, { nowMs: pool.lastUpdateMs + 25 * 60 * 60 * 1000, decimals: 6, price: usdcPrice });
    expect(old.priceTrusted).toBe(false);
    const none = deepbookReserveToSnapshot(pool, REGISTRY, { nowMs: pool.lastUpdateMs, decimals: 6, price: undefined });
    expect(none).toMatchObject({ priceUsd: 0, priceTrusted: false });
  });
});

describe('deepbook margin prices and pairs', () => {
  it('reads the Pyth feed of each coin from the registry and a price from its object', () => {
    const feeds = parseDeepbookFeeds(fixture.pythConfigField);
    expect(feeds.size).toBe(6);
    expect(feeds.get(SUI)).toBe('I9cxURP1sdO6eoNgTES5TXn0/Wmvd/gE/H+SCm3GV0Q=');
    expect(parsePythPrice(fixture.suiPrice)).toEqual({ usd: expect.closeTo(0.59690061, 10), emaUsd: expect.any(Number), timestampMs: 1_796_914_852_000 });
  });

  it('turns each pool open to margin into two pairs with inverse risk ratios as loan-to-value', () => {
    const pairs = fixture.pairEntries.map((entry: unknown) => parseDeepbookPair(entry));
    const suiPool = { ...pool, id: '0x53041c6f86c4782aabbfc1d4fe234a6d37160310c7ee740c915f0a01b7127344', coinType: SUI };
    const modes = deepbookPairModes(pairs, [pool, suiPool], REGISTRY);
    // Of the six pools only SUI/USDC has both its margin pools in this list.
    expect(modes.map((mode) => [mode.collateralCoinType, mode.debtCoinType])).toEqual([
      [SUI, USDC],
      [USDC, SUI],
    ]);
    expect(modes[0]).toMatchObject({ openLtv: expect.closeTo(1 / 1.2499, 12), liquidationThreshold: expect.closeTo(1 / 1.1, 12), liquidationBonus: expect.closeTo(0.05, 12), active: true });
  });
});

describe('a margin pool DeepBook itself cannot use', () => {
  const feeds = new Map([[USDC, 'feed']]);
  const pair = {
    deepbookPoolId: '0xd',
    baseMarginPoolId: '0xb',
    quoteMarginPoolId: pool.id,
    minBorrowRiskRatio: 1.25,
    liquidationRiskRatio: 1.1,
    userLiquidationReward: 0.01,
    poolLiquidationReward: 0.02,
    enabled: true,
  };
  const idle = { ...pool, id: '0xidle', coinType: '0x44f8::usdsui::USDSUI', totalBorrow: 0n };

  it('is one with no feed in the registry, in no pair and with nothing borrowed', () => {
    expect(deepbookPoolUnusable(idle, feeds, [pair])).toBe(true);
  });

  it('is not one a pair lends from, one with debt or one with a feed: its missing price is a problem', () => {
    expect(deepbookPoolUnusable({ ...idle, id: pool.id }, feeds, [pair])).toBe(false);
    expect(deepbookPoolUnusable({ ...idle, totalBorrow: 1n }, feeds, [pair])).toBe(false);
    expect(deepbookPoolUnusable(pool, feeds, [])).toBe(false);
  });
});

describe('pythStateId', () => {
  const at = 1_800_000_000_000;
  const hours = (n: number) => at + n * 60 * 60 * 1000;
  let fail = true;
  const index: TypeIndex = {
    async objectsOfType(type) {
      if (fail) throw new Error('HTTP 429');
      return [{ address: '0x9', type, json: {} }];
    },
  };

  it('keeps the last state found when the index fails, and says so', async () => {
    const problems: string[] = [];
    await expect(pythStateId(index, at, problems)).rejects.toThrow('HTTP 429');
    fail = false;
    expect(await pythStateId(index, at, problems)).toBe('0x9');
    fail = true;
    expect(await pythStateId(index, hours(2), problems)).toBe('0x9');
    expect(problems).toEqual(['deepbook-margin Pyth state not found by type, last finding used: HTTP 429']);
  });
});
