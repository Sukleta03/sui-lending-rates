import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ReserveSnapshot, Snapshot, TokenRate } from '../src/model.ts';
import { publishSiteRates } from '../src/site/write.ts';
import { strategiesFor, strategyAt } from '../src/site/loops.ts';
import { closeSwapCostOf, exitLimitOf, swapBookOf, swapCostAt, swapLimitOf } from '../src/site/swap-costs.ts';
import type { SiteLeg, SiteSwap } from '../src/site/types.ts';
import { fairPrices } from '../src/site/prices.ts';
import { forgetSwapQuotes, swapQuotes, swapsNeeded } from '../src/site/swap-quotes.ts';
import { quoteSwap, SWAP_MAX_AGE_MS, SWAP_REFRESH_MS, type SwapQuoter } from '../src/swaps/quotes.ts';

const USDC = '0xa::usdc::USDC';
const USDT = '0xb::usdt::USDT';
const SUI = '0x2::sui::SUI';
const VSUI = '0xc::cert::CERT';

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
    borrowApr: 0.15,
    borrowRewardApr: 0,
    openLtv: 0.8,
    liquidationThreshold: 0.85,
    borrowFee: 0.003,
    depositRoomUsd: null,
    borrowRoomUsd: 1e9,
    ...overrides,
  };
}
const usdc = leg({});
const usdt = leg({ coinType: USDT, symbol: 'USDT', supplyApr: 0.02, borrowApr: 0.06 });

function swap(costs: [number, number][], noRouteUsd: number | null = null): SiteSwap {
  return { fromCoinType: USDT, toCoinType: USDC, costs, noRouteUsd, quotedAtMs: 0 };
}

describe('swap curves', () => {
  it('reads a cost off the quoted sizes on a log scale of dollars', () => {
    const curve = swap([[1_000, 0.0001], [10_000, 0.0003], [100_000, 0.0013]]);
    expect(swapCostAt(curve, 0)).toBe(0.0001);
    expect(swapCostAt(curve, 1_000)).toBe(0.0001);
    // Halfway between 1,000 and 10,000 on a log scale.
    expect(swapCostAt(curve, Math.sqrt(1e7))).toBeCloseTo(0.0002, 12);
    expect(swapCostAt(curve, 10_000)).toBeCloseTo(0.0003, 12);
    expect(swapCostAt(curve, 5e6)).toBe(0.0013);
    expect(swapCostAt(swap([]), 1_000)).toBeNull();
  });

  it('limits a swap to the largest size quoted below the first without a route', () => {
    // Every size found a route: known only as far as the quotes go.
    expect(swapLimitOf(swap([[1_000, 0], [10_000, 0]], null))).toBe(10_000);
    expect(swapLimitOf(swap([], null))).toBeNull();
    expect(swapLimitOf(swap([[1_000, 0], [10_000, 0]], 30_000))).toBe(10_000);
    expect(swapLimitOf(swap([], 1_000))).toBe(0);
  });
});

