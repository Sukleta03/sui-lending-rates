import { canonicalCoinType } from '../../chain/coin-type.ts';
import { aprToApyPerSecond, ratesFor } from '../../math/rates.ts';
import { MAX_PRICE_AGE_MS, SECONDS_PER_YEAR } from '../../math/time.ts';
import type { ProtocolRead, RateModel, RatePoint, ReserveSnapshot } from '../../model.ts';
import { FP32_SCALE, SCALLOP_CLOSE_FACTOR, SCALLOP_MAIN_MARKET_LABEL, SCALLOP_PRICE_DECIMALS } from './constants.ts';

/**
 * Scallop's interest curve. Rates are per second, stored as `FixedPoint32` and multiplied by
 * `interestRateScale`; kinks and factors are `FixedPoint32` fractions.
 */
export interface ScallopInterestModelRaw {
  baseRatePerSec: bigint;
  midKink: bigint;
  rateOnMidKink: bigint;
  highKink: bigint;
  rateOnHighKink: bigint;
  maxRate: bigint;
  interestRateScale: bigint;
  /** The protocol's share of the interest borrowers pay. */
  revenueFactor: bigint;
  borrowWeight: bigint;
}

/** Collateral terms of a coin, all `FixedPoint32` fractions. */
export interface ScallopRiskModelRaw {
  collateralFactor: bigint;
  liquidationFactor: bigint;
  /** The liquidator's discount on seized collateral, and the protocol's cut on top of it. */
  liquidationDiscount: bigint;
  liquidationRevenueFactor: bigint;
  /** Most of this coin the market accepts as collateral, raw coin units. */
  maxCollateralAmount: bigint;
}

/**
 * Scallop's outflow limiter for one coin: outflow is counted in short segments and the limit
 * applies to the sum over one cycle (48 half-hour segments make a day).
 */
export interface ScallopLimiterRaw {
  /** Raw coin units per cycle. */
  outflowLimit: bigint;
  cycleDurationS: number;
  segmentDurationS: number;
  /** `index` is the segment number since the epoch: time / segment duration. */
  segments: Array<{ index: number; value: bigint }>;
}

/** Everything the market holds about one coin, gathered from its per-coin tables. */
export interface ScallopAssetRaw {
  /** As stored: no `0x` prefix. */
  coinType: string;
  /** Raw coin units. Suppliers are owed `cash + debt - revenue`. */
  cash: bigint;
  debt: bigint;
  revenue: bigint;
  /** Raw units of the deposit receipt coin in circulation. */
  marketCoinSupply: bigint;
  /** Growth of debt since the coin was listed, times 10^9. */
  borrowIndex: bigint;
  /** Collateral of this coin held by the market, raw coin units. It is not lent out. */
  collateralAmount: bigint;
  limiter: ScallopLimiterRaw | null;
  /** As stored; its unit is not established, only zero is understood. `null` when absent. */
  flashLoanFeeRaw: bigint | null;
  /** The per-second borrow rate the protocol last computed, same encoding as the model's rates. */
  storedRatePerSec: bigint;
  storedRateScale: bigint;
  lastUpdatedSecs: number;
  model: ScallopInterestModelRaw;
  /** `null` for coins that cannot be used as collateral. */
  risk: ScallopRiskModelRaw | null;
  /** Caps on total supply and total debt in raw coin units; `null` when none is set. */
  supplyLimit: bigint | null;
  borrowLimit: bigint | null;
  /** One-time fee on a new loan, `FixedPoint32` fraction. */
  borrowFee: bigint;
  isolated: boolean;
  /** Whether lending and borrowing of the coin are switched on, and its use as collateral. */
  lendingActive: boolean;
  collateralActive: boolean;
}

export interface ScallopPriceRaw {
  coinType: string;
  /** USD times 10^9. */
  value: bigint;
  lastUpdatedSecs: number;
}

