import { canonicalCoinType } from '../../chain/coin-type.ts';
import { asBigInt, asObject } from '../../chain/json.ts';
import { SECONDS_PER_YEAR } from '../../math/time.ts';
import type { ReserveSnapshot, RewardStream } from '../../model.ts';
import { rewardLine, sumAprs } from '../../rewards/streams.ts';
import { SCALLOP_INCENTIVE_WEIGHT_SCALE } from './constants.ts';
import { parseIncentivePoint, parseSpool } from './rewards-parse.ts';

/**
 * A spool: suppliers stake their market coins (deposit receipts) in it and earn points, which
 * its rewards pool pays out as `points * numerator / denominator` reward coins. Collateral is
 * not a market coin (Scallop holds it apart, as the coin itself), so it cannot be staked here.
 */
export interface ScallopSpoolRaw {
  spoolId: string;
  /** The coin whose market coin is staked, as stored (no `0x`). */
  coinType: string;
  rewardCoinType: string;
  /** Points handed out every `periodSecs` seconds, shared by all stakes. */
  pointsPerPeriod: bigint;
  periodSecs: number;
  distributedPoints: bigint;
  /** The spool stops once it has handed out this many points. */
  maxPoints: bigint;
  /** Staked market coins, raw units (same decimals as the coin). */
  stakes: bigint;
  lastUpdateSecs: number;
  createdAtSecs: number;
  exchangeRateNumerator: bigint;
  exchangeRateDenominator: bigint;
}

/**
 * One reward coin of a borrow-incentive pool. A point is one smallest unit of the reward coin.
 * Points go out every period in proportion to each obligation's weighted debt: the debt times
 * `baseWeight`, raised (up to the full debt) by a veSCA boost.
 */
export interface ScallopIncentivePointRaw {
  rewardCoinType: string;
  pointsPerPeriod: bigint;
  periodSecs: number;
  /** Points still to hand out; the program ends when they run out. */
  remainingPoints: bigint;
  distributedPoints: bigint;
  /** Parts of 10^12 of the debt that counts without a boost. */
  baseWeight: bigint;
  /** Sum of every staked obligation's weighted debt, raw units of the debt coin. */
  weightedAmount: bigint;
  lastUpdateSecs: number;
  createdAtSecs: number;
}

/** Borrow-incentive pool of one debt coin. */
export interface ScallopIncentivePoolRaw {
  /** The debt coin, as stored (no `0x`). */
  coinType: string;
  /** Debt of the obligations staked in the pool, raw units. */
  stakes: bigint;
  /** Below this much staked debt the pool pays nothing. */
  minStakes: bigint;
  points: ScallopIncentivePointRaw[];
}

export interface ScallopRewardsRaw {
  spools: ScallopSpoolRaw[];
  /** The borrow-incentive program's master switch. */
  borrowIncentiveEnabled: boolean;
  incentivePools: ScallopIncentivePoolRaw[];
}

/** What a program pays at `atMs`: reward coins per year (raw units) and when it runs out. */
interface Payout {
  emissionRawPerYear: number;
  endsAtMs: number;
}

/** A spool's payout at `atMs`; `null` once its points are used up or it pays at a zero rate. */
function spoolPayout(spool: ScallopSpoolRaw, atMs: number): Payout | null {
  if (spool.pointsPerPeriod === 0n || spool.periodSecs <= 0 || spool.distributedPoints >= spool.maxPoints) return null;
  if (spool.exchangeRateDenominator === 0n) return null;
  const pointsPerSec = Number(spool.pointsPerPeriod) / spool.periodSecs;
  const endsAtMs = (spool.lastUpdateSecs + Number(spool.maxPoints - spool.distributedPoints) / pointsPerSec) * 1000;
  if (endsAtMs <= atMs) return null;
  const rewardsPerPoint = Number(spool.exchangeRateNumerator) / Number(spool.exchangeRateDenominator);
  return { emissionRawPerYear: pointsPerSec * rewardsPerPoint * SECONDS_PER_YEAR, endsAtMs };
}

/** A borrow-incentive point's payout at `atMs`: one point is one raw unit of the reward coin. */
function pointPayout(point: ScallopIncentivePointRaw, atMs: number): Payout | null {
  if (point.pointsPerPeriod === 0n || point.periodSecs <= 0 || point.remainingPoints === 0n) return null;
  const pointsPerSec = Number(point.pointsPerPeriod) / point.periodSecs;
  const endsAtMs = (point.lastUpdateSecs + Number(point.remainingPoints) / pointsPerSec) * 1000;
  if (endsAtMs <= atMs) return null;
  return { emissionRawPerYear: pointsPerSec * SECONDS_PER_YEAR, endsAtMs };
}