describe('strategies with quoted swaps', () => {
  const loopOf = (swaps: SiteSwap[], amountUsd = 0) =>
    strategiesFor(USDC, { legs: [usdc, usdt], pairs: [], swaps }, 1, { amountUsd }).find((s) => s.kind === 'loop');

  it('adds the swap to the opening cost at the dollars swapped', () => {
    const plain = loopOf([])!;
    const debt = plain.holdings[1]!.multiple;
    const quoted = loopOf([swap([[1_000, 0.0001], [1_000_000, 0.0004]])], 1_000)!;
    const swapped = debt * 1_000;
    const cost = 0.0001 + (Math.log(swapped / 1_000) / Math.log(1_000)) * 0.0003;
    expect(quoted.swapCost).toBeCloseTo(debt * cost, 12);
    expect(quoted.borrowFeeCost).toBeCloseTo(debt * 0.003, 12);
    expect(quoted.openCost).toBeCloseTo(debt * (0.003 + cost), 12);
    expect(quoted.swaps[0]!.cost).toBeCloseTo(cost, 12);
  });

  it('fits only as much own money as the swap finds a route for', () => {
    const loop = loopOf([swap([[1_000, 0], [10_000, 0], [30_000, 0.0005]], 100_000)])!;
    const debt = loop.holdings[1]!.multiple;
    expect(loop.swapLimitUsd).toBeCloseTo(30_000 / debt, 6);
    expect(loop.maxSizeUsd).toBeCloseTo(30_000 / debt, 6);
    expect(loop.roomLimitUsd!).toBeGreaterThan(loop.swapLimitUsd!);
  });

  it('prices closing by the swaps back, and knows nothing without their quotes', () => {
    const into = swap([[1_000, 0.0001], [1_000_000, 0.0001]]);
    const back: SiteSwap = { ...swap([[1_000, 0.0004], [1_000_000, 0.0004]]), fromCoinType: USDC, toCoinType: USDT };
    const loop = loopOf([into, back], 1_000)!;
    const debt = loop.holdings[1]!.multiple;
    const closing = closeSwapCostOf(loop, { legs: [usdc, usdt], pairs: [], swaps: [into, back] });
    expect(closing.cost).toBeCloseTo(debt * 0.0004, 12);
    expect(closing.overLimit).toBe(false);
    expect(closeSwapCostOf(loop, { legs: [usdc, usdt], pairs: [], swaps: [into] })).toEqual({ cost: null, overLimit: false });
  });

  it('says when no single swap back takes the position', () => {
    const into = swap([[1_000, 0.0001], [100_000, 0.0002]], 300_000);
    const back: SiteSwap = { ...swap([[1_000, 0.0004], [3_000, 0.0006]], 10_000), fromCoinType: USDC, toCoinType: USDT };
    const rates = { legs: [usdc, usdt], pairs: [], swaps: [into, back] };
    // The lists leave out a loop that cannot be left again with a small amount; its page still works it out.
    expect(loopOf([into, back], 1_000)).toBeUndefined();
    const loop = strategyAt('loop:navi.USDC:navi.USDT', rates, 1, 1_000)!;
    // 1,000 of own money swaps a few thousand: back goes through up to 3,000.
    const debt = loop.holdings[1]!.multiple;
    expect(closeSwapCostOf(loop, rates).overLimit).toBe(debt * 1_000 > 3_000);
    expect(closeSwapCostOf({ ...loop, amountUsd: 5_000 }, rates).overLimit).toBe(true);
    // No route back even for the smallest size.
    const none: SiteSwap = { ...back, costs: [], noRouteUsd: 1_000 };
    expect(closeSwapCostOf(loop, { ...rates, swaps: [into, none] })).toEqual({ cost: null, overLimit: true });
  });

  describe('the way out', () => {
    const into = swap([[1_000, 0.0001], [10_000_000, 0.0001]]);
    const back = (costs: [number, number][], noRouteUsd: number | null): SiteSwap => ({ ...swap(costs, noRouteUsd), fromCoinType: USDC, toCoinType: USDT });
    const debt = loopOf([])!.holdings[1]!.multiple;

    it('limits the size where a swap back finds no route', () => {
      const swaps = [into, back([[1_000, 0], [30_000, 0.0005]], 100_000)];
      const loop = loopOf(swaps)!;
      expect(loop.exit).toMatchObject({ reason: 'route', swap: { fromSymbol: 'USDC', toSymbol: 'USDT', limitUsd: 30_000 } });
      expect(loop.maxSizeUsd).toBeCloseTo(30_000 / debt, 6);
      expect(loop.swapLimitUsd!).toBeGreaterThan(loop.maxSizeUsd!);
      const rates = { legs: [usdc, usdt], pairs: [], swaps };
      expect(closeSwapCostOf({ ...loop, amountUsd: loop.maxSizeUsd! * 0.999 }, rates).overLimit).toBe(false);
      expect(closeSwapCostOf({ ...loop, amountUsd: loop.maxSizeUsd! * 1.001 }, rates).overLimit).toBe(true);
    });

    it('limits it where closing costs 1% of own money more than closing a small position', () => {
      const swaps = [into, back([[1_000, 0.001], [100_000, 0.001], [1_000_000, 0.1]], null)];
      const loop = loopOf(swaps)!;
      expect(loop.exit).toMatchObject({ reason: 'cost', swap: null });
      expect(loop.maxSizeUsd).toBe(loop.exit!.usd);
      const closing = closeSwapCostOf({ ...loop, amountUsd: loop.maxSizeUsd! }, { legs: [usdc, usdt], pairs: [], swaps });
      expect(closing.cost).toBeCloseTo(debt * 0.001 + 0.01, 9);
    });

    it('does not take a coin that is as dear to sell at any size for a limit of size', () => {
      const loop = loopOf([into, back([[1_000, 0.02], [30_000, 0.02]], 100_000)])!;
      expect(loop.exit!.reason).toBe('route');
      expect(loop.maxSizeUsd).toBeCloseTo(30_000 / debt, 6);
    });

    it('adds up the sales to the one reserve of Ember Atomic', () => {
      const [EEARN, PPLUS] = ['0xc::eearn::EEARN', '0xc::pplus::PPLUS'];
      const sale = (coinType: string, reserveUsd?: number): SiteSwap => ({
        ...swap([[1_000, 0.002], [577_000, 0.003]], 600_000),
        fromCoinType: coinType,
        toCoinType: USDC,
        ...(reserveUsd === undefined ? {} : { via: 'atomic' as const, reserveUsd }),
      });
      const step = (toCoinType: string, toSymbol: string, multiple: number) => ({ fromCoinType: USDC, fromSymbol: 'USDC', toCoinType, toSymbol, multiple, cost: null, limitUsd: null, routeEnds: false });
      const steps = [step(EEARN, 'eEARN', 2), step(PPLUS, 'PPLUS', 1.6)];
      const bookOf = (swaps: SiteSwap[]) => swapBookOf({ legs: [], pairs: [], swaps });
      // Each sale alone would fit up to $288,500 of own money.
      expect(exitLimitOf(steps, bookOf([sale(EEARN, 720_000), sale(PPLUS, 720_000)]))).toEqual({
        usd: 720_000 / 3.6,
        reason: 'route',
        swap: { fromSymbol: 'eEARN and PPLUS', toSymbol: 'USDC', limitUsd: 720_000, via: 'atomic' },
      });
      expect(exitLimitOf(steps, bookOf([sale(EEARN, 720_000), sale(PPLUS)]))!.usd).toBe(577_000 / 2);
      // One share sold twice is one sale to that share's own limit.
      const twice = [step(EEARN, 'eEARN', 2), { ...step(EEARN, 'eEARN', 1.6), fromCoinType: USDT }];
      const toUsdt = { ...sale(EEARN, 720_000), toCoinType: USDT };
      expect(exitLimitOf(twice, bookOf([sale(EEARN, 720_000), toUsdt]))).toMatchObject({ usd: 577_000 / 3.6, swap: { fromSymbol: 'eEARN', limitUsd: 577_000 } });
      // A reserve larger than both sales together leaves the limit to each sale's own.
      expect(exitLimitOf(steps, bookOf([sale(EEARN, 5_000_000), sale(PPLUS, 5_000_000)]))!.usd).toBe(577_000 / 2);
    });

    it('knows no limit without a quote back', () => {
      const loop = loopOf([into])!;
      expect(loop.exit).toBeNull();
      expect(exitLimitOf([], swapBookOf({ legs: [], pairs: [], swaps: [into] }))).toBeNull();
    });
  });

  it('leaves out a loop whose swap finds no route even for a small amount', () => {
    expect(loopOf([swap([], 1_000)])).toBeUndefined();
  });
});

