import type { SiteReward } from './types.ts';

/**
 * What the apps print and the site's rates leave out: a bonus counted for part of a month
 * (`src/rewards/counted.ts`) still pays in full today. The site shows today's rate beside its own
 * where the two are apart, so that a visitor who opens the app sees two measures and not a mistake.
 */

/** Below a tenth of a percentage point the two rates are not worth telling apart. */
export const TODAY_GAP_APR = 0.001;

/**
 * The part of `side`'s bonus rewards that pays today and is not counted, a fraction a year; 0 when
 * it is less than `TODAY_GAP_APR`. Programs whose coin has no price are in neither.
 */
export function uncountedApr(rewards: readonly SiteReward[] | undefined, side: SiteReward['side']): number {
  const left = (rewards ?? [])
    .filter((reward) => reward.side === side && reward.todayApr !== null)
    .reduce((sum, reward) => sum + reward.todayApr! - (reward.countedApr ?? 0), 0);
  return left >= TODAY_GAP_APR ? left : 0;
}
