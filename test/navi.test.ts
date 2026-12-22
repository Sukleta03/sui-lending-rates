import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canonicalCoinType } from '../src/chain/coin-type.ts';
import { MAX_PRICE_AGE_MS, MS_PER_YEAR } from '../src/math/time.ts';
import { RAY } from '../src/protocols/navi/constants.ts';
import {
  parseNaviCompositeField,
  parseNaviEmodePairField,
  parseNaviIncentive,
  parseNaviPriceField,
  parseNaviReserveField,
} from '../src/protocols/navi/parse.ts';
import {
  composeNaviPrices,
  naviMarketSnapshot,
  naviPairModes,
  naviRateModel,
  naviSnapshots,
  type NaviReserveRaw,
  type NaviState,
} from '../src/protocols/navi/reserve.ts';
import type { SuiGrpcClient } from '../src/chain/client.ts';
import type { TypeIndex } from '../src/chain/history.ts';
import { primeMarkets } from '../src/protocols/navi/discovery.ts';
import { NAVI_INCENTIVE_QUIET_MS, naviIncentiveStale } from '../src/protocols/navi/reader.ts';

const SUI = canonicalCoinType('0x2::sui::SUI');
const VSUI = canonicalCoinType('0x549e8b69270defbfafd4f94e17ec44cdbdd99820b33bda2278dea3b9a32d3f55::cert::CERT');
const USDC = canonicalCoinType('0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC');

/** SUI, vSUI and USDC reserves with their prices and reward rules, captured from mainnet on 2026-12-08. */
function fixture(): Record<string, any> {
  return JSON.parse(readFileSync(new URL('./fixtures/navi-sample.json', import.meta.url), 'utf8'));
}

function state(json = fixture()): NaviState {
  return {
    storageId: '0xstorage',
    reserves: json.reserves.map((field: unknown) => parseNaviReserveField(field)),
    prices: json.prices.map((field: unknown) => parseNaviPriceField(field)),
    ...parseNaviIncentive(json.incentive),
  };
}

const NOW = fixture().capturedAtMs as number;
/** vSUI, the only reward coin in the fixture, has 9 decimals. */
const DECIMALS = new Map([[VSUI, 9]]);

function snapshots(navi = state(), decimals: ReadonlyMap<string, number> = DECIMALS, nowMs = NOW) {
  const byCoin = new Map(naviSnapshots(navi, decimals, nowMs).map((snapshot) => [snapshot.coinType, snapshot]));
  return { sui: byCoin.get(SUI)!, vsui: byCoin.get(VSUI)!, usdc: byCoin.get(USDC)! };
}

