import { canonicalCoinType } from '../../chain/coin-type.ts';
import { describeError } from '../../chain/errors.ts';
import { aprToApyPerSecond } from '../../math/rates.ts';
import { MAX_PRICE_AGE_MS } from '../../math/time.ts';
import type { PairMode, RateModel, ReserveSnapshot } from '../../model.ts';
import { FLUID_EXCHANGE_PRICE_SCALE, FLUID_MAIN_MARKET_LABEL, FLUID_PRICE_DECIMALS, FLUID_RATE_SCALE, FLUID_RISK_SCALE } from './constants.ts';

/**
 * Fluid on Sui, as its bytecode works (the Move source is not public): a liquidity layer holds
 * every coin and lends it to vaults, each a pair of one collateral coin and one debt coin; an
 * fToken supplies a coin to the layer for depositors. Amounts with interest are stored divided
 * by an exchange price that grows with interest; interest-free amounts are stored as they are.
 */

/** Rate curve of a coin: V1 with one kink, V2 with two. Rates in hundredths of a percent a year. */
export type FluidRateDataRaw =
  | { version: 1; kink: number; atZero: number; atKink: number; atMax: number }
  | { version: 2; kink1: number; kink2: number; atZero: number; atKink1: number; atKink2: number; atMax: number };

/** A holder's (an fToken's or a vault's) supply in the layer and how fast it may leave. */
export interface FluidSupplyPositionRaw {
  holder: string;
  /** Stored amount: with interest when `withInterest`, else coin units. */
  amount: bigint;
  withInterest: boolean;
  /** Share of the amount that may leave per `expandDurationS`, hundredths of a percent. */
  expandPercent: number;
  expandDurationS: number;
  /** The amount may not fall below this; it lowers over time as the limit expands. */
  withdrawalLimit: bigint;
  lastUpdateS: number;
  withdrawPaused: boolean;
}

/** A holder's (a vault's) debt in the layer and its ceiling, which rises over time with the debt. */
export interface FluidBorrowPositionRaw {
  holder: string;
  amount: bigint;
  withInterest: boolean;
  expandPercent: number;
  expandDurationS: number;
  baseDebtCeiling: bigint;
  maxDebtCeiling: bigint;
  debtCeiling: bigint;
  lastUpdateS: number;
  borrowPaused: boolean;
}

export interface FluidReserveRaw {
  id: string;
  coinType: string;
  /** Coins held, in coin units. */
  cash: bigint;
  /** Borrow rate set at the last update, hundredths of a percent a year. */
  borrowRate: number;
  /** Share of interest the protocol keeps, hundredths of a percent. */
  fee: number;
  lastUpdateS: number;
  supplyExchangePrice: bigint;
  borrowExchangePrice: bigint;
  supplyWithInterest: bigint;
  supplyInterestFree: bigint;
  borrowWithInterest: bigint;
  borrowInterestFree: bigint;
  paused: { supply: boolean; borrow: boolean; withdraw: boolean; payback: boolean };
  rateData: FluidRateDataRaw | null;
  supplyPositions: FluidSupplyPositionRaw[];
  borrowPositions: FluidBorrowPositionRaw[];
}

/** A vault: one collateral coin, one debt coin, its risk terms and its rate offsets. */
export interface FluidVaultRaw {
  id: string;
  vaultId: string;
  collateralCoinType: string;
  debtCoinType: string;
  /** Tenths of a percent (730 = 73%). */
  collateralFactor: number;
  liquidationThreshold: number;
  liquidationMaxLimit: number;
  /** Hundredths of a percent (600 = 6%). */
  liquidationPenalty: number;
  /** Added to the layer's rates, hundredths of a percent a year (may be negative). */
  supplyRateOffset: number;
  borrowRateOffset: number;
  oracleId: string;
}

/** A RedStone price: US dollars times 10^8, as of `timestampMs`. */
export interface FluidPriceRaw {
  feed: string;
  value: bigint;
  timestampMs: number;
}

export interface FluidLayout {
  registryId: string;
  /** Pauses of the whole layer. */
  paused: { supply: boolean; borrow: boolean; withdraw: boolean };
}

/** Stored amount to coin units: interest-bearing amounts are times the exchange price. */
function fluidAmount(stored: bigint, withInterest: boolean, exchangePrice: bigint): bigint {
  return withInterest ? (stored * exchangePrice) / FLUID_EXCHANGE_PRICE_SCALE : stored;
}

function fluidRateModel(data: FluidRateDataRaw, fee: number): RateModel {
  const apr = (rate: number) => rate / FLUID_RATE_SCALE;
  const at = (utilization: number, rate: number) => ({ utilization: utilization / FLUID_RATE_SCALE, borrowApr: apr(rate) });
  const points =
    data.version === 1
      ? [at(0, data.atZero), at(data.kink, data.atKink), at(FLUID_RATE_SCALE, data.atMax)]
      : [at(0, data.atZero), at(data.kink1, data.atKink1), at(data.kink2, data.atKink2), at(FLUID_RATE_SCALE, data.atMax)];
  return { points, reserveFactor: fee / FLUID_RATE_SCALE };
}

