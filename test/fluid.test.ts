import { AbsentObjectError, type TypeIndex } from '../src/chain/history.ts';
import type { SuiGrpcClient } from '../src/chain/client.ts';
import { MAX_PRICE_AGE_MS } from '../src/math/time.ts';
import { readFluid } from '../src/protocols/fluid/reader.ts';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canonicalCoinType } from '../src/chain/coin-type.ts';
import {
  parseFluidBorrowPosition,
  parseFluidOracle,
  parseFluidPriceField,
  parseFluidRateData,
  parseFluidRegistry,
  parseFluidReserve,
  parseFluidSupplyPosition,
  parseFluidVault,
} from '../src/protocols/fluid/parse.ts';
import {
  fluidBorrowable,
  fluidPairModes,
  fluidSnapshots,
  fluidWithdrawable,
  type FluidBorrowPositionRaw,
  type FluidPriceRaw,
  type FluidReserveRaw,
  type FluidSupplyPositionRaw,
} from '../src/protocols/fluid/reserve.ts';

const LIQUIDITY = '0x03dbce0f4cbd6325ca81414cc63a82f35e32bb941610b9120fab0997bc70daa3';
const USDC = canonicalCoinType('0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC');
const HBTC = canonicalCoinType('0xd30fb3f8914efdbeb7b8e85fae1d65dc584b44a1281f66737b92bb9f03a59d06::btc::BTC');
const VAULT_TYPE = `0x937156ee38d5c0a9e061dedd549867aeee88c478fad7f3213b66ca4f95906743::vault_market::VaultMarket<${HBTC},${USDC}>`;
const PRICE = 10n ** 12n;

/**
 * Fluid's Sui objects as the node rendered them on 2026-12-10: the USDC and hBTC reserves with
 * their rate curves and positions, the hBTC/USDC vault, its oracle and RedStone's prices.
 */
function fixture(): Record<string, any> {
  return JSON.parse(readFileSync(new URL('./fixtures/fluid-sample.json', import.meta.url), 'utf8'));
}

function reserve(json: Record<string, any>, key: 'usdc' | 'btc', coinType: string): FluidReserveRaw {
  const { supplyTableId, borrowTableId, ...raw } = parseFluidReserve(json[key], `${LIQUIDITY}::reserve::TokenReserve<${coinType}>`);
  expect([supplyTableId, borrowTableId]).toEqual([json[key].supply_positions.id, json[key].borrow_positions.id]);
  return {
    ...raw,
    rateData: parseFluidRateData(json[`${key}Attached`]),
    supplyPositions: json[`${key}SupplyPositions`].map((field: unknown) => parseFluidSupplyPosition(field)),
    borrowPositions: json[`${key}BorrowPositions`].map((field: unknown) => parseFluidBorrowPosition(field)),
  };
}

function read(json = fixture(), nowMs: number = json.takenAtMs) {
  const reserves = [reserve(json, 'usdc', USDC), reserve(json, 'btc', HBTC)];
  const vaults = [parseFluidVault(json.vault, VAULT_TYPE)];
  const layout = parseFluidRegistry(json.registry, json.registry.id);
  const feeds = new Map<string, FluidPriceRaw>(json.adapterPrices.map((field: unknown) => {
    const price = parseFluidPriceField(field);
    return [price.feed, price];
  }));
  const prices = new Map([
    [USDC, feeds.get('USDC')!],
    [HBTC, feeds.get('BTC')!],
  ]);
  const decimals = new Map([
    [USDC, 6],
    [HBTC, 8],
  ]);
  return { reserves, vaults, layout, result: fluidSnapshots(reserves, vaults, layout, { nowMs, prices, decimals }) };
}

const usdcOf = (result: ReturnType<typeof read>['result']) => result.reserves.find((entry) => entry.coinType === USDC)!;