describe('parsing', () => {
  it('reads a reserve field', () => {
    const sui = state().reserves[0]!;
    expect(sui.assetId).toBe(0);
    expect(sui.oracleId).toBe(0);
    expect(sui.coinType).toBe(SUI.slice(2));
    expect(sui.isIsolated).toBe(false);
    expect(sui.scaledSupply).toBe(20_792_109_195_002_495n);
    expect(sui.scaledBorrow).toBe(14_317_691_057_371_387n);
    expect(sui.supplyIndex).toBe(1_101_687_813_564_879_899_983_809_454n);
    expect(sui.borrowIndex).toBe(1_251_581_903_273_472_151_810_940_526n);
    expect(sui.supplyCapCeiling).toBe(55_000_000n * 10n ** 9n * RAY);
    expect(sui.borrowCapCeiling).toBe((RAY * 96n) / 100n);
    expect(sui.ltv).toBe((RAY * 75n) / 100n);
    expect(sui.liquidationThreshold).toBe((RAY * 80n) / 100n);
    expect(sui.liquidationBonus).toBe(RAY / 10n);
    expect(sui.liquidationRatio).toBe((RAY * 35n) / 100n);
    expect(sui.baseRate).toBe(RAY / 100n);
    expect(sui.multiplier).toBe(RAY / 50n);
    expect(sui.jumpRateMultiplier).toBe(RAY);
    expect(sui.optimalUtilization).toBe((RAY * 9n) / 10n);
    expect(sui.reserveFactor).toBe(RAY / 5n);
    expect(sui.lastUpdateTimestampMs).toBe(1_796_768_472_186);
  });

  it('reads a price field', () => {
    expect(state().prices[0]).toEqual({ oracleId: 0, value: 589_656_790n, decimal: 9, timestampMs: 1_796_768_530_745 });
  });

  it('reads the borrow fee and the supply and borrow rules', () => {
    const { borrowFeeBps, rules } = parseNaviIncentive(fixture().incentive);
    expect(borrowFeeBps).toBe(30n);
    expect(rules.filter((rule) => rule.assetId === 0)).toEqual([
      { assetId: 0, side: 'supply', enabled: true, rewardCoinType: VSUI.slice(2), ratePerMs: 2_383_721_891_534_391_534_391_534_391_534n },
      { assetId: 0, side: 'borrow', enabled: true, rewardCoinType: VSUI.slice(2), ratePerMs: 8_187_433_862_433_862_433_862_433_862_434n },
    ]);
  });

  it('takes the newest settlement of any rule as the time the incentive object was last used', () => {
    const json = fixture();
    const pools = json.incentive.pools.contents;
    for (const pool of pools) for (const rule of pool.value.rules.contents) rule.value.last_update_at = '1000';
    pools[pools.length - 1].value.rules.contents[0].value.last_update_at = '5000';
    expect(parseNaviIncentive(json.incentive).updatedAtMs).toBe(5000);
    for (const pool of pools) for (const rule of pool.value.rules.contents) delete rule.value.last_update_at;
    expect(parseNaviIncentive(json.incentive).updatedAtMs).toBeNull();
  });

  it('drops the rewards of an incentive object nobody has settled for days, as NAVI may have left it', () => {
    const now = 10 * 86_400_000;
    expect(naviIncentiveStale(now - NAVI_INCENTIVE_QUIET_MS, now)).toBeNull();
    expect(naviIncentiveStale(null, now)).toBeNull();
    expect(naviIncentiveStale(now - NAVI_INCENTIVE_QUIET_MS - 1, now)).toMatch(/not settled for 3 days.*rewards not counted/);
  });

  it('times the paying rules apart: a rate-0 or disabled rule on a quiet asset does not make the object stale', () => {
    const json = fixture();
    const pools = json.incentive.pools.contents;
    const rule = (pool: number, index: number) => pools[pool].value.rules.contents[index].value;
    for (const pool of pools) for (const r of pool.value.rules.contents) r.value.last_update_at = '1000';
    // The fixture's rate-0 rules (pool 0 rule 0, pool 2 rule 1) are settled last: they move only
    // the any-rule time, which still breaks ties between duplicate objects.
    rule(0, 0).last_update_at = '9000';
    rule(2, 1).last_update_at = '8000';
    expect(parseNaviIncentive(json.incentive)).toMatchObject({ updatedAtMs: 9000, payingUpdatedAtMs: 1000 });
    // A disabled rule does not pay either.
    rule(1, 0).enable = false;
    rule(1, 0).last_update_at = '7000';
    expect(parseNaviIncentive(json.incentive).payingUpdatedAtMs).toBe(1000);
    // A fresh paying rule keeps the object current.
    rule(1, 1).last_update_at = '6000';
    expect(parseNaviIncentive(json.incentive).payingUpdatedAtMs).toBe(6000);
  });

  it('records no paying settlement for an object whose only rule pays nothing, as PRIME_1 in December 2026', () => {
    const json = fixture();
    const pools = json.incentive.pools.contents;
    json.incentive.pools.contents = [{ ...pools[0], value: { ...pools[0].value, rules: { contents: [pools[0].value.rules.contents[0]] } } }];
    json.incentive.pools.contents[0].value.rules.contents[0].value.last_update_at = '1796378875173';
    const incentive = parseNaviIncentive(json.incentive);
    expect(incentive).toMatchObject({ updatedAtMs: 1796378875173, payingUpdatedAtMs: null });
    expect(naviIncentiveStale(incentive.payingUpdatedAtMs, Date.UTC(2026, 11, 12))).toBeNull();
  });

  it('ignores rule options other than supply and borrow', () => {
    const json = fixture();
    for (const pool of json.incentive.pools.contents) {
      for (const rule of pool.value.rules.contents) rule.value.option = 2;
    }
    expect(parseNaviIncentive(json.incentive).rules).toEqual([]);
  });

  it('names the path of a missing field', () => {
    const json = fixture();
    delete json.reserves[0].value.borrow_rate_factors.multiplier;
    expect(() => parseNaviReserveField(json.reserves[0])).toThrow(/reserve\.value\.borrow_rate_factors\.multiplier/);
    delete json.incentive.pools.contents[0].value.rules.contents[1].value.rate;
    expect(() => parseNaviIncentive(json.incentive)).toThrow(
      /incentive\.pools\.contents\[0\]\.value\.rules\.contents\[1\]\.value\.rate/,
    );
  });
});

