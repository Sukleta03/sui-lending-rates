import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canonicalCoinType } from '../src/chain/coin-type.ts';
import { limitedClient } from '../src/chain/limited.ts';
import type { SuiGrpcClient } from '../src/chain/client.ts';
import { MAX_PRICE_AGE_MS } from '../src/math/time.ts';
import {
  parseCurrentAssetAttached,
  parseCurrentAssetField,
  parseCurrentAssetRegistryField,
  parseCurrentBaseTokenField,
  parseCurrentCloseFactor,
  parseCurrentEmodeAttached,
  parseCurrentEmodeRefField,
  parseCurrentGroupBorrowField,
  parseCurrentGroupField,
  parseCurrentLeverageMarketField,
  parseCurrentPriceField,
  parseCurrentReserveField,
  parseCurrentRewardManagerField,
} from '../src/protocols/current/parse.ts';
import type { TypeIndex } from '../src/chain/history.ts';
import { currentMarketRef } from '../src/protocols/current/discovery.ts';
import { readCurrent } from '../src/protocols/current/reader.ts';
import {
  currentEmissionsAt,
  currentGroupKey,
  currentLimiterUsed,
  currentLiquidationTerms,
  currentMarketSnapshots,
  currentPairModes,
  currentRateModel,
  currentSnapshots,
  priceInDollars,
  type CurrentMarketRaw,
  type CurrentPriceRaw,
} from '../src/protocols/current/reserve.ts';

const SUI = canonicalCoinType('0x2::sui::SUI');
const USDC = canonicalCoinType('0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC');
const WAD = 10n ** 18n;
const MARKET_ID = '0x41f3d76aee8b20e53f7d0d395fdc09e241e683c7bc5d0f69674b545ee42549df';

/**
 * The SUI and USDC entries of Current's main market as the node rendered them on 2026-12-10:
 * reserves, assets with their attached config, e-mode groups 0 and 8, reward tables and prices.
 */
function fixture(): Record<string, any> {
  return JSON.parse(readFileSync(new URL('./fixtures/current-sample.json', import.meta.url), 'utf8'));
}

function market(json = fixture()): CurrentMarketRaw {
  const assets = json.assets.map((field: unknown, i: number) => {
    const ref = parseCurrentAssetField(field);
    return { coinType: ref.coinType, interestModel: ref.interestModel, ...parseCurrentAssetAttached(json.assetFields[i]) };
  });
  const groups = json.groups.map((group: any) => {
    const ref = parseCurrentGroupField(group.field);
    return {
      groupId: ref.groupId,
      baseToken: ref.baseToken,
      assets: group.refs.map((field: unknown, i: number) => parseCurrentEmodeAttached(parseCurrentEmodeRefField(field).coinType, group.terms[i])),
      borrowed: new Map(group.borrowed.map((field: unknown) => {
        const entry = parseCurrentGroupBorrowField(field);
        return [canonicalCoinType(entry.coinType), entry.amount];
      })),
    };
  });
  return {
    market: { id: MARKET_ID, label: 'MainMarket' },
    reserves: json.reserves.map((field: unknown) => parseCurrentReserveField(field)),
    assets,
    groups,
    depositRewards: json.depositRewards.map((field: unknown) => parseCurrentRewardManagerField(field)),
    borrowRewards: json.borrowRewards.map((field: unknown) => parseCurrentRewardManagerField(field)),
    obligationCount: 54_606,
    circuitBreak: false,
  };
}

function prices(json = fixture()): Map<number, Map<string, CurrentPriceRaw>> {
  const usd = new Map<string, CurrentPriceRaw>(
    json.prices.map((field: unknown) => {
      const price = parseCurrentPriceField(field);
      return [canonicalCoinType(price.coinType), price];
    }),
  );
  return new Map([[0, usd]]);
}

const DECIMALS = new Map([
  [SUI, 9],
  [USDC, 6],
]);

/** Group 8 as the leverage app opens it to anyone. */
const OPEN = new Set([currentGroupKey(MARKET_ID, 8)]);

function snapshots(nowMs = fixture().takenAtMs as number, raw = market()) {
  return currentSnapshots([raw], { nowMs, prices: prices(), decimals: DECIMALS, openGroups: OPEN });
}