describe('fluid parsing', () => {
  it('reads a reserve, its curve and the positions in it', () => {
    const { reserves } = read();
    const [usdc, hbtc] = reserves;
    expect(canonicalCoinType(usdc!.coinType)).toBe(USDC);
    expect(usdc!.rateData).toEqual({ version: 1, kink: 9500, atZero: 0, atKink: 400, atMax: 1000 });
    expect(hbtc!.rateData).toEqual({ version: 2, kink1: 5000, kink2: 8000, atZero: 0, atKink1: 500, atKink2: 2000, atMax: 5000 });
    expect(usdc!.supplyPositions).toEqual([expect.objectContaining({ holder: fixture().ftoken.id, withInterest: true, expandPercent: 5000, expandDurationS: 21_600 })]);
    expect(usdc!.borrowPositions).toEqual([expect.objectContaining({ holder: fixture().vault.id, baseDebtCeiling: 8_000_000_000_000n, maxDebtCeiling: 40_000_000_000_000n })]);
    expect(hbtc!.borrowPositions).toEqual([]);
  });

  it('reads a vault: its coins, risk shares and rate offsets', () => {
    expect(parseFluidVault(fixture().vault, VAULT_TYPE)).toMatchObject({
      vaultId: '1',
      collateralCoinType: HBTC,
      debtCoinType: USDC,
      collateralFactor: 730,
      liquidationThreshold: 790,
      liquidationPenalty: 600,
      supplyRateOffset: 0,
      borrowRateOffset: 0,
    });
    const negative = { ...fixture().vault, borrow_rate_magnifier: { magnitude: 50, negative: true } };
    expect(parseFluidVault(negative, VAULT_TYPE).borrowRateOffset).toBe(-50);
  });

  it("names the vault oracle's RedStone feed and reads RedStone prices by feed name", () => {
    const json = fixture();
    expect(parseFluidOracle(json.oracle)).toEqual({ adapterId: json.adapter.id, feed: 'BTC' });
    expect(parseFluidOracle({ ...json.oracle, main: json.oracle.guard })).toBeNull();
    const feeds = json.adapterPrices.map((field: unknown) => parseFluidPriceField(field).feed);
    expect(feeds).toEqual(expect.arrayContaining(['USDC', 'BTC', 'SUI', 'LBTC_FUNDAMENTAL']));
  });
});

describe('fluid reserves', () => {
  it('turns stored amounts into coins with the exchange prices and pays suppliers the borrowers’ interest less the fee', () => {
    const usdc = usdcOf(read().result);
    expect(usdc.supplied).toBeCloseTo(17_545_923.33, 1);
    expect(usdc.borrowed).toBeCloseTo(8_282_730.71, 1);
    expect(usdc.available).toBeCloseTo(9_264_591.34, 1);
    // The contract stored 47.20% at its last update.
    expect(usdc.utilization).toBeCloseTo(0.4721, 4);
    expect(usdc.borrowApr).toBeCloseTo(0.0198, 12);
    expect(usdc.supplyApr).toBeCloseTo(0.0198 * usdc.utilization * 0.9, 10);
    expect(usdc.rateModel.points).toEqual([
      { utilization: 0, borrowApr: 0 },
      { utilization: 0.95, borrowApr: 0.04 },
      { utilization: 1, borrowApr: 0.1 },
    ]);
    expect(usdc.rateModel.reserveFactor).toBe(0.1);
    // What the layer holds and is owed beyond what it owes its suppliers.
    expect(usdc.protocolFees).toBeCloseTo(1_398.7, 0);
  });

  it("lets the vault borrow up to its debt ceiling as it has risen since the last update", () => {
    const usdc = usdcOf(read().result);
    // The ceiling rose for 178 s at 25% of the debt per six hours.
    expect(usdc.borrowCapacity).toBeCloseTo(52_335, -1);
    expect(usdc.depositCapacity).toBeNull();
  });

  it('lets half the fToken’s supply leave per six hours, all of which is free now', () => {
    const usdc = usdcOf(read().result);
    expect(usdc.outflowLimit).toBeCloseTo(8_772_961, -1);
    expect(usdc.outflowUsed).toBe(0);
    expect(usdc.outflowWindowSeconds).toBe(21_600);
  });

  it('counts no more free withdraw room than the coins the layer holds', () => {
    const json = fixture();
    // 1M USDC idle, below the 8.77M the holders' limits would let leave now.
    json.usdc.vault = String(1_000_000n * 10n ** 6n);
    const usdc = usdcOf(read(json).result);
    expect(usdc.available).toBe(1_000_000);
    expect(usdc.outflowLimit).toBeCloseTo(8_772_961, -1);
    expect(usdc.outflowUsed).toBeCloseTo(usdc.outflowLimit! - 1_000_000, 6);
  });

  it('gives hBTC no rate and no room to borrow: no vault lends it', () => {
    const hbtc = read().result.reserves.find((entry) => entry.coinType === HBTC)!;
    expect(hbtc).toMatchObject({ borrowed: 0, utilization: 0, borrowApr: 0, supplyApr: 0, borrowCapacity: 0, openLtv: 0, collateralEarnsInterest: true });
    expect(hbtc.supplied).toBeCloseTo(350.04, 2);
    expect(hbtc.priceUsd).toBeCloseTo(48_220.96, 2);
  });

  it('distrusts a price older than a day', () => {
    const later = fixture().takenAtMs + MAX_PRICE_AGE_MS + 1;
    expect(usdcOf(read(fixture(), later).result).priceTrusted).toBe(false);
    expect(read().result.reserves.every((entry) => entry.priceTrusted)).toBe(true);
  });

  it('closes deposits, loans and withdrawals the layer has paused', () => {
    const json = fixture();
    json.registry.pause = { supply: true, borrow: true, payback: false, withdraw: true };
    const { result, vaults, reserves, layout } = read(json);
    const usdc = usdcOf(result);
    expect([usdc.depositCapacity, usdc.borrowCapacity]).toEqual([0, 0]);
    expect(usdc.outflowUsed).toBe(usdc.outflowLimit);
    expect(fluidPairModes(vaults, reserves, layout)[0]!.active).toBe(false);
  });

  it('reports a vault whose rates are offset from the layer’s', () => {
    const json = fixture();
    json.vault.borrow_rate_magnifier = { magnitude: 100, negative: false };
    expect(read(json).result.problems).toEqual([expect.stringContaining('fluid vault 1')]);
  });
});