describe('naviSnapshots on real data', () => {
  it('grows stored balances by their indexes', () => {
    const { sui, usdc } = snapshots();
    expect(sui.supplied).toBeCloseTo(20_792_109.195002495 * 1.10168781356488, 2);
    expect(sui.borrowed).toBeCloseTo(14_317_691.057371387 * 1.251581903273472, 2);
    expect(sui.available).toBeCloseTo(sui.supplied - sui.borrowed, 6);
    // USDC has 6 decimals on-chain, but NAVI keeps its balances in 9 like every other asset.
    expect(usdc.supplied).toBeCloseTo(14_988_606.62863003 * 1.147903742994797, 2);
    expect(usdc.borrowed).toBeCloseTo(12_607_850.171254479 * 1.26086551401393, 2);
  });

  it('reproduces the rates the protocol stored, below and above the kink', () => {
    const { sui, usdc } = snapshots();
    // The protocol rounds in fixed point, so the match is to about eight decimal places.
    // SUI sits at 78% utilization, below the 90% kink.
    expect(sui.utilization).toBeCloseTo(0.7823, 4);
    expect(sui.borrowApr).toBeCloseTo(0.025646065591807936, 8);
    expect(sui.supplyApr).toBeCloseTo(0.016050400976849423, 8);
    // USDC sits at 92%, on the steep part of the curve.
    expect(usdc.utilization).toBeCloseTo(0.9239, 4);
    expect(usdc.borrowApr).toBeCloseTo(0.18600406367304118, 8);
    expect(usdc.supplyApr).toBeCloseTo(0.1374850548358682, 8);
  });

  it('reads prices from the oracle table by oracle id', () => {
    const { sui, usdc } = snapshots();
    expect(sui.priceUsd).toBe(0.58965679);
    expect(sui.priceTrusted).toBe(true);
    expect(sui.priceUpdatedAtMs).toBe(1_796_768_530_745);
    expect(usdc.priceUsd).toBe(0.999859);
  });

  it('derives capacities from the supply cap and the borrow share cap', () => {
    const { sui } = snapshots();
    expect(sui.depositCapacity).toBeCloseTo(55_000_000 - sui.supplied, 3);
    // Debt may reach 96% of supply, which binds before the idle liquidity does.
    expect(sui.borrowCapacity).toBeCloseTo(0.96 * sui.supplied - sui.borrowed, 3);
  });

  it('converts risk parameters and the borrow fee', () => {
    const { sui, usdc } = snapshots();
    expect(sui.openLtv).toBe(0.75);
    expect(sui.liquidationThreshold).toBe(0.8);
    expect(sui.liquidationBonus).toBe(0.1);
    expect(usdc.liquidationThreshold).toBe(0.85);
    expect(sui.borrowWeight).toBe(1);
    expect(sui.borrowFee).toBe(0.003);
    expect(sui.isolated).toBe(false);
    expect(sui.protocol).toBe('navi');
    expect(sui.marketId).toBe('0xstorage');
    expect(sui.marketLabel).toBe('MAIN');
    expect(sui.stateUpdatedAtMs).toBe(1_796_768_472_186);
  });

  it('uses an asset’s own borrow fee where NAVI sets one', () => {
    // On 2026-12-09 SUI (asset 0) and WBTC (asset 32) had a fee of 0 against the general 30.
    const { sui, usdc } = snapshots({ ...state(), assetBorrowFeeBps: new Map([[0, 0n]]) });
    expect(sui.borrowFee).toBe(0);
    expect(usdc.borrowFee).toBe(0.003);
  });

  it('values reward rules against the whole supply or the whole debt', () => {
    const { sui, usdc, vsui } = snapshots();
    const vsuiPrice = 0.59065944;
    // The rate is raw vSUI units per millisecond; vSUI has 9 decimals.
    const perYear = (rawPerMs: number) => (rawPerMs * MS_PER_YEAR) / 1e9;
    const suiSupply = (perYear(2_383.721891534391) * vsuiPrice) / (sui.supplied * 0.58965679);
    const suiBorrow = (perYear(8_187.433862433862) * vsuiPrice) / (sui.borrowed * 0.58965679);
    const usdcBorrow = (perYear(21_784.763558201058) * vsuiPrice) / (usdc.borrowed * 0.999859);

    // NAVI rules have no schedule or budget, only a rate.
    expect(sui.supplyRewards).toEqual([
      {
        coinType: VSUI,
        apr: expect.any(Number),
        startsAtMs: null,
        endsAtMs: null,
        emissionRawPerYear: expect.closeTo(2_383.721891534391 * MS_PER_YEAR, -3),
        budgetRaw: null,
        // Asset 0's supply rules paying vSUI, whichever rule pays now.
        line: `navi|0|supply|${VSUI}`,
      },
    ]);
    expect(sui.supplyRewardApr).toBeCloseTo(suiSupply, 10);
    expect(sui.borrowRewardApr).toBeCloseTo(suiBorrow, 10);
    expect(usdc.borrowRewardApr).toBeCloseTo(usdcBorrow, 10);
    // Sanity: these are fractions of a percent to a few percent.
    expect(sui.supplyRewardApr).toBeCloseTo(0.0033, 4);
    expect(sui.borrowRewardApr).toBeCloseTo(0.0144, 4);
    expect(usdc.borrowRewardApr).toBeCloseTo(0.0255, 4);
    // Rules with a zero rate are not listed: USDC supply, and the NAVX rule on vSUI.
    expect(usdc.supplyRewards).toEqual([]);
    expect(vsui.supplyRewards).toHaveLength(1);
  });

  it('lists a reward without an APR when the reward coin decimals are unknown', () => {
    const { sui } = snapshots(state(), new Map());
    expect(sui.supplyRewards).toMatchObject([{ coinType: VSUI, apr: null, endsAtMs: null }]);
    // The emission is in raw units, so it is known without the decimals.
    expect(sui.supplyRewards[0]!.emissionRawPerYear).toBeGreaterThan(0);
    expect(sui.supplyRewardApr).toBe(0);
  });

  it('skips disabled rules', () => {
    const navi = state();
    for (const rule of navi.rules) rule.enabled = false;
    const { sui } = snapshots(navi);
    expect(sui.supplyRewards).toEqual([]);
    expect(sui.borrowRewards).toEqual([]);
  });

  it('stops trusting a price after a day and stops valuing rewards paid in that coin', () => {
    const aDayLater = NOW + MAX_PRICE_AGE_MS + 60_000;
    const { sui, vsui } = snapshots(state(), DECIMALS, aDayLater);
    expect(sui.priceTrusted).toBe(false);
    expect(vsui.priceTrusted).toBe(false);
    expect(sui.priceUsd).toBe(0.58965679);
    expect(sui.supplyRewards[0]!.apr).toBeNull();
  });

  it('does not value rewards against the positions of a reserve whose own price is old', () => {
    const navi = state();
    const sui = navi.prices.find((price) => price.oracleId === 0)!;
    sui.timestampMs = NOW - MAX_PRICE_AGE_MS - 60_000;
    const { sui: stale, vsui } = snapshots(navi);
    // The reward coin's own price is still fresh: only the reserve's side is unvalued.
    expect(vsui.priceTrusted).toBe(true);
    expect(snapshots().sui.supplyRewards[0]!.apr).toBeGreaterThan(0);
    expect(stale.priceTrusted).toBe(false);
    expect(stale.supplyRewards[0]!.apr).toBeNull();
  });

  it('prices a composite staking token as its feed times its redemption rate', () => {
    expect(parseNaviCompositeField({ name: 5, value: 200 })).toEqual({ oracleId: 5, ratioId: 200 });
    const navi = state();
    navi.prices = composeNaviPrices(
      [...navi.prices, { oracleId: 200, value: 1_074_000_000n, decimal: 9, timestampMs: NOW - 120_000 }],
      new Map([[5, 200]]),
    );
    const { sui, vsui } = snapshots(navi);
    // 0.59065944 SUI-like feed times 1.074 SUI per vSUI, cut to 9 decimals as on chain.
    expect(vsui.priceUsd).toBe(0.634368238);
    expect(vsui.priceTrusted).toBe(true);
    expect(vsui.priceUpdatedAtMs).toBe(NOW - 120_000);
    expect(sui.priceUsd).toBe(0.58965679);
  });

  it('leaves a composite token unpriced without its rate entry, and untrusted with an old one', () => {
    const missing = state();
    missing.prices = composeNaviPrices(missing.prices, new Map([[5, 200]]));
    expect(snapshots(missing).vsui.priceTrusted).toBe(false);
    expect(snapshots(missing).vsui.priceUsd).toBe(0);
    const old = state();
    old.prices = composeNaviPrices(
      [...old.prices, { oracleId: 200, value: 1_074_000_000n, decimal: 9, timestampMs: NOW - MAX_PRICE_AGE_MS - 60_000 }],
      new Map([[5, 200]]),
    );
    expect(snapshots(old).vsui.priceTrusted).toBe(false);
  });

  it('marks a reserve without an oracle entry as unpriced', () => {
    const navi = state();
    navi.prices = navi.prices.filter((price) => price.oracleId !== 0);
    const { sui } = snapshots(navi);
    expect(sui.priceUsd).toBe(0);
    expect(sui.priceTrusted).toBe(false);
    expect(sui.supplyRewards[0]!.apr).toBeNull();
  });
});