function scallopRewardLine(coinType: string, side: 'supply' | 'borrow', rewardCoinType: string): string {
  return rewardLine('scallop', canonicalCoinType(coinType), side, canonicalCoinType(rewardCoinType));
}

/**
 * Where each program's past state is: spools with their rewards pools, and incentive points with
 * the pool entry that holds their stakes. With `configId`, the switch that turns every borrow
 * incentive on or off.
 */
export interface ScallopRewardsLayout {
  spools: Array<{ spoolId: string; rewardsPoolId: string; rewardsPoolType: string }>;
  points: Array<{ entryId: string; debtCoinType: string; poolEntryId?: string }>;
  configId?: string;
}

/**
 * Every line's emission at `atMs`, from the programs' states then, by the rules today's reading
 * follows: no borrow incentive while the switch is off, and none from a pool below its minimum
 * stakes.
 */
export function scallopEmissionsAt(
  layout: ScallopRewardsLayout,
  objects: ReadonlyMap<string, unknown>,
  atMs: number,
): Map<string, number> {
  const lines = new Map<string, number>();
  const add = (line: string, payout: Payout | null) => {
    if (payout !== null) lines.set(line, (lines.get(line) ?? 0) + payout.emissionRawPerYear);
  };
  for (const { spoolId, rewardsPoolId, rewardsPoolType } of layout.spools) {
    const spoolJson = objects.get(spoolId);
    const poolJson = objects.get(rewardsPoolId);
    if (spoolJson === undefined || poolJson === undefined) continue;
    const spool = parseSpool(spoolJson, poolJson, rewardsPoolType);
    add(scallopRewardLine(spool.coinType, 'supply', spool.rewardCoinType), spoolPayout(spool, atMs));
  }
  const config = layout.configId === undefined ? undefined : objects.get(layout.configId);
  const switchedOff = config !== undefined && asObject(config, 'incentive_config').enabled === false;
  for (const { entryId, debtCoinType, poolEntryId } of switchedOff ? [] : layout.points) {
    const json = objects.get(entryId);
    if (json === undefined) continue;
    if (poolEntryId !== undefined) {
      const poolJson = objects.get(poolEntryId);
      // The pool did not exist yet, or held too little stake to pay.
      if (poolJson === undefined) continue;
      const pool = asObject(asObject(poolJson, 'incentive_pool').value, 'incentive_pool.value');
      if (asBigInt(pool.stakes, 'incentive_pool.value.stakes') < asBigInt(pool.min_stakes, 'incentive_pool.value.min_stakes')) continue;
    }
    const point = parseIncentivePoint(json);
    add(scallopRewardLine(debtCoinType, 'borrow', point.rewardCoinType), pointPayout(point, atMs));
  }
  return lines;
}

/**
 * The reserves with the reward programs that pay right now. Each APR is the reward coins paid
 * per year at the current rate, valued at Scallop's own prices, over the USD value of the
 * positions sharing the program:
 *
 * - spool (supply side): reward/s = points/period / period * numerator / denominator, over the
 *   staked market coins turned into coins with the reserve's supply index;
 * - borrow incentive: reward/s = points/period / period, times the base weight, over the pool's
 *   weighted debt. This is the rate of an obligation without a veSCA boost: its weighted debt is
 *   its debt times the base weight, while a boost raises it up to the full debt (at most
 *   1 / base weight times this APR).
 *
 * A reward paid in an sCoin is valued as its coin times the coin's supply index; a reward coin
 * Scallop has no trusted price for gets `apr: null`. Both programs are opt-in: a plain deposit or
 * an obligation not locked in the program earns none of it.
 */