describe('current parsing', () => {
  it('reads a reserve: debt and protocol share are Decimals, cash is plain coin units', () => {
    const usdc = parseCurrentReserveField(fixture().reserves[1]);
    expect(canonicalCoinType(usdc.coinType)).toBe(USDC);
    expect(usdc.cash).toBe(13_459_419_889_583n);
    expect(usdc.debt / WAD).toBe(27_443_418_262_194n);
    expect(usdc.indexUpdatedS).toBe(1_796_902_747);
  });

  it('reads the asset config and pause switches attached to an asset', () => {
    const json = fixture();
    const usdc = parseCurrentAssetAttached(json.assetFields[1]);
    expect(usdc.config?.maxDepositAmount).toBe(70_000_000_000_000n);
    expect(usdc.config?.repayFeeRate).toBe(WAD / 5n);
    expect(usdc).toMatchObject({ depositPaused: false, borrowPaused: false, withdrawPaused: false });
    // A switch that is not attached is off; a config that is missing is null.
    expect(parseCurrentAssetAttached([])).toEqual({ config: null, depositPaused: false, borrowPaused: false, withdrawPaused: false });
  });

  it("reads a group's coins and their terms", () => {
    const raw = market();
    const group0 = raw.groups.find((group) => group.groupId === 0)!;
    const sui = group0.assets.find((asset) => canonicalCoinType(asset.coinType) === SUI)!;
    expect(sui.collateralFactor).toBe((WAD * 6n) / 10n);
    expect(sui.liquidationFactor).toBe((WAD * 69n) / 100n);
    expect(sui.borrowWeight).toBe((WAD * 125n) / 100n);
    expect(sui.withdrawLimiter?.segments.length).toBe(24);
    expect(group0.baseToken).toBe(0);
  });

  it('reads base tokens and prices of the oracle', () => {
    const json = fixture();
    expect(json.baseTokens.map((field: unknown) => parseCurrentBaseTokenField(field).baseToken).sort()).toEqual([0, 1]);
    const usdc = parseCurrentPriceField(json.prices[0]);
    expect(usdc.spot).toBe(999_862_990n);
    expect(usdc.spotUpdatedS).toBe(1_796_902_743);
  });

  it('names a market by its marker type', () => {
    const type = `0xfe1d8929d13b00aaecd7642dec1c6d41cab82882a1b139efa46bf61dfd6380bf::market::Market<0xfe1d8929d13b00aaecd7642dec1c6d41cab82882a1b139efa46bf61dfd6380bf::market_type::MainMarket>`;
    expect(currentMarketRef({ address: MARKET_ID, type })).toEqual({ id: MARKET_ID, label: 'MainMarket' });
  });
});