describe('naviRateModel', () => {
  function reserve(overrides: Partial<NaviReserveRaw>): NaviReserveRaw {
    return { ...state().reserves[0]!, ...overrides };
  }

  it('builds base, kink and full-utilization points', () => {
    // SUI: 1% base, +2% per unit of utilization up to 90%, then +100% per unit.
    const model = naviRateModel(reserve({}));
    expect(model.points).toHaveLength(3);
    expect(model.points[0]).toEqual({ utilization: 0, borrowApr: 0.01 });
    expect(model.points[1]!.utilization).toBe(0.9);
    expect(model.points[1]!.borrowApr).toBeCloseTo(0.028, 12);
    expect(model.points[2]!.utilization).toBe(1);
    expect(model.points[2]!.borrowApr).toBeCloseTo(0.128, 12);
    expect(model.reserveFactor).toBe(0.2);
  });

  it('drops the kink when it sits at an end of the range', () => {
    expect(naviRateModel(reserve({ optimalUtilization: RAY })).points.map((point) => point.utilization)).toEqual([0, 1]);
    expect(naviRateModel(reserve({ optimalUtilization: 0n })).points.map((point) => point.utilization)).toEqual([0, 1]);
  });
});

describe('extra reserve facts', () => {
  it('reports indexes, caps and how many accounts use the reserve', () => {
    const { sui } = snapshots();
    expect(sui.borrowIndex).toBeCloseTo(1.251581903273472, 12);
    expect(sui.supplyIndex).toBeCloseTo(1.1016878135648799, 12);
    expect(sui.supplyCap).toBe(55_000_000);
    // Debt may reach 96% of what is supplied.
    expect(sui.borrowCap).toBeCloseTo(sui.supplied * 0.96, 3);
    expect(sui.supplierCount).toBe(865_709);
    expect(sui.borrowerCount).toBe(88_369);
    expect(sui.liquidationPenalty).toBe(sui.liquidationBonus);
    expect(sui.liquidationTakes).toEqual({ share: 0.35, of: 'collateral' });
    // Not read: the treasury balance units are not verified.
    expect(sui.protocolFees).toBeNull();
    expect(sui.outflowLimit).toBeNull();
  });
});