/**
 * Coin units the holder may withdraw at `nowS`: the amount above its withdrawal limit, which
 * lowers linearly by `expandPercent` of the amount per `expandDurationS`, down to the amount less
 * that share. A limit of 0 (an amount under the base limit) lets everything go.
 */
export function fluidWithdrawable(position: FluidSupplyPositionRaw, exchangePrice: bigint, nowS: number): { now: bigint; most: bigint } {
  const expansion = (position.amount * BigInt(position.expandPercent)) / BigInt(FLUID_RATE_SCALE);
  const toCoins = (stored: bigint) => fluidAmount(stored, position.withInterest, exchangePrice);
  if (position.withdrawalLimit === 0n) return { now: toCoins(position.amount), most: toCoins(position.amount) };
  const elapsed = BigInt(Math.max(0, nowS - position.lastUpdateS));
  const duration = BigInt(Math.max(1, position.expandDurationS));
  const lowered = position.withdrawalLimit - (expansion * elapsed) / duration;
  const floor = position.amount - expansion;
  const limit = lowered > floor ? lowered : floor;
  const room = position.amount > limit ? position.amount - limit : 0n;
  return { now: toCoins(room), most: toCoins(expansion) };
}

/**
 * Coin units the holder may still borrow at `nowS`: its debt ceiling rises by `expandPercent` of
 * the debt per `expandDurationS`, up to the debt plus that share, never under the base ceiling
 * nor over the max ceiling.
 */
export function fluidBorrowable(position: FluidBorrowPositionRaw, exchangePrice: bigint, nowS: number): bigint {
  const expansion = (position.amount * BigInt(position.expandPercent)) / BigInt(FLUID_RATE_SCALE);
  const elapsed = BigInt(Math.max(0, nowS - position.lastUpdateS));
  const duration = BigInt(Math.max(1, position.expandDurationS));
  let ceiling = position.debtCeiling + (expansion * elapsed) / duration;
  if (ceiling > position.amount + expansion) ceiling = position.amount + expansion;
  if (ceiling < position.baseDebtCeiling) ceiling = position.baseDebtCeiling;
  if (ceiling > position.maxDebtCeiling) ceiling = position.maxDebtCeiling;
  const room = ceiling > position.amount ? ceiling - position.amount : 0n;
  return fluidAmount(room, position.withInterest, exchangePrice);
}

export interface FluidPrice {
  usd: number;
  trusted: boolean;
  updatedAtMs: number;
}

function fluidPricing(price: FluidPriceRaw | undefined, nowMs: number): FluidPrice {
  if (price === undefined) return { usd: 0, trusted: false, updatedAtMs: 0 };
  return {
    usd: Number(price.value) / 10 ** FLUID_PRICE_DECIMALS,
    trusted: price.value > 0n && nowMs - price.timestampMs <= MAX_PRICE_AGE_MS,
    updatedAtMs: price.timestampMs,
  };
}

/** A liquidator takes the whole penalty: the vault keeps no part of the seized collateral. */
export function fluidPairModes(vaults: FluidVaultRaw[], reserves: FluidReserveRaw[], layout: FluidLayout): PairMode[] {
  return vaults.map((vault) => {
    const debt = reserves.find((reserve) => canonicalCoinType(reserve.coinType) === canonicalCoinType(vault.debtCoinType));
    return {
      protocol: 'fluid',
      marketId: layout.registryId,
      modeId: vault.vaultId,
      collateralCoinType: canonicalCoinType(vault.collateralCoinType),
      debtCoinType: canonicalCoinType(vault.debtCoinType),
      openLtv: vault.collateralFactor / FLUID_RISK_SCALE,
      liquidationThreshold: vault.liquidationThreshold / FLUID_RISK_SCALE,
      liquidationBonus: vault.liquidationPenalty / FLUID_RATE_SCALE,
      liquidationPenalty: vault.liquidationPenalty / FLUID_RATE_SCALE,
      active: !layout.paused.borrow && debt !== undefined && !debt.paused.borrow,
    };
  });
}

/**
 * One snapshot per coin of the layer. Collateral terms live in the vaults (see the pairs), so a
 * coin's own LTV is 0; it can be borrowed only through a vault that lends it, within the vaults'
 * debt ceilings and the idle coins.
 */
export function fluidSnapshots(
  reserves: FluidReserveRaw[],
  vaults: FluidVaultRaw[],
  layout: FluidLayout,
  context: { nowMs: number; prices: Map<string, FluidPriceRaw>; decimals: Map<string, number> },
): { reserves: ReserveSnapshot[]; problems: string[] } {
  const snapshots: ReserveSnapshot[] = [];
  const problems: string[] = [];
  for (const vault of vaults) {
    if (vault.supplyRateOffset !== 0 || vault.borrowRateOffset !== 0) {
      problems.push(`fluid vault ${vault.vaultId}: its rates differ from the layer's by an offset that is not shown`);
    }
  }
  for (const raw of reserves) {
    try {
      snapshots.push(fluidReserveToSnapshot(raw, layout, context));
    } catch (error) {
      problems.push(`fluid reserve ${raw.coinType}: ${describeError(error)}`);
    }
  }
  return { reserves: snapshots, problems };
}