export interface ScallopState {
  marketId: string;
  assets: ScallopAssetRaw[];
  prices: ScallopPriceRaw[];
}

/**
 * Snapshots for every Scallop coin. Amounts are stored in raw coin units, so `coinDecimals`
 * (by canonical coin type) is needed for each coin; one without known decimals is reported
 * and skipped.
 */
export function scallopSnapshots(
  state: ScallopState,
  coinDecimals: ReadonlyMap<string, number>,
  nowMs: number,
): ProtocolRead {
  const prices = new Map(state.prices.map((price) => [canonicalCoinType(price.coinType), price]));
  const reserves: ReserveSnapshot[] = [];
  const problems: string[] = [];

  for (const raw of state.assets) {
    const coinType = canonicalCoinType(raw.coinType);
    const decimals = coinDecimals.get(coinType);
    if (decimals === undefined) {
      problems.push(`scallop ${coinType}: coin decimals unknown, reserve skipped`);
      continue;
    }
    const unit = 10 ** decimals;
    const tokens = (amount: bigint) => Number(amount) / unit;

    const borrowed = tokens(raw.debt);
    // Revenue sits in the pool's cash but belongs to the protocol, not to suppliers.
    const available = Math.max(0, tokens(raw.cash - raw.revenue));
    const supplied = borrowed + available;

    const rateModel = scallopRateModel(raw.model);
    const rates = ratesFor(rateModel, { borrowed, available });
    const price = pricing(prices.get(coinType), nowMs);

    const depositRoom = raw.supplyLimit === null ? null : Math.max(0, tokens(raw.supplyLimit) - supplied);
    const borrowRoom =
      raw.borrowLimit === null ? available : Math.min(available, Math.max(0, tokens(raw.borrowLimit) - borrowed));
    const usableAsCollateral = raw.risk !== null && raw.collateralActive;

    reserves.push({
      protocol: 'scallop',
      marketId: state.marketId,
      marketLabel: SCALLOP_MAIN_MARKET_LABEL,
      coinType,
      priceUsd: price.usd,
      priceTrusted: price.trusted,
      priceUpdatedAtMs: price.updatedAtMs,
      priceSmoothedUsd: null,
      borrowed,
      available,
      supplied,
      utilization: rates.utilization,
      borrowApr: rates.borrowApr,
      supplyApr: rates.supplyApr,
      borrowApy: aprToApyPerSecond(rates.borrowApr),
      supplyApy: aprToApyPerSecond(rates.supplyApr),
      rateModel,
      borrowIndex: Number(raw.borrowIndex) / 1e9,
      // What one receipt coin redeems for.
      supplyIndex: raw.marketCoinSupply > 0n ? supplied / tokens(raw.marketCoinSupply) : 1,
      supplyRewards: [],
      borrowRewards: [],
      supplyRewardApr: 0,
      borrowRewardApr: 0,
      depositCapacity: raw.lendingActive ? depositRoom : 0,
      borrowCapacity: raw.lendingActive ? borrowRoom : 0,
      supplyCap: raw.supplyLimit === null ? null : tokens(raw.supplyLimit),
      borrowCap: raw.borrowLimit === null ? null : tokens(raw.borrowLimit),
      supplyCapUsd: null,
      borrowCapUsd: null,
      outflowLimit: raw.limiter === null ? null : tokens(raw.limiter.outflowLimit),
      outflowUsed: raw.limiter === null ? null : tokens(scallopOutflowUsed(raw.limiter, Math.floor(nowMs / 1000))),
      outflowWindowSeconds: raw.limiter === null ? null : raw.limiter.cycleDurationS,
      openLtv: usableAsCollateral ? fp32(raw.risk!.collateralFactor) : 0,
      liquidationThreshold: usableAsCollateral ? fp32(raw.risk!.liquidationFactor) : 0,
      liquidationBonus: raw.risk === null ? 0 : fp32(raw.risk.liquidationDiscount),
      // What `liquidation_evaluator` takes from the borrower; the risk model's own `liquidation_penalty` is not used.
      liquidationPenalty: raw.risk === null ? 0 : fp32(raw.risk.liquidationDiscount + raw.risk.liquidationRevenueFactor),
      liquidationTakes: { share: SCALLOP_CLOSE_FACTOR, of: 'debt' },
      collateralDeposited: tokens(raw.collateralAmount),
      collateralCap: raw.risk === null ? 0 : tokens(raw.risk.maxCollateralAmount),
      // Scallop keeps collateral apart from the lending pool: it is not lent out and earns nothing.
      collateralEarnsInterest: false,
      borrowWeight: fp32(raw.model.borrowWeight),
      borrowFee: fp32(raw.borrowFee),
      flashLoanFee: raw.flashLoanFeeRaw === 0n ? 0 : null,
      protocolFees: tokens(raw.revenue),
      supplierCount: null,
      borrowerCount: null,
      isolated: raw.isolated,
      stateUpdatedAtMs: raw.lastUpdatedSecs * 1000,
    });
  }
  return { reserves, problems };
}