describe('e-mode pairs', () => {
  const ray = (fraction: number) => String((RAY * BigInt(Math.round(fraction * 1000))) / 1000n);
  const side = (assetId: number, isCollateral: boolean, isDebt: boolean, ltv = 0.9, lt = 0.93, bonus = 0.05) => ({
    assetId,
    isCollateral,
    isDebt,
    ltv: ray(ltv),
    lt: ray(lt),
    liquidation_bonus: ray(bonus),
  });
  const idOf = (coinType: string) => state().reserves.find((reserve) => reserve.coinType === coinType.slice(2))!.assetId;

  it('reads a pair entry', () => {
    const pair = parseNaviEmodePairField({ name: '3', value: { assetA: side(5, true, false), assetB: side(0, false, true), isActive: true } });
    expect(pair).toEqual({
      modeId: '3',
      active: true,
      assetA: { assetId: 5, isCollateral: true, isDebt: false, ltv: (RAY * 9n) / 10n, liquidationThreshold: (RAY * 93n) / 100n, liquidationBonus: RAY / 20n },
      assetB: { assetId: 0, isCollateral: false, isDebt: true, ltv: (RAY * 9n) / 10n, liquidationThreshold: (RAY * 93n) / 100n, liquidationBonus: RAY / 20n },
    });
    expect(() => parseNaviEmodePairField({ name: '3', value: { assetA: side(5, true, false), isActive: true } })).toThrow(
      /emode\.value\.assetB/,
    );
  });

  it('turns a pair into terms for each allowed direction', () => {
    const navi = state();
    navi.emodePairs = [
      // vSUI backs SUI debt only.
      parseNaviEmodePairField({ name: '1', value: { assetA: side(idOf(VSUI), true, false), assetB: side(idOf(SUI), false, true), isActive: true } }),
      // SUI and USDC back each other, each side with its own terms; the mode is switched off.
      parseNaviEmodePairField({
        name: '2',
        value: { assetA: side(idOf(SUI), true, true, 0.8, 0.85, 0.04), assetB: side(idOf(USDC), true, true, 0.85, 0.87, 0.03), isActive: false },
      }),
      // An asset the market does not list.
      parseNaviEmodePairField({ name: '4', value: { assetA: side(999, true, true), assetB: side(idOf(SUI), true, true), isActive: true } }),
    ];
    const modes = naviPairModes(navi);
    expect(modes.map((mode) => [mode.modeId, mode.collateralCoinType, mode.debtCoinType, mode.active])).toEqual([
      ['1', VSUI, SUI, true],
      ['2', SUI, USDC, false],
      ['2', USDC, SUI, false],
    ]);
    expect(modes[0]).toMatchObject({ protocol: 'navi', marketId: '0xstorage' });
    expect(modes[0]!.openLtv).toBeCloseTo(0.9, 12);
    expect(modes[0]!.liquidationThreshold).toBeCloseTo(0.93, 12);
    expect(modes[0]!.liquidationBonus).toBeCloseTo(0.05, 12);
    expect(modes[0]!.liquidationPenalty).toBe(modes[0]!.liquidationBonus);
    // The collateral side carries the terms.
    expect(modes[1]!.openLtv).toBeCloseTo(0.8, 12);
    expect(modes[2]!.openLtv).toBeCloseTo(0.85, 12);
    expect(naviPairModes(state())).toEqual([]);
  });

  it('reports the account count as the market row', () => {
    expect(naviMarketSnapshot(state())).toEqual([]);
    expect(naviMarketSnapshot({ ...state(), accountCount: 1_000_356 })).toEqual([
      {
        protocol: 'navi',
        marketId: '0xstorage',
        marketLabel: 'MAIN',
        accountCount: 1_000_356,
        outflowLimitUsd: null,
        outflowUsedUsd: null,
        outflowWindowSeconds: null,
        badDebtUsd: null,
      },
    ]);
  });
});