/** Quotes at a fixed rate of coins out per coin in, refusing amounts in above `maxIn`. */
function fixedQuoter(outPerIn: number, maxIn = Infinity, calls: string[] = []): SwapQuoter {
  return {
    async quote(from, to, amountIn) {
      calls.push(`${from}>${to}:${amountIn}`);
      if (Number(amountIn) > maxIn) return null;
      return BigInt(Math.floor(Number(amountIn) * outPerIn));
    },
  };
}

describe('quoteSwap', () => {
  const usdtCoin = { coinType: USDT, priceUsd: 1, decimals: 6 };
  const usdcCoin = { coinType: USDC, priceUsd: 1, decimals: 6 };

  it('measures each size against oracle prices, stops at the first without a route and narrows the limit', async () => {
    const calls: string[] = [];
    const quoted = await quoteSwap(fixedQuoter(0.9995, 50_000e6, calls), usdtCoin, usdcCoin, 7);
    const cost = expect.closeTo(0.0005, 9);
    // 100,000 finds no route; halfway on a log scale, 54,800 finds none either, then 40,500 does.
    expect(quoted.costs).toEqual([
      [1_000, cost],
      [3_000, cost],
      [10_000, cost],
      [30_000, cost],
      [40_500, cost],
    ]);
    expect(quoted.noRouteUsd).toBe(54_800);
    expect(quoted.quotedAtMs).toBe(7);
    // The sizes, and the smallest the other way.
    expect(calls).toHaveLength(8);
    expect(calls[1]).toBe(`${USDC}>${USDT}:1000000000`);
  });

  it('counts a quote better than the oracle both ways as free and a very dear one as no route', async () => {
    expect((await quoteSwap(fixedQuoter(1.001), usdtCoin, usdcCoin, 0)).costs[0]![1]).toBe(0);
    const dear = await quoteSwap(fixedQuoter(0.95), usdtCoin, usdcCoin, 0);
    expect(dear.costs).toEqual([]);
    expect(dear.noRouteUsd).toBe(1_000);
  });

  /** A market that values USDT `gap` below the oracle, with a fee of `fee` each way. */
  const skewed = (gap: number, fee: number): SwapQuoter => ({
    async quote(from, _to, amountIn) {
      const rate = from === USDT ? (1 - fee) * (1 - gap) : (1 - fee) / (1 - gap);
      return BigInt(Math.floor(Number(amountIn) * rate));
    },
  });

  it('takes out the gap between oracle and market, leaving each way half the round trip', async () => {
    for (const gap of [0.0004, 0.02, 0.05]) {
      const there = await quoteSwap(skewed(gap, 0.0002), usdtCoin, usdcCoin, 0);
      const back = await quoteSwap(skewed(gap, 0.0002), usdcCoin, usdtCoin, 0);
      for (const swap of [there, back]) {
        expect(swap.noRouteUsd).toBeNull();
        expect(swap.costs.at(-1)![1]).toBeCloseTo(0.0002, 6);
      }
    }
  });

  it('measures staking at the exchange rate as it is, without the other way', async () => {
    const calls: string[] = [];
    const staking = await quoteSwap(fixedQuoter(0.9995, Infinity, calls), usdtCoin, usdcCoin, 0, true);
    expect(staking.costs[0]![1]).toBeCloseTo(0.0005, 9);
    expect(calls.every((call) => call.startsWith(`${USDT}>`))).toBe(true);
  });
});