describe('current reserves', () => {
  it('turns the per-second curve into yearly borrow rates at its kinks', () => {
    const model = currentRateModel(market().assets[1]!.interestModel, WAD / 5n);
    expect(model.points.map((point) => point.utilization)).toEqual([0, 0.8, 0.9, 1]);
    expect(model.points.map((point) => point.borrowApr)).toEqual([0.005, 0.05, 0.1, 0.2].map((apr) => expect.closeTo(apr, 6)));
    expect(model.reserveFactor).toBeCloseTo(0.2, 12);
  });

  it('counts utilization the way the contract does: debt over cash plus debt less the protocol share', () => {
    const usdc = snapshots().reserves.find((reserve) => reserve.coinType === USDC)!;
    expect(usdc.borrowed).toBeCloseTo(27_443_418.26, 2);
    expect(usdc.available).toBeCloseTo(13_459_419.89 - 19_088.93, 1);
    expect(usdc.supplied).toBeCloseTo(40_883_749.22, 1);
    expect(usdc.utilization).toBeCloseTo(0.671255, 5);
    expect(usdc.borrowApr).toBeCloseTo(0.042758, 5);
    // Suppliers get the interest less the 20% the protocol keeps.
    expect(usdc.supplyApr).toBeCloseTo(usdc.borrowApr * usdc.utilization * 0.8, 10);
    expect(usdc.protocolFees).toBeCloseTo(19_088.93, 1);
    expect(usdc.supplyIndex).toBeCloseTo(40_883_749.22 / 40_305_308.687, 6);
  });

  it('takes collateral terms, borrow weight and flash loan fee from the default group', () => {
    const sui = snapshots().reserves.find((reserve) => reserve.coinType === SUI)!;
    expect(sui.openLtv).toBeCloseTo(0.6, 12);
    expect(sui.liquidationThreshold).toBeCloseTo(0.69, 12);
    expect(sui.borrowWeight).toBeCloseTo(1.25, 12);
    expect(sui.flashLoanFee).toBeCloseTo(0.0001, 12);
    // Liquidators seize 10% over the debt; the protocol keeps 2% of what is seized.
    expect(sui.liquidationPenalty).toBeCloseTo(0.1, 12);
    expect(sui.liquidationBonus).toBeCloseTo(1.1 * 0.98 - 1, 12);
    // A market whose configuration was not read says nothing about what one liquidation takes.
    expect(sui).not.toHaveProperty('liquidationTakes');
  });

  it("reads the share of a debt one liquidation may repay from the market's configuration", () => {
    const closeFactor = parseCurrentCloseFactor({ name: { dummy_field: false }, value: { close_factor: { value: '200000000000000000' }, close_factor_bypass_min_value: '5' } });
    expect(closeFactor).toBe(WAD / 5n);
    const sui = snapshots(undefined, { ...market(), closeFactor }).reserves.find((reserve) => reserve.coinType === SUI)!;
    expect(sui.liquidationTakes).toEqual({ share: 0.2, of: 'debt' });
  });

  it('values rewards against the deposits that share them', () => {
    const usdc = snapshots().reserves.find((reserve) => reserve.coinType === USDC)!;
    expect(usdc.supplyRewards).toHaveLength(1);
    const [stream] = usdc.supplyRewards;
    expect(stream!.coinType).toBe(SUI);
    expect(stream!.line).toBe(`current|${MARKET_ID}|${USDC}|supply|${SUI}`);
    // 87,110 SUI over a week, at $0.595, shared by about $40.9M of deposits.
    expect(stream!.apr).toBeCloseTo(0.0661, 3);
    expect(usdc.borrowRewards).toEqual([]);
  });

  it('distrusts a price older than a day and leaves it out of reward values', () => {
    const later = fixture().takenAtMs + MAX_PRICE_AGE_MS + 3_600_000;
    const usdc = snapshots(later).reserves.find((reserve) => reserve.coinType === USDC)!;
    expect(usdc.priceTrusted).toBe(false);
    expect(snapshots().reserves.every((reserve) => reserve.priceTrusted)).toBe(true);
  });

  it('closes deposits and loans while the market is stopped', () => {
    const stopped = { ...market(), circuitBreak: true };
    for (const reserve of snapshots(undefined, stopped).reserves) {
      expect(reserve.depositCapacity).toBe(0);
      expect(reserve.borrowCapacity).toBe(0);
    }
  });

  it('caps loans by the idle coins, the debt caps and the rolling loan limit', () => {
    const usdc = snapshots().reserves.find((reserve) => reserve.coinType === USDC)!;
    expect(usdc.borrowCapacity).toBeLessThanOrEqual(usdc.available);
    expect(usdc.borrowCapacity).toBeLessThanOrEqual(18_000_000 - 5_847_104.76);
    expect(usdc.depositCapacity).toBeCloseTo(70_000_000 - usdc.supplied, 1);
  });

  it('reports a reserve whose decimals are unknown and keeps the others', () => {
    const result = currentSnapshots([market()], { nowMs: fixture().takenAtMs, prices: prices(), openGroups: OPEN, decimals: new Map([[SUI, 9]]) });
    expect(result.reserves.map((reserve) => reserve.coinType)).toEqual([SUI]);
    expect(result.problems).toEqual([expect.stringContaining('coin decimals unknown')]);
  });

  it('keeps market-wide facts: the positions ever opened', () => {
    expect(currentMarketSnapshots([market()])).toEqual([
      expect.objectContaining({ protocol: 'current', marketLabel: 'MainMarket', accountCount: 54_606, badDebtUsd: null }),
    ]);
  });
});