describe('a NAVI Prime market', () => {
  const prime = (extra: Partial<NaviState> = {}): NaviState => ({ ...state(), storageId: '0xprime', marketLabel: 'PRIME_7', lineMarket: '0xprime', ...extra });

  it('labels its reserves and market by its number and names the market in its reward lines', () => {
    const { sui } = snapshots(prime());
    expect(sui.marketLabel).toBe('PRIME_7');
    expect(sui.marketId).toBe('0xprime');
    expect(sui.supplyRewards.map((stream) => stream.line)).toEqual([`navi|0xprime|0|supply|${VSUI}`]);
    expect(naviMarketSnapshot({ ...prime(), accountCount: 77 })[0]?.marketLabel).toBe('PRIME_7');
  });

  it("values a reward coin it does not hold by the main market's oracle id for it", () => {
    const full = state();
    const vsuiOracle = full.reserves.find((reserve) => canonicalCoinType(reserve.coinType) === VSUI)!.oracleId;
    const withoutVsui = full.reserves.filter((reserve) => canonicalCoinType(reserve.coinType) !== VSUI);
    const alone = snapshots(prime({ reserves: withoutVsui })).sui;
    expect(alone.supplyRewards[0]?.apr).toBeNull();
    const valued = snapshots(prime({ reserves: withoutVsui, rewardPriceOracles: new Map([[VSUI, vsuiOracle]]) })).sui;
    expect(valued.supplyRewards[0]?.apr).toBeCloseTo(snapshots().sui.supplyRewards[0]!.apr!, 12);
  });
});

