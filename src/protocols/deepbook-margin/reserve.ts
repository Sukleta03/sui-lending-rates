import { aprToApyPerSecond } from '../../math/rates.ts';
import { MAX_PRICE_AGE_MS, MS_PER_YEAR } from '../../math/time.ts';
import type { PairMode, RateModel, ReserveSnapshot } from '../../model.ts';
import { DEEPBOOK_MAIN_MARKET_LABEL } from './constants.ts';

/** A margin pool as stored: amounts in the coin's smallest units, rates times 10^9. */
export interface DeepbookPoolRaw {
  id: string;
  coinType: string;
  vault: bigint;
  totalSupply: bigint;
  totalBorrow: bigint;
  supplyShares: bigint;
  borrowShares: bigint;
  lastUpdateMs: number;
  supplyCap: bigint;
  maxUtilization: number;
  spread: number;
  rates: { base: number; baseSlope: number; optimal: number; excessSlope: number };
  /** Withdrawals: a bucket of `capacity` coins refilled by `refillPerMs` a millisecond. */
  withdrawLimit: { available: bigint; capacity: bigint; refillPerMs: bigint; lastUpdateMs: number; enabled: boolean };
  /** Spread taken and not yet withdrawn by the protocol and the maintainer. */
  feesHeld: bigint;
  /** Supplier positions. */
  suppliers: number;
}

/** The terms of one DeepBook pool open to margin, between its two margin pools. */
export interface DeepbookPairRaw {
  deepbookPoolId: string;
  baseMarginPoolId: string;
  quoteMarginPoolId: string;
  minBorrowRiskRatio: number;
  liquidationRiskRatio: number;
  userLiquidationReward: number;
  poolLiquidationReward: number;
  enabled: boolean;
}

export interface DeepbookPriceRaw {
  usd: number;
  emaUsd: number;
  timestampMs: number;
}

/** The pool's kinked borrow rate at a utilization (`protocol_config::interest_rate`). */
export function deepbookBorrowRate(rates: DeepbookPoolRaw['rates'], utilization: number): number {
  if (utilization < rates.optimal) return rates.base + utilization * rates.baseSlope;
  return rates.base + rates.optimal * rates.baseSlope + (utilization - rates.optimal) * rates.excessSlope;
}

function deepbookRateModel(pool: DeepbookPoolRaw): RateModel {
  const at = (utilization: number) => ({ utilization, borrowApr: deepbookBorrowRate(pool.rates, utilization) });
  return { points: [at(0), at(pool.rates.optimal), at(1)], reserveFactor: pool.spread };
}