describe('fluid vault pairs', () => {
  it('lists each vault as a pair: LTVs in tenths of a percent, the whole penalty to the liquidator', () => {
    const { vaults, reserves, layout } = read();
    expect(fluidPairModes(vaults, reserves, layout)).toEqual([
      { protocol: 'fluid', marketId: layout.registryId, modeId: '1', collateralCoinType: HBTC, debtCoinType: USDC, openLtv: 0.73, liquidationThreshold: 0.79, liquidationBonus: 0.06, liquidationPenalty: 0.06, active: true },
    ]);
  });
});

describe('fluid limits', () => {
  const supply: FluidSupplyPositionRaw = {
    holder: '0x1',
    amount: 1_000_000n,
    withInterest: true,
    expandPercent: 2_000,
    expandDurationS: 1_000,
    withdrawalLimit: 1_000_000n,
    lastUpdateS: 0,
    withdrawPaused: false,
  };

  it('lowers the withdrawal limit linearly to the amount less the expand share', () => {
    expect(fluidWithdrawable(supply, PRICE, 0)).toEqual({ now: 0n, most: 200_000n });
    expect(fluidWithdrawable(supply, PRICE, 500).now).toBe(100_000n);
    expect(fluidWithdrawable(supply, PRICE, 5_000).now).toBe(200_000n);
    // Twice the price: twice the coins.
    expect(fluidWithdrawable(supply, 2n * PRICE, 5_000).now).toBe(400_000n);
    // Under the base limit the stored limit is 0: everything may leave.
    expect(fluidWithdrawable({ ...supply, withdrawalLimit: 0n }, PRICE, 0).now).toBe(1_000_000n);
  });

  const borrow: FluidBorrowPositionRaw = {
    holder: '0x2',
    amount: 1_000_000n,
    withInterest: true,
    expandPercent: 2_000,
    expandDurationS: 1_000,
    baseDebtCeiling: 500_000n,
    maxDebtCeiling: 1_150_000n,
    debtCeiling: 1_000_000n,
    lastUpdateS: 0,
    borrowPaused: false,
  };

  it('raises the debt ceiling with time up to the debt plus the expand share, within the base and max ceilings', () => {
    expect(fluidBorrowable(borrow, PRICE, 0)).toBe(0n);
    expect(fluidBorrowable(borrow, PRICE, 500)).toBe(100_000n);
    expect(fluidBorrowable(borrow, PRICE, 5_000)).toBe(150_000n);
    expect(fluidBorrowable({ ...borrow, maxDebtCeiling: 10_000_000n }, PRICE, 5_000)).toBe(200_000n);
    expect(fluidBorrowable({ ...borrow, amount: 100_000n, debtCeiling: 100_000n }, PRICE, 0)).toBe(400_000n);
  });
});

describe('fluid in the history', () => {
  it('lists nothing on a day before its registry existed, rather than failing the day', async () => {
    const index: TypeIndex = {
      async objectsOfType(type) {
        return type.endsWith('::registry::Registry') ? [{ address: '0xddeb', type, json: {} }] : [];
      },
    };
    const absent = new AbsentObjectError('object 0xddeb at checkpoint 300000000: the service returned no JSON content');
    const client = { getObjects: async () => ({ objects: [absent] }) } as unknown as SuiGrpcClient;
    const read = await readFluid(client, 1_780_000_000_000, async () => new Map(), index);
    expect(read.reserves).toEqual([]);
    expect(read.problems).toEqual([`fluid: no registry yet (${absent.message})`]);
  });

  it('finds its objects again for a day two hours before the kept finding, as history reads walk days backwards', async () => {
    let queries = 0;
    const index: TypeIndex = {
      async objectsOfType(type) {
        queries++;
        return type.endsWith('::registry::Registry') ? [{ address: '0xddeb', type, json: {} }] : [];
      },
    };
    const absent = new AbsentObjectError('object 0xddeb: the service returned no JSON content');
    const client = { getObjects: async () => ({ objects: [absent] }) } as unknown as SuiGrpcClient;
    const at = 1_700_000_000_000;
    await readFluid(client, at, async () => new Map(), index);
    await readFluid(client, at - 2 * 3_600_000, async () => new Map(), index);
    // Four object types per finding, found twice.
    expect(queries).toBe(8);
  });
});