describe('primeMarkets', () => {
  /** An incentive object whose only rule last settled at `atMs`; `null` gives one recording no time. */
  function incentiveJson(atMs: number | null): unknown {
    const rule = atMs === null ? { option: '9' } : { option: '9', last_update_at: String(atMs) };
    return { borrow_fee_rate: '0', pools: { contents: [{ key: '0', value: { asset: '0', rules: { contents: [{ key: 'r', value: rule }] } } }] } };
  }

  /**
   * Objects by address, each recording a market number under its key (or none), as the node and
   * the index would return them. Counts the index queries.
   */
  function chain(incentives: Array<{ address: string; number: number; atMs: number | null }>, storages: Array<{ address: string; number: number | null }>) {
    const fields = new Map<string, { keyType: string; json: unknown }>();
    for (const incentive of incentives) fields.set(incentive.address, { keyType: '0x1::incentive_v3::MARKET_ID_KEY', json: { value: String(incentive.number) } });
    for (const storage of storages) {
      if (storage.number !== null) fields.set(storage.address, { keyType: '0x1::storage::MARKET_KEY', json: { value: { market_id: String(storage.number) } } });
    }
    const client = {
      listDynamicFields: async ({ parentId }: { parentId: string }) => {
        const field = fields.get(parentId);
        return { dynamicFields: field === undefined ? [] : [{ fieldId: `${parentId}f`, name: { type: field.keyType } }], hasNextPage: false, cursor: null };
      },
      getObjects: async ({ objectIds }: { objectIds: string[] }) => ({ objects: objectIds.map((id) => ({ json: fields.get(id.slice(0, -1))!.json })) }),
    } as unknown as SuiGrpcClient;
    const index = {
      queries: 0,
      async objectsOfType(type: string) {
        this.queries++;
        return type.endsWith('::storage::Storage')
          ? storages.map((storage) => ({ address: storage.address, type, json: {} }))
          : incentives.map((incentive) => ({ address: incentive.address, type, json: incentiveJson(incentive.atMs) }));
      },
    } satisfies TypeIndex & { queries: number };
    return { client, index };
  }

  // The finding is kept for an hour across calls: each test runs a day apart.
  const DAY_MS = 86_400_000;

  it('does not keep a finding that left a storage out, and reports it again on the next pass', async () => {
    const { client, index } = chain([{ address: '0xi1', number: 1, atMs: null }], [
      { address: '0xs1', number: 1 },
      { address: '0xs2', number: null },
    ]);
    const first: string[] = [];
    const markets = await primeMarkets(client, index, NOW + 10 * DAY_MS, first);
    expect(markets.map((market) => market.label)).toEqual(['PRIME_1']);
    expect(first).toEqual(['navi storage 0xs2: no market number or incentive object, left out']);
    const second: string[] = [];
    await primeMarkets(client, index, NOW + 10 * DAY_MS + 60_000, second);
    expect(index.queries).toBe(4);
    expect(second).toEqual(first);
  });

  it('pairs a market with the incentive object settled last when two record its number, and says so on every pass', async () => {
    for (const order of [['0xi1', '0xi2'], ['0xi2', '0xi1']]) {
      const atMs = new Map([['0xi1', 9_000], ['0xi2', 5_000]]);
      const { client, index } = chain(
        order.map((address) => ({ address, number: 1, atMs: atMs.get(address)! })),
        [{ address: '0xs1', number: 1 }],
      );
      const at = NOW + (order[0] === '0xi1' ? 20 : 30) * DAY_MS;
      const first: string[] = [];
      expect((await primeMarkets(client, index, at, first))[0]!.incentiveId).toBe('0xi1');
      expect(first).toHaveLength(1);
      expect(first[0]).toMatch(/^navi market 1: incentive objects .* record the same market number, 0xi1 used$/);
      const second: string[] = [];
      expect((await primeMarkets(client, index, at + 60_000, second))[0]!.incentiveId).toBe('0xi1');
      expect(second).toEqual(first);
      expect(index.queries).toBe(2);
    }
  });

  it('takes the lower address when neither duplicate records a settlement time', async () => {
    const { client, index } = chain(
      [
        { address: '0xi3', number: 1, atMs: null },
        { address: '0xi9', number: 1, atMs: null },
      ],
      [{ address: '0xs1', number: 1 }],
    );
    const markets = await primeMarkets(client, index, NOW + 40 * DAY_MS, []);
    expect(markets[0]!.incentiveId).toBe('0xi3');
  });
});