describe('current e-mode pairs', () => {
  const pairModes = (markets: CurrentMarketRaw[], openGroups = OPEN) => currentPairModes(markets, { nowMs: fixture().takenAtMs, decimals: DECIMALS, openGroups });

  it('lists pairs of the other groups only, collateral that counts against debt that can be borrowed', () => {
    const modes = pairModes([market()]);
    // Group 8 takes SUI as collateral (USDC is no collateral there) and lends USDC (SUI cannot be borrowed there).
    expect(modes).toEqual([
      expect.objectContaining({ modeId: '8', collateralCoinType: SUI, debtCoinType: USDC, openLtv: expect.closeTo(0.8, 12), liquidationThreshold: expect.closeTo(0.85, 12), active: true, loopOnly: true }),
    ]);
    expect(modes[0]!.liquidationBonus).toBeCloseTo(1.06 * 0.98 - 1, 12);
    expect(modes[0]!.liquidationPenalty).toBeCloseTo(0.06, 12);
  });

  it('marks a pair inactive while the debt coin cannot be borrowed or the collateral coin deposited', () => {
    const assetOf = (raw: ReturnType<typeof market>, coinType: string) =>
      raw.assets.find((asset) => canonicalCoinType(asset.coinType) === coinType)!;
    const debtPaused = market();
    assetOf(debtPaused, USDC).borrowPaused = true;
    expect(pairModes([debtPaused])[0]!.active).toBe(false);
    const collateralPaused = market();
    assetOf(collateralPaused, SUI).depositPaused = true;
    expect(pairModes([collateralPaused])[0]!.active).toBe(false);
    // Pauses of the other side do not close the pair.
    const otherSides = market();
    assetOf(otherSides, USDC).depositPaused = true;
    assetOf(otherSides, SUI).borrowPaused = true;
    expect(pairModes([otherSides])[0]!.active).toBe(true);
  });

  it('keeps a group that only approved addresses may enter, switched off', () => {
    expect(pairModes([market()], new Set())).toEqual([expect.objectContaining({ modeId: '8', active: false })]);
    expect(pairModes([market()], new Set([currentGroupKey('0xother', 8)]))[0]!.active).toBe(false);
  });

  it('takes no deposits in a coin that only a restricted group knows', () => {
    const raw = market();
    const group0 = raw.groups.find((group) => group.groupId === 0)!;
    group0.assets = group0.assets.filter((asset) => canonicalCoinType(asset.coinType) !== SUI);
    const capacity = (openGroups: Set<string>) =>
      currentSnapshots([raw], { nowMs: fixture().takenAtMs, prices: prices(), decimals: DECIMALS, openGroups }).reserves.find((reserve) => reserve.coinType === SUI)!.depositCapacity;
    expect(capacity(OPEN)).toBeGreaterThan(0);
    expect(capacity(new Set())).toBe(0);
  });

  it('lends no more in a group than its own debt cap leaves', () => {
    const raw = market();
    const group8 = raw.groups.find((group) => group.groupId === 8)!;
    const usdc = group8.assets.find((asset) => canonicalCoinType(asset.coinType) === USDC)!;
    usdc.borrowLimiter = null;
    usdc.maxBorrowAmount = 5_000n * 10n ** 6n;
    group8.borrowed.set(USDC, 2_000n * 10n ** 6n * WAD);
    expect(pairModes([raw])[0]!.borrowCapacity).toBeCloseTo(3_000, 6);
  });

  it('reads which groups the leverage app opens to anyone', () => {
    const entry = { id: '0x1', name: { emode_group: 7, lending_market: MARKET_ID }, value: true };
    expect(parseCurrentLeverageMarketField(entry)).toEqual({ marketId: MARKET_ID, groupId: 7, open: true });
  });

  it('folds the borrow weight of the debt coin into the LTVs', () => {
    const raw = market();
    const group8 = raw.groups.find((group) => group.groupId === 8)!;
    const usdc = group8.assets.find((asset) => canonicalCoinType(asset.coinType) === USDC)!;
    usdc.borrowWeight = 2n * WAD;
    expect(pairModes([raw])[0]!.openLtv).toBeCloseTo(0.4, 12);
  });
});

describe('current prices kept in SUI', () => {
  const HASUI = canonicalCoinType('0xbde4ba4c2e274a60ce15c1cfff9e5c42e41654ac8b6d906a57efa4bd3c29f47d::hasui::HASUI');
  const DAY_S = 86_400;
  const nowS = 1_797_900_000;
  const price = (coinType: string, spot: bigint, ageS: number): CurrentPriceRaw => ({ coinType, spot, ema: spot, spotUpdatedS: nowS - ageS });
  /** SUI at $0.5568; haSUI at 1.085384 SUI, with the dollar entry nobody updates any more. */
  const tables = (rateAgeS: number) =>
    new Map([
      [0, new Map([[SUI, price(SUI, 556_800_000n, 60)], [HASUI, price(HASUI, 729_000_000n, 127 * DAY_S)]])],
      [1, new Map([[HASUI, price(HASUI, 1_085_384_000n, rateAgeS)]])],
    ]);

  it("values the coin at its rate in SUI times SUI's own price, not at the leftover dollar entry", () => {
    const read = tables(49 * 3_600);
    priceInDollars(read, new Set([HASUI]), nowS * 1000);
    // The rate may be days old; SUI's price dates the result.
    expect(read.get(0)!.get(HASUI)).toMatchObject({ spot: 604_341_811n, spotUpdatedS: nowS - 60 });
  });

  it('dates the price by a rate older than a week, and drops it when there is no rate', () => {
    const old = tables(8 * DAY_S);
    priceInDollars(old, new Set([HASUI]), nowS * 1000);
    expect(old.get(0)!.get(HASUI)!.spotUpdatedS).toBe(nowS - 8 * DAY_S);
    const none = tables(60);
    none.get(1)!.clear();
    priceInDollars(none, new Set([HASUI]), nowS * 1000);
    expect(none.get(0)!.has(HASUI)).toBe(false);
  });

  it('reads the base token a coin is priced in', () => {
    expect(parseCurrentAssetRegistryField({ id: '0x1', name: HASUI, value: { base_token_id: 1 } })).toEqual({ coinType: HASUI, baseToken: 1 });
  });
});

