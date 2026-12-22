import { coinTypeTail } from '../chain/coin-type.ts';
import type { ReserveSnapshot, Snapshot } from '../model.ts';
import { PROTOCOLS } from '../protocols/index.ts';
import { countedAprOf } from '../rewards/counted.ts';
import { MIN_LISTED_SHARE } from './thresholds.ts';
import type { SiteVault } from './types.ts';

/**
 * Current's managed vaults. Each is built as a lending market of its own, but nobody borrows there
 * the way one does in a lending app: Current itself draws the deposited coin against a receipt it
 * issued (`USDC_EARN`), at a rate it sets. Nothing with a market price backs a deposit, so the site
 * lists them with the vaults and never among the deposits.
 */

/** The pool of the managed vault that is the market `marketId`; `undefined` when the market is an ordinary one. */
function managedPool(reserves: readonly ReserveSnapshot[], marketId: string): ReserveSnapshot | undefined {
  const own = reserves.filter((reserve) => reserve.marketId === marketId);
  if (own.length === 0 || own[0]!.protocol !== 'current' || own[0]!.marketLabel === PROTOCOLS.current.mainMarket) return undefined;
  const pools = own.filter((reserve) => !isReceipt(reserve));
  const [pool] = pools;
  // The receipt may be missing from a pass that failed to read it: the pool alone still tells.
  return pools.length === 1 && own.length <= 2 && isFlat(pool!) && pool!.borrowApr > 0 && pool!.openLtv === 0 ? pool : undefined;
}

/** A receipt of the manager's: named after what the vault earns, never lent, closed to visitors' deposits and no collateral of theirs. */
function isReceipt(reserve: ReserveSnapshot): boolean {
  return /earn$/i.test(coinTypeTail(reserve.coinType)) && reserve.borrowed === 0 && reserve.depositCapacity === 0 && reserve.openLtv === 0 && isFlat(reserve);
}

/** One rate at every utilization: set by hand, not by demand. */
function isFlat(reserve: ReserveSnapshot): boolean {
  const [first] = reserve.rateModel.points;
  return first !== undefined && reserve.rateModel.points.every((point) => point.borrowApr === first.borrowApr);
}

/** The ids of the markets that are managed vaults. */
export function managedMarkets(reserves: readonly ReserveSnapshot[]): ReadonlySet<string> {
  return new Set([...new Set(reserves.map((reserve) => reserve.marketId))].filter((marketId) => managedPool(reserves, marketId) !== undefined));
}

/** The managed vaults as the site shows them, at the prices `priceOf` gives; the caller leaves out the small ones. */
export function managedVaults(snapshot: Snapshot, priceOf: ReadonlyMap<string, number>, symbolOf: (coinType: string) => string): SiteVault[] {
  return [...managedMarkets(snapshot.reserves)].flatMap((marketId) => {
    const pool = managedPool(snapshot.reserves, marketId)!;
    const priceUsd = priceOf.get(pool.coinType);
    if (priceUsd === undefined || !(pool.supplied > 0)) return [];
    const symbol = symbolOf(pool.coinType);
    const rewardApr = countedAprOf(pool.supplyRewards);
    const ends = pool.supplyRewards.filter((stream) => (stream.countedApr ?? 0) > 0).map((stream) => stream.endsAtMs);
    const leftToday = pool.outflowLimit === null ? Infinity : Math.max(0, pool.outflowLimit - (pool.outflowUsed ?? 0));
    return [
      {
        provider: 'current' as const,
        id: marketId,
        name: `Current ${symbol} Vault`,
        coinType: pool.coinType,
        symbol,
        apr: pool.supplyApr + rewardApr,
        aprFromMs: null,
        aprToMs: null,
        interest: { interestApr: pool.supplyApr, rewardApr, todayRewardApr: pool.supplyRewardApr, rewardsEndAtMs: ends.length === 0 || ends.includes(null) ? null : Math.min(...ends.map(Number)) },
        priceUsd,
        assetsUsd: Math.round(pool.supplied * priceUsd),
        roomUsd: pool.depositCapacity === null ? null : Math.round(pool.depositCapacity * priceUsd),
        // Room under the cap that nobody can use: deposits are paused, or the whole market is stopped.
        paused: pool.depositCapacity === 0 && pool.supplyCap !== null && pool.supplied < pool.supplyCap,
        priceUpdatedAtMs: null,
        queue: null,
        performanceFee: null,
        allocations: [
          { app: 'drawn', share: pool.borrowed / pool.supplied, target: 0 },
          { app: 'idle', share: Math.max(0, 1 - pool.borrowed / pool.supplied), target: 0 },
        ].filter((part) => part.share >= MIN_LISTED_SHARE),
        exit: null,
        availableUsd: pool.withdrawPaused ? 0 : Math.round(Math.min(pool.available, leftToday) * priceUsd),
        ...(pool.outflowLimit === null ? {} : { dayLimitUsd: Math.round(pool.outflowLimit * priceUsd) }),
      },
    ];
  });
}
