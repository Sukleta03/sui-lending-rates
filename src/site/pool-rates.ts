import { borrowAprAt, supplyAprAt } from '../math/rates.ts';
import type { SiteLeg, SiteOffer, SitePool } from './types.ts';

/**
 * How a pool's rates move when a strategy's own money goes into it, on the curve the rates file
 * carries. It runs in the browser, like the loop arithmetic (`loops.ts`).
 */

/** Rates of one leg after the strategy has put `suppliedUsd` into its pool and taken `borrowedUsd` out. */
interface LegRates {
  supplyApr: number;
  supplyRewardApr: number;
  borrowApr: number;
  borrowRewardApr: number;
}

/**
 * The leg's rates once the strategy's own money is in. The curve moves the interest; a bonus
 * program pays the same amount to a larger pool. Without pool data the rates stay as they are.
 */
export function legRatesAtSize(leg: SiteLeg, suppliedUsd: number, borrowedUsd: number): LegRates {
  const today: LegRates = {
    supplyApr: leg.supplyApr,
    supplyRewardApr: leg.supplyRewardApr,
    borrowApr: leg.borrowApr,
    borrowRewardApr: leg.borrowRewardApr,
  };
  const pool = leg.pool;
  if (pool === undefined || (suppliedUsd <= 0 && borrowedUsd <= 0)) return today;
  const before = curveRates(pool, pool.suppliedUsd, pool.borrowedUsd);
  const after = curveRates(pool, pool.suppliedUsd + suppliedUsd, pool.borrowedUsd + borrowedUsd);
  const shared = (apr: number, base: number, added: number) => (added > 0 && base + added > 0 ? (apr * base) / (base + added) : apr);
  // Program by program where some are shared by fewer dollars than the pool holds (Scallop's
  // staked deposits and debts): a new dollar takes a larger part of a smaller pot.
  const rewardsOf = (side: 'supply' | 'borrow', counted: number, poolUsd: number, added: number) => {
    const programs = (leg.rewards ?? []).filter((reward) => reward.side === side);
    if (added <= 0 || !programs.some((reward) => reward.sharedByUsd !== undefined)) return shared(counted, poolUsd, added);
    return programs.reduce((sum, reward) => sum + shared(reward.countedApr ?? 0, reward.sharedByUsd ?? poolUsd, added), 0);
  };
  return {
    // Moved by the curve's change, so that with nothing added they are exactly today's rates.
    supplyApr: Math.max(0, leg.supplyApr + after.supplyApr - before.supplyApr),
    borrowApr: Math.max(0, leg.borrowApr + after.borrowApr - before.borrowApr),
    supplyRewardApr: rewardsOf('supply', leg.supplyRewardApr, pool.suppliedUsd, suppliedUsd),
    borrowRewardApr: rewardsOf('borrow', leg.borrowRewardApr, pool.borrowedUsd, borrowedUsd),
  };
}

/**
 * A deposit offer as a deposit of `usd` market dollars gets it: its interest and bonus once that
 * money is in the pool. The coin's own price growth is the same at any size. `leg` is the offer's own.
 */
export function offerAtSize(leg: SiteLeg, offer: SiteOffer, usd: number): SiteOffer {
  if (leg.pool === undefined || !(usd > 0)) return offer;
  // The pool is counted in the app's dollars, a staking token's worth more than the app's price says.
  const added = usd / (leg.valueRatio ?? 1);
  const { supplyApr, supplyRewardApr } = legRatesAtSize(leg, added, 0);
  const totalApr = supplyApr + supplyRewardApr + (offer.tokenApr ?? 0);
  // The part of a bonus not counted is shared by more dollars just as the counted part is.
  const kept = offer.rewardApr > 0 ? supplyRewardApr / offer.rewardApr : leg.pool.suppliedUsd / (leg.pool.suppliedUsd + added);
  return {
    ...offer,
    interestApr: supplyApr,
    rewardApr: supplyRewardApr,
    totalApr,
    ...(offer.todayApr === undefined ? {} : { todayApr: totalApr + (offer.todayApr - offer.totalApr) * kept }),
  };
}

function curveRates(pool: SitePool, suppliedUsd: number, borrowedUsd: number): { supplyApr: number; borrowApr: number } {
  // A pool without a curve neither pays nor costs anything here.
  if (pool.curve.length === 0) return { supplyApr: 0, borrowApr: 0 };
  const utilization = suppliedUsd > 0 ? Math.min(1, Math.max(0, borrowedUsd / suppliedUsd)) : 0;
  const model = { points: pool.curve.map(([at, borrowApr]) => ({ utilization: at, borrowApr })), reserveFactor: pool.reserveFactor };
  return { borrowApr: borrowAprAt(model, utilization), supplyApr: supplyAprAt(model, utilization) };
}