function fluidReserveToSnapshot(
  raw: FluidReserveRaw,
  layout: FluidLayout,
  context: { nowMs: number; prices: Map<string, FluidPriceRaw>; decimals: Map<string, number> },
): ReserveSnapshot {
  const coinType = canonicalCoinType(raw.coinType);
  const decimals = context.decimals.get(coinType);
  if (decimals === undefined) throw new Error('coin decimals unknown');
  if (raw.rateData === null) throw new Error('no rate curve');
  const scale = 10 ** decimals;
  const coins = (units: bigint) => Number(units) / scale;
  const nowS = Math.floor(context.nowMs / 1000);
  const price = fluidPricing(context.prices.get(coinType), context.nowMs);

  const suppliedWithInterest = fluidAmount(raw.supplyWithInterest, true, raw.supplyExchangePrice);
  const borrowedWithInterest = fluidAmount(raw.borrowWithInterest, true, raw.borrowExchangePrice);
  const supplied = coins(suppliedWithInterest + raw.supplyInterestFree);
  const borrowed = coins(borrowedWithInterest + raw.borrowInterestFree);
  const available = coins(raw.cash);
  const utilization = supplied > 0 ? borrowed / supplied : 0;

  // The rate set at the last update is the one interest grows at until the next one. Suppliers
  // with interest share what borrowers with interest pay, less the protocol's fee.
  const borrowApr = raw.borrowRate / FLUID_RATE_SCALE;
  const bearing = suppliedWithInterest > 0n ? Number(borrowedWithInterest) / Number(suppliedWithInterest) : 0;
  const supplyApr = borrowApr * bearing * (1 - raw.fee / FLUID_RATE_SCALE);

  const borrowPaused = layout.paused.borrow || raw.paused.borrow;
  const ceilings = raw.borrowPositions.reduce(
    (sum, position) => sum + (position.borrowPaused ? 0n : fluidBorrowable(position, raw.borrowExchangePrice, nowS)),
    0n,
  );
  const borrowCapacity = borrowPaused ? 0 : Math.min(available, coins(ceilings));

  const withdrawPaused = layout.paused.withdraw || raw.paused.withdraw;
  let outflowNow = 0n;
  let outflowMost = 0n;
  let windowS = 0;
  for (const position of raw.supplyPositions) {
    const room = fluidWithdrawable(position, raw.supplyExchangePrice, nowS);
    if (!position.withdrawPaused) outflowNow += room.now;
    outflowMost += room.most;
    windowS = Math.max(windowS, position.expandDurationS);
  }
  const outflowLimit = raw.supplyPositions.length === 0 ? null : coins(outflowMost);
  // Each holder's room is counted alone; together they cannot take more than the idle coins.
  const outflowFree = Math.min(coins(outflowNow), available);
  const outflowUsed = outflowLimit === null ? null : withdrawPaused ? outflowLimit : Math.max(0, outflowLimit - outflowFree);

  return {
    protocol: 'fluid',
    marketId: layout.registryId,
    marketLabel: FLUID_MAIN_MARKET_LABEL,
    coinType,
    priceUsd: price.usd,
    priceTrusted: price.trusted,
    priceUpdatedAtMs: price.updatedAtMs,
    priceSmoothedUsd: null,
    borrowed,
    available,
    supplied,
    utilization,
    borrowApr,
    supplyApr,
    borrowApy: aprToApyPerSecond(borrowApr),
    supplyApy: aprToApyPerSecond(supplyApr),
    rateModel: fluidRateModel(raw.rateData, raw.fee),
    borrowIndex: Number(raw.borrowExchangePrice) / Number(FLUID_EXCHANGE_PRICE_SCALE),
    supplyIndex: Number(raw.supplyExchangePrice) / Number(FLUID_EXCHANGE_PRICE_SCALE),
    // Fluid's rewards on Sui are paid off the chain: Merkl's are added after the read (src/rewards/merkl.ts).
    supplyRewards: [],
    borrowRewards: [],
    supplyRewardApr: 0,
    borrowRewardApr: 0,
    depositCapacity: layout.paused.supply || raw.paused.supply ? 0 : null,
    borrowCapacity,
    supplyCap: null,
    borrowCap: null,
    supplyCapUsd: null,
    borrowCapUsd: null,
    outflowLimit,
    outflowUsed,
    outflowWindowSeconds: outflowLimit === null ? null : windowS,
    openLtv: 0,
    liquidationThreshold: 0,
    liquidationBonus: 0,
    liquidationPenalty: 0,
    collateralDeposited: null,
    collateralCap: null,
    collateralEarnsInterest: true,
    borrowWeight: 1,
    borrowFee: 0,
    flashLoanFee: null,
    // What the layer holds and is owed beyond what it owes suppliers.
    protocolFees: Math.max(0, available + borrowed - supplied),
    supplierCount: null,
    borrowerCount: null,
    isolated: false,
    stateUpdatedAtMs: raw.lastUpdateS * 1000,
  };
}