describe('fairPrices', () => {
  it('prices a staking token by its exchange rate, not by the apps that price it as SUI', () => {
    const legs = [
      leg({ coinType: SUI, symbol: 'SUI', kind: 'sui', priceUsd: 0.6 }),
      leg({ coinType: SUI, symbol: 'SUI', kind: 'sui', priceUsd: 0.62, protocol: 'suilend' }),
      leg({ coinType: SUI, symbol: 'SUI', kind: 'sui', priceUsd: 0.61, protocol: 'scallop' }),
      leg({ coinType: VSUI, symbol: 'vSUI', kind: 'staked-sui', priceUsd: 0.61 }),
    ];
    const rate: TokenRate = { coinType: VSUI, baseCoinType: SUI, rate: 1.07, apr: 0.012, aprFromMs: null, aprToMs: null };
    const prices = fairPrices(legs, [rate]);
    expect(prices.get(SUI)).toBe(0.61);
    expect(prices.get(VSUI)).toBeCloseTo(0.61 * 1.07, 12);
  });
});

describe('swapQuotes', () => {
  beforeEach(() => forgetSwapQuotes());
  // Both coins lend for more than the other borrows at, so loops run both ways and need both swaps.
  const rates = { legs: [leg({ borrowApr: 0.05 }), leg({ coinType: USDT, symbol: 'USDT', borrowApr: 0.05 })], pairs: [] };
  const decimals = () => 6;

  it('quotes each swap the loops need, and the swap back, once and keeps them while fresh', async () => {
    const calls: string[] = [];
    const first = await swapQuotes(rates, decimals, [], fixedQuoter(0.9999, Infinity, calls), 1_000);
    expect(first.problems).toEqual([]);
    expect(first.swaps.map((s) => `${s.fromCoinType}>${s.toCoinType}`).sort()).toEqual([`${USDC}>${USDT}`, `${USDT}>${USDC}`]);
    const asked = calls.length;
    await swapQuotes(rates, decimals, [], fixedQuoter(0.9999, Infinity, calls), 1_000 + SWAP_REFRESH_MS - 1);
    expect(calls).toHaveLength(asked);
  });

  it('refreshes at most the given number of swaps, and keeps the last quotes when one fails', async () => {
    await swapQuotes(rates, decimals, [], fixedQuoter(0.9999), 0);
    const calls: string[] = [];
    const later = SWAP_REFRESH_MS + 1;
    await swapQuotes(rates, decimals, [], fixedQuoter(0.9999, Infinity, calls), later, 1);
    // One swap: its nine sizes and the smallest the other way.
    expect(calls).toHaveLength(10);

    const failing: SwapQuoter = {
      async quote() {
        throw new Error('down');
      },
    };
    const kept = await swapQuotes(rates, decimals, [], failing, later + SWAP_REFRESH_MS);
    expect(kept.swaps).toHaveLength(2);
    expect(kept.problems[0]).toMatch(/swaps not quoted.*down/);
  });

  it('gives a swap that keeps failing its turn like the rest, not every pass', async () => {
    // USDT has no decimals: its swaps can never be quoted.
    const noUsdt = (coinType: string) => (coinType === USDT ? null : 6);
    const calls: string[] = [];
    const first = await swapQuotes(rates, noUsdt, [], fixedQuoter(0.9999, Infinity, calls), 0, 1);
    expect(first.problems[0]).toMatch(/no price or decimals/);
    const second = await swapQuotes(rates, noUsdt, [], fixedQuoter(0.9999, Infinity, calls), 1, 1);
    // The other swap gets the slot now; both wait for the refresh time after that.
    expect(second.problems).toHaveLength(1);
    expect(second.problems[0]).not.toBe(first.problems[0]);
    const third = await swapQuotes(rates, noUsdt, [], fixedQuoter(0.9999, Infinity, calls), 2, 1);
    expect(third.problems).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});

describe('publishSiteRates', () => {
  beforeEach(() => forgetSwapQuotes());
  const HASUI = '0xbde4::hasui::HASUI';
  const reserve = (protocol: 'navi' | 'suilend', coinType: string, priceUsd: number): ReserveSnapshot =>
    ({
      protocol,
      marketId: protocol,
      marketLabel: protocol === 'suilend' ? 'MAIN_POOL' : 'MAIN',
      coinType,
      priceUsd,
      priceTrusted: true,
      supplied: 1_000_000,
      borrowed: 600_000,
      rateModel: { points: [{ utilization: 0, borrowApr: 0.01 }, { utilization: 1, borrowApr: 0.5 }], reserveFactor: 0.2 },
      borrowWeight: 1,
      supplyApr: 0.04,
      supplyRewardApr: 0,
      borrowApr: 0.01,
      borrowRewardApr: 0,
      supplyRewards: [],
      borrowRewards: [],
      borrowCapacity: 300_000,
      depositCapacity: null,
      collateralEarnsInterest: true,
      openLtv: 0.8,
      liquidationThreshold: 0.85,
      borrowFee: 0,
      isolated: false,
    }) as unknown as ReserveSnapshot;
  const snapshot = (tokenRates: TokenRate[]): Snapshot => ({
    takenAtMs: 1_800_000_000_000,
    // haSUI at the app's SUI price with SUI borrowed cheaply against it, and two stablecoins.
    reserves: [reserve('suilend', HASUI, 3), reserve('suilend', SUI, 3), reserve('navi', USDC, 1), reserve('navi', USDT, 1)],
    coins: {
      [HASUI]: { symbol: 'haSUI', name: 'haSUI', decimals: 9, iconUrl: null },
      [SUI]: { symbol: 'SUI', name: 'Sui', decimals: 9, iconUrl: null },
      [USDC]: { symbol: 'USDC', name: 'USDC', decimals: 6, iconUrl: null },
      [USDT]: { symbol: 'USDT', name: 'USDT', decimals: 6, iconUrl: null },
    },
    tokenRates,
    markets: [],
    pairModes: [],
    chain: null,
    problems: [],
  });

  it('goes on with the quotes of its file after a restart, and refreshes them when they are due', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'site-rates-'));
    try {
      const path = join(folder, 'rates.json');
      const hasui = { coinType: HASUI, baseCoinType: SUI, rate: 1.05, apr: 0.025 } as TokenRate;
      const at = (ms: number) => ({ ...snapshot([hasui]), takenAtMs: 1_800_000_000_000 + ms });
      const before = (await publishSiteRates(path, at(0), fixedQuoter(1))).rates.swaps!;
      expect(before.length).toBeGreaterThan(1);

      // Restarted a minute later: every quote is there at once, and none is asked for again.
      forgetSwapQuotes();
      const calls: string[] = [];
      expect((await publishSiteRates(path, at(60_000), fixedQuoter(1, Infinity, calls), 1)).rates.swaps).toEqual(before);
      expect(calls).toEqual([]);

      // Restarted when they are due: one is quoted anew, the others stay with their own time.
      forgetSwapQuotes();
      const due = (await publishSiteRates(path, at(SWAP_REFRESH_MS), fixedQuoter(1, Infinity, calls), 1)).rates.swaps!;
      expect(due).toHaveLength(before.length);
      expect(due.filter((swap) => swap.quotedAtMs === 1_800_000_000_000)).toHaveLength(before.length - 1);

      // Stopped for too long: the old quotes are dropped, as without a restart.
      forgetSwapQuotes();
      expect((await publishSiteRates(path, at(SWAP_REFRESH_MS + SWAP_MAX_AGE_MS), fixedQuoter(1), 1)).rates.swaps).toHaveLength(1);

      // A broken file: everything is quoted anew.
      for (const text of ['{"swaps":[', 'null', '{"swaps":[null,{"costs":1}]}']) {
        forgetSwapQuotes();
        writeFileSync(path, text);
        expect((await publishSiteRates(path, at(0), fixedQuoter(1), 100)).rates.swaps).toEqual(before);
      }

      // The one-off export has no limit and quotes everything.
      forgetSwapQuotes();
      await publishSiteRates(path, at(60_000), fixedQuoter(1, Infinity, calls));
      expect(JSON.parse(readFileSync(path, 'utf8')).swaps.every((swap: SiteSwap) => swap.quotedAtMs === 1_800_000_060_000)).toBe(true);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('quotes nothing anew when the staking tokens could not be read, and still writes the rates', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'site-rates-'));
    try {
      const path = join(folder, 'rates.json');
      const calls: string[] = [];
      const hasui = { coinType: HASUI, baseCoinType: SUI, rate: 1.05, apr: 0.025 } as TokenRate;
      // With the exchange rate the loops' swaps are quoted.
      await publishSiteRates(path, snapshot([hasui]), fixedQuoter(1, Infinity, calls));
      expect(calls.length).toBeGreaterThan(0);
      const kept = JSON.parse(readFileSync(path, 'utf8')).swaps;
      expect(kept.length).toBeGreaterThan(0);

      calls.length = 0;
      const later = { ...snapshot([]), takenAtMs: 1_800_000_000_000 + SWAP_REFRESH_MS + 1 };
      const { rates, problems } = await publishSiteRates(path, later, fixedQuoter(1, Infinity, calls));
      // The stablecoin swaps are still needed and due for a refresh: only the missing rates hold
      // them back (a yield dollar among them would be quoted without its exchange rate).
      expect(swapsNeeded(rates).length).toBeGreaterThan(0);
      expect(calls).toEqual([]);
      expect(problems).toContain('swap quotes not refreshed: no staking token exchange rates in this snapshot');
      expect(rates.coins.map((coin) => coin.symbol).sort()).toEqual(['SUI', 'USDC', 'USDT', 'haSUI']);
      // The quotes from before are kept, not replaced by ones at the wrong price.
      expect(rates.swaps!.length).toBeGreaterThan(0);
      for (const swap of rates.swaps!) expect(kept).toContainEqual(swap);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
