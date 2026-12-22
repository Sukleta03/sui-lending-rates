/** The terms of one loan: what may be borrowed against what, what it costs a year, and how those figures print. */

import { exitFeeText, MIN_ROOM_USD, SMALLEST_SHOWN_APR, uncountedApr, type SiteLeg, type SitePair } from '../../backend.ts';
import { percent } from '../../data/format.ts';
import { partsAddingUp } from '../../data/parts.ts';
import { todayText } from '../../data/words.ts';
import { BORROW_TABLE_TEXT } from './copy.ts';

/** Coins whose debt grows by the coin's own yield on top of the interest: left out, one rate would not tell their cost. */
const GROWING: ReadonlySet<SiteLeg['kind']> = new Set<SiteLeg['kind']>(['staked-sui', 'yield-dollar']);

export interface BorrowTerms {
  /** Most dollars of debt per dollar of collateral when the loan is opened. */
  most: number;
  /** Dollars of debt per dollar of collateral at which the app liquidates. */
  liquidation: number;
  /** What a liquidation takes on top of the debt it repays, a fraction of it; undefined where not read. */
  penalty?: number | undefined;
}

/**
 * What `collateral`'s app lends in `debt`'s coin against it, or null when it does not: the pair's
 * own terms where the app has a mode for it, else the collateral's, a weighted debt counting for
 * more. The same coin on both sides is no loan.
 */
export function borrowTerms(collateral: SiteLeg, debt: SiteLeg, pairs: readonly SitePair[]): BorrowTerms | null {
  if (collateral.protocol !== debt.protocol || collateral.coinType === debt.coinType) return null;
  const room = collateral.collateralRoomUsd === undefined ? collateral.depositRoomUsd : collateral.collateralRoomUsd;
  if (room !== null && room < MIN_ROOM_USD) return null;
  const pair = pairs.find(
    (one) => !one.loopOnly && one.protocol === collateral.protocol && one.collateralCoinType === collateral.coinType && one.debtCoinType === debt.coinType && one.openLtv >= collateral.openLtv,
  );
  const { openLtv, liquidationThreshold, liquidationPenalty: penalty } = pair ?? collateral;
  if (!(openLtv > 0) || !(liquidationThreshold > 0)) return null;
  const weight = pair === undefined && (debt.borrowWeight ?? 1) > 0 ? (debt.borrowWeight ?? 1) : 1;
  return { most: openLtv / weight, liquidation: liquidationThreshold / weight, penalty };
}

/** Whether a loan listed counts Scallop's borrow bonus: the table then says who gets more of it. */
export function hasScallopBonus(rows: ReadonlyArray<{ protocol: string; rewardText: string | null }>): boolean {
  return rows.some((row) => row.protocol === 'scallop' && row.rewardText !== null);
}

/** What a debt costs a year: interest less the bonus rewards borrowers get. */
export function borrowCost(leg: Pick<SiteLeg, 'borrowApr' | 'borrowRewardApr'>): number {
  return leg.borrowApr - leg.borrowRewardApr;
}

/** Whether the market lends the coin now. */
export function lends(leg: SiteLeg): boolean {
  return !GROWING.has(leg.kind) && leg.borrowApr > 0 && leg.borrowRoomUsd >= MIN_ROOM_USD;
}

/** A loan's cost and its two parts as printed, rounded so that they add up ("5.60" less "5.53" is "0.07"); no rewards below the smallest shown. */
export function costParts(leg: SiteLeg): { interest: number; interestText: string; rewardText: string | null; costText: string; todayText: string | null } {
  const [interest = 0, reward = 0] = partsAddingUp([leg.borrowApr, -leg.borrowRewardApr], borrowCost(leg));
  const uncounted = uncountedApr(leg.rewards, 'borrow');
  return {
    interest,
    interestText: percent(interest),
    rewardText: leg.borrowRewardApr >= SMALLEST_SHOWN_APR ? percent(-reward) : null,
    costText: percent(borrowCost(leg)),
    todayText: todayText(uncounted === 0 ? undefined : borrowCost(leg) - uncounted),
  };
}

/** "0.3%", "0.01%"; the dash for none. */
export function feeText(fee: number): string {
  return fee > 0 ? exitFeeText(fee) : BORROW_TABLE_TEXT.none;
}

/** Whole dollars lent per $100 of collateral, rounded down: "$75". */
export function perHundred(share: number): string {
  return `$${Math.floor(share * 100 + 1e-9)}`;
}

/** "costs 2.24% a year", or "pays you 2.62% a year" when the rewards are worth more than the interest. */
export function costWords(cost: number): string {
  return cost < 0 ? `pays you ${percent(-cost)}% a year (its bonus rewards are worth more than the interest)` : `costs ${percent(cost)}% a year`;
}