/**
 * Scallop's curve as points: the base rate at zero, then the rates at the two kinks and at
 * full utilization, straight lines between them.
 */
export function scallopRateModel(model: ScallopInterestModelRaw): RateModel {
  const yearly = (ratePerSec: bigint) => ratePerSecToApr(ratePerSec, model.interestRateScale);
  const candidates: RatePoint[] = [
    { utilization: 0, borrowApr: yearly(model.baseRatePerSec) },
    { utilization: fp32(model.midKink), borrowApr: yearly(model.rateOnMidKink) },
    { utilization: fp32(model.highKink), borrowApr: yearly(model.rateOnHighKink) },
    { utilization: 1, borrowApr: yearly(model.maxRate) },
  ];
  // A kink at an end of the range, or not above the previous one, adds no segment.
  const points: RatePoint[] = [];
  for (const point of candidates) {
    const previous = points[points.length - 1];
    const isLast = point === candidates[candidates.length - 1];
    if (previous !== undefined && point.utilization <= previous.utilization) continue;
    if (!isLast && point.utilization >= 1) continue;
    points.push(point);
  }
  return { points, reserveFactor: fp32(model.revenueFactor) };
}

/** Raw coin units that left within the cycle ending at `nowS`. */
export function scallopOutflowUsed(limiter: ScallopLimiterRaw, nowS: number): bigint {
  if (limiter.segmentDurationS <= 0) return 0n;
  const currentIndex = Math.floor(nowS / limiter.segmentDurationS);
  const segmentsPerCycle = Math.floor(limiter.cycleDurationS / limiter.segmentDurationS);
  let used = 0n;
  for (const segment of limiter.segments) {
    if (segment.index > currentIndex - segmentsPerCycle && segment.index <= currentIndex) used += segment.value;
  }
  return used;
}

/** Yearly rate from Scallop's per-second encoding. */
export function ratePerSecToApr(ratePerSec: bigint, scale: bigint): number {
  if (scale === 0n) return 0;
  return (fp32(ratePerSec) / Number(scale)) * SECONDS_PER_YEAR;
}

function pricing(price: ScallopPriceRaw | undefined, nowMs: number): { usd: number; trusted: boolean; updatedAtMs: number } {
  if (price === undefined) return { usd: 0, trusted: false, updatedAtMs: 0 };
  const usd = Number(price.value) / 10 ** SCALLOP_PRICE_DECIMALS;
  const updatedAtMs = price.lastUpdatedSecs * 1000;
  const fresh = nowMs - updatedAtMs <= MAX_PRICE_AGE_MS;
  return { usd, trusted: fresh && usd > 0, updatedAtMs };
}

function fp32(value: bigint): number {
  return Number(value) / FP32_SCALE;
}