export function deepbookReserveToSnapshot(
  pool: DeepbookPoolRaw,
  registryId: string,
  context: { nowMs: number; decimals: number; price: DeepbookPriceRaw | undefined },
): ReserveSnapshot {
  const scale = 10 ** context.decimals;
  const coins = (units: bigint | number) => Number(units) / scale;
  const stored = { supply: Number(pool.totalSupply), borrow: Number(pool.totalBorrow) };
  const utilizationThen = stored.supply > 0 ? Math.min(1, stored.borrow / stored.supply) : 0;
  // Interest since the pool's last update, as the next update will add it: simple, by milliseconds
  // of a 365-day year, the spread kept out of what suppliers get.
  const elapsedMs = Math.max(0, context.nowMs - pool.lastUpdateMs);
  const interest = stored.borrow * deepbookBorrowRate(pool.rates, utilizationThen) * (elapsedMs / MS_PER_YEAR);
  const supplied = coins(stored.supply + interest * (1 - pool.spread));
  const borrowed = coins(stored.borrow + interest);
  const utilization = supplied > 0 ? Math.min(1, borrowed / supplied) : 0;
  const borrowApr = deepbookBorrowRate(pool.rates, utilization);
  const supplyApr = borrowApr * utilization * (1 - pool.spread);
  const available = coins(pool.vault);

  const limit = pool.withdrawLimit;
  const refilled = limit.available + limit.refillPerMs * BigInt(Math.max(0, context.nowMs - limit.lastUpdateMs));
  const withdrawable = refilled < limit.capacity ? refilled : limit.capacity;
  const supplyCap = coins(pool.supplyCap);
  const price = context.price;
  const priceUsd = price === undefined ? 0 : price.usd;

  return {
    protocol: 'deepbook-margin',
    marketId: registryId,
    marketLabel: DEEPBOOK_MAIN_MARKET_LABEL,
    coinType: pool.coinType,
    priceUsd,
    // For dollar values only: the protocol itself takes a price no older than 70 s.
    priceTrusted: price !== undefined && price.usd > 0 && context.nowMs - price.timestampMs <= MAX_PRICE_AGE_MS,
    priceUpdatedAtMs: price?.timestampMs ?? 0,
    priceSmoothedUsd: price?.emaUsd ?? null,
    borrowed,
    available,
    supplied,
    utilization,
    borrowApr,
    supplyApr,
    borrowApy: aprToApyPerSecond(borrowApr),
    supplyApy: aprToApyPerSecond(supplyApr),
    rateModel: deepbookRateModel(pool),
    borrowIndex: pool.borrowShares > 0n ? borrowed / coins(pool.borrowShares) : 1,
    supplyIndex: pool.supplyShares > 0n ? supplied / coins(pool.supplyShares) : 1,
    supplyRewards: [],
    borrowRewards: [],
    supplyRewardApr: 0,
    borrowRewardApr: 0,
    depositCapacity: Math.max(0, supplyCap - supplied),
    // Loans stop at the pool's utilization ceiling and the cash it holds.
    borrowCapacity: Math.max(0, Math.min(available, supplied * pool.maxUtilization - borrowed)),
    supplyCap,
    borrowCap: null,
    supplyCapUsd: null,
    borrowCapUsd: null,
    // Withdrawals only: a bucket refilled at a steady rate, full again after `capacity / refill`.
    outflowLimit: limit.enabled ? coins(limit.capacity) : null,
    outflowUsed: limit.enabled ? coins(limit.capacity - withdrawable) : null,
    outflowWindowSeconds: limit.enabled && limit.refillPerMs > 0n ? Math.round(Number(limit.capacity / limit.refillPerMs) / 1000) : null,
    // A deposit into a margin pool backs nothing: margin collateral sits with the trader.
    openLtv: 0,
    liquidationThreshold: 0,
    liquidationBonus: 0,
    liquidationPenalty: 0,
    collateralDeposited: null,
    collateralCap: null,
    collateralEarnsInterest: false,
    borrowWeight: 1,
    borrowFee: 0,
    flashLoanFee: null,
    protocolFees: coins(pool.feesHeld),
    supplierCount: pool.suppliers,
    borrowerCount: null,
    isolated: false,
    stateUpdatedAtMs: pool.lastUpdateMs,
  };
}

/**
 * Each DeepBook pool open to margin gives two pairs: either coin as collateral, the other as the
 * debt. Terms are risk ratios (assets over debt), so the loan-to-value is their inverse.
 */
export function deepbookPairModes(pairs: DeepbookPairRaw[], pools: DeepbookPoolRaw[], registryId: string): PairMode[] {
  const coinOf = new Map(pools.map((pool) => [pool.id, pool.coinType]));
  return pairs.flatMap((pair) => {
    const base = coinOf.get(pair.baseMarginPoolId);
    const quote = coinOf.get(pair.quoteMarginPoolId);
    if (base === undefined || quote === undefined) return [];
    const mode = (collateralCoinType: string, debtCoinType: string): PairMode => ({
      protocol: 'deepbook-margin',
      marketId: registryId,
      modeId: `${pair.deepbookPoolId}|${debtCoinType === quote ? 'quote' : 'base'}`,
      collateralCoinType,
      debtCoinType,
      openLtv: 1 / pair.minBorrowRiskRatio,
      liquidationThreshold: 1 / pair.liquidationRiskRatio,
      liquidationBonus: pair.userLiquidationReward + pair.poolLiquidationReward,
      liquidationPenalty: pair.userLiquidationReward + pair.poolLiquidationReward,
      active: pair.enabled,
    });
    return [mode(base, quote), mode(quote, base)];
  });
}

/**
 * A pool DeepBook itself cannot use: the registry names no price feed for its coin, no pair lends
 * from it and nothing is borrowed (USDSUI since 2026-12: 154 coins supplied, 0%). It has no price
 * here either; that is how it is, not a failure to report. Its reserve is still stored.
 */
export function deepbookPoolUnusable(pool: DeepbookPoolRaw, feeds: Map<string, string>, pairs: DeepbookPairRaw[]): boolean {
  const inPair = pairs.some((pair) => pair.baseMarginPoolId === pool.id || pair.quoteMarginPoolId === pool.id);
  return !feeds.has(pool.coinType) && !inPair && pool.totalBorrow === 0n;
}