export function withScallopRewards(
  reserves: ReserveSnapshot[],
  rewards: ScallopRewardsRaw,
  coinDecimals: ReadonlyMap<string, number>,
  nowMs: number,
  /** sCoin to its coin, both canonical. */
  sCoinUnderlying: ReadonlyMap<string, string>,
): { reserves: ReserveSnapshot[]; problems: string[] } {
  const problems: string[] = [];
  const byCoin = new Map(reserves.map((reserve) => [reserve.coinType, reserve]));
  const supply = new Map<string, RewardStream[]>();
  const borrow = new Map<string, RewardStream[]>();
  const add = (into: Map<string, RewardStream[]>, coinType: string, stream: RewardStream) =>
    into.set(coinType, [...(into.get(coinType) ?? []), stream]);

  /** USD per smallest unit of a reward coin, `null` when Scallop cannot price it. */
  const usdPerRawUnit = (rewardCoinType: string): number | null => {
    const underlying = sCoinUnderlying.get(rewardCoinType);
    const reserve = byCoin.get(underlying ?? rewardCoinType);
    const decimals = reserve === undefined ? undefined : coinDecimals.get(reserve.coinType);
    if (reserve === undefined || decimals === undefined || !reserve.priceTrusted) return null;
    // An sCoin has its coin's decimals and redeems for `supplyIndex` coins.
    return (reserve.priceUsd * (underlying === undefined ? 1 : reserve.supplyIndex)) / 10 ** decimals;
  };
  /** USD value of raw units of a reserve's coin, `null` when not priced. */
  const usdOf = (reserve: ReserveSnapshot, raw: bigint): number | null => {
    const decimals = coinDecimals.get(reserve.coinType);
    if (decimals === undefined || !reserve.priceTrusted) return null;
    return (Number(raw) / 10 ** decimals) * reserve.priceUsd;
  };

  for (const spool of rewards.spools) {
    if (spool.exchangeRateDenominator === 0n) {
      problems.push(`scallop spool ${spool.spoolId}: rewards pool has a zero exchange rate denominator`);
      continue;
    }
    const payout = spoolPayout(spool, nowMs);
    if (payout === null) continue;
    const { emissionRawPerYear, endsAtMs } = payout;
    const coinType = canonicalCoinType(spool.coinType);
    const reserve = byCoin.get(coinType);
    if (reserve === undefined) {
      problems.push(`scallop spool ${spool.spoolId}: staked coin ${coinType} has no reserve, rewards skipped`);
      continue;
    }
    const rewardCoinType = canonicalCoinType(spool.rewardCoinType);
    const rewardsPerPoint = Number(spool.exchangeRateNumerator) / Number(spool.exchangeRateDenominator);
    // Staked market coins redeem for `supplyIndex` coins each.
    const marketCoinsAsCoinsUsd = usdOf(reserve, spool.stakes);
    const stakedUsd = marketCoinsAsCoinsUsd === null ? null : marketCoinsAsCoinsUsd * reserve.supplyIndex;
    const rewardUnitUsd = usdPerRawUnit(rewardCoinType);
    const apr =
      stakedUsd === null || stakedUsd <= 0 || rewardUnitUsd === null ? null : (emissionRawPerYear * rewardUnitUsd) / stakedUsd;
    add(supply, coinType, {
      coinType: rewardCoinType,
      apr,
      endsAtMs,
      startsAtMs: spool.createdAtSecs * 1000,
      emissionRawPerYear,
      budgetRaw: Number(spool.maxPoints) * rewardsPerPoint,
      line: scallopRewardLine(coinType, 'supply', rewardCoinType),
      ...(stakedUsd === null ? {} : { sharedByUsd: stakedUsd }),
    });
  }

  if (rewards.borrowIncentiveEnabled) {
    for (const pool of rewards.incentivePools) {
      if (pool.stakes < pool.minStakes) continue;
      const coinType = canonicalCoinType(pool.coinType);
      for (const point of pool.points) {
        const payout = pointPayout(point, nowMs);
        if (payout === null) continue;
        const { emissionRawPerYear, endsAtMs } = payout;
        const reserve = byCoin.get(coinType);
        if (reserve === undefined) {
          problems.push(`scallop borrow incentive: debt coin ${coinType} has no reserve, rewards skipped`);
          break;
        }
        const rewardCoinType = canonicalCoinType(point.rewardCoinType);
        const weightedUsd = usdOf(reserve, point.weightedAmount);
        const rewardUnitUsd = usdPerRawUnit(rewardCoinType);
        const baseWeight = Number(point.baseWeight) / SCALLOP_INCENTIVE_WEIGHT_SCALE;
        const apr =
          weightedUsd === null || weightedUsd <= 0 || rewardUnitUsd === null
            ? null
            : (emissionRawPerYear * rewardUnitUsd * baseWeight) / weightedUsd;
        add(borrow, coinType, {
          coinType: rewardCoinType,
          apr,
          endsAtMs,
          startsAtMs: point.createdAtSecs * 1000,
          emissionRawPerYear,
          budgetRaw: Number(point.distributedPoints + point.remainingPoints),
          line: scallopRewardLine(coinType, 'borrow', rewardCoinType),
          // A new debt joins the weighted sum at the base weight: in plain debt dollars the pool
          // is shared among its weighted debt over that weight.
          ...(weightedUsd === null || !(baseWeight > 0) ? {} : { sharedByUsd: weightedUsd / baseWeight }),
        });
      }
    }
  }

  return {
    reserves: reserves.map((reserve) => {
      const supplyRewards = supply.get(reserve.coinType) ?? [];
      const borrowRewards = borrow.get(reserve.coinType) ?? [];
      return {
        ...reserve,
        supplyRewards,
        borrowRewards,
        supplyRewardApr: sumAprs(supplyRewards),
        borrowRewardApr: sumAprs(borrowRewards),
      };
    }),
    problems,
  };
}