describe('current limits and rewards history', () => {
  it('counts what left within the rolling window of segments', () => {
    const limiter = {
      limit: 1_000n,
      segmentS: 3_600,
      segments: [
        { index: 100, value: 10n },
        { index: 99, value: 20n },
        { index: 77, value: 400n },
        { index: 76, value: 800n },
      ],
    };
    // At segment 100 with four slices, segments 97 to 100 count.
    expect(currentLimiterUsed(limiter, 100 * 3_600 + 5)).toBe(30n);
    expect(currentLimiterUsed(limiter, 78 * 3_600)).toBe(1_230n);
  });

  it('gives no bonus to a coin that cannot be seized', () => {
    expect(currentLiquidationTerms(0n, WAD / 50n)).toEqual({ penalty: 0, bonus: expect.closeTo(-0.02, 12) });
    const raw = market();
    const group0 = raw.groups.find((group) => group.groupId === 0)!;
    group0.assets.find((asset) => canonicalCoinType(asset.coinType) === USDC)!.collateralFactor = 0n;
    const usdc = snapshots(undefined, raw).reserves.find((reserve) => reserve.coinType === USDC)!;
    expect(usdc).toMatchObject({ openLtv: 0, liquidationBonus: 0, liquidationPenalty: 0 });
  });

  it("gives each line's emission at a past moment", () => {
    const raw = market();
    const managers = raw.depositRewards.map((manager) => ({ marketId: MARKET_ID, side: 'supply' as const, manager }));
    const lines = currentEmissionsAt(managers, 1_795_000_000_000);
    expect(lines.get(`current|${MARKET_ID}|${USDC}|supply|${SUI}`)).toBeCloseTo((115_040e9 / 1_209_600_000) * 31_536_000_000, -3);
    expect(currentEmissionsAt(managers, 1_700_000_000_000).size).toBe(0);
  });
});

describe('current markets found by type', () => {
  it('finds them again for a day two hours before the kept finding, as history reads walk days backwards', async () => {
    let queries = 0;
    const index: TypeIndex = {
      async objectsOfType(type) {
        queries++;
        return type.endsWith('::x_oracle::XOracle') ? [{ address: '0x0rac1e', type, json: {} }] : [];
      },
    };
    // The oracle cannot be read: the pass stops right after finding the markets.
    const node = { getObjects: async () => ({ objects: [new Error('oracle unreadable')] }) } as unknown as SuiGrpcClient;
    const at = 1_800_000_000_000;
    await expect(readCurrent(node, at, async () => new Map(), index)).rejects.toThrow('oracle unreadable');
    await expect(readCurrent(node, at - 2 * 3_600_000, async () => new Map(), index)).rejects.toThrow('oracle unreadable');
    expect(queries).toBe(6);
  });
});

describe('limited client', () => {
  it('runs at most the given number of requests at once and retries ones turned away for the rate limit', async () => {
    let running = 0;
    let most = 0;
    let calls = 0;
    const node = {
      async getObjects() {
        running++;
        most = Math.max(most, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running--;
        // The first call is turned away once.
        if (++calls === 1) throw Object.assign(new Error(''), { code: 'RESOURCE_EXHAUSTED' });
        return { objects: [] };
      },
    } as unknown as SuiGrpcClient;
    const client = limitedClient(node, 2, [1]);
    await Promise.all(Array.from({ length: 6 }, () => client.getObjects({ objectIds: [] })));
    expect(most).toBe(2);
    expect(calls).toBe(7);
  });
});
