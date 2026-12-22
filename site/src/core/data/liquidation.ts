import type { PositionRisk, SiteLeg, SiteRates, Strategy } from '../backend.ts';
import { appOf } from './apps.ts';
import { percent } from './format.ts';

/**
 * What liquidates each loan of a loop, how soon interest alone does, and what it costs. An app
 * that prices both coins from one feed never sees one fall against the other: there only the
 * debt's own growth liquidates, and a discount in the market costs at the close instead.
 */
export interface Liquidation {
  /** The loan. */
  risk: PositionRisk;
  /** False where the app prices both coins from one feed: no price move between them liquidates. */
  byPrice: boolean;
  /**
   * Years until interest alone takes the health to 1, at today's rates; `null` when the deposit
   * grows at least as fast as the debt in the app's books. Bonus rewards are paid apart and do not count.
   */
  years: number | null;
  /** What one liquidation costs; `null` when the app's penalty is not read. */
  penalty: {
    /** Lost on top of the debt repaid, a fraction of it. */
    rate: number;
    /** The most one liquidation takes; `null` when the app has no fixed share. */
    takes: { share: number; of: 'debt' | 'collateral' } | null;
    /** The penalty on that much, a fraction of own money; `null` without a fixed share. */
    ofOwn: number | null;
  } | null;
}

/** What a coin adds a year to its pile in the app's books: its growth is not there where the app counts a staking token as its base coin. */
function bookedApr(interestApr: number, tokenApr: number, leg: SiteLeg | undefined): number {
  return leg?.valueRatio === undefined ? interestApr : interestApr - tokenApr;
}

/** The liquidation of each loan of `loop`, in the order of its `risks`. */
export function liquidationsOf(loop: Strategy, rates: Pick<SiteRates, 'legs' | 'pairs'>): Liquidation[] {
  return loop.risks.map((risk, i) => {
    // Each loan is two holdings, one after the other: what backs it and what is owed.
    const [backing, owed] = [loop.holdings[2 * i]!, loop.holdings[2 * i + 1]!];
    const legOf = (coinType: string) => rates.legs.find((leg) => leg.protocol === risk.protocol && leg.coinType === coinType);
    const [collateral, debt] = [legOf(backing.coinType), legOf(owed.coinType)];
    const pair = rates.pairs?.find((mode) => mode.protocol === risk.protocol && mode.collateralCoinType === backing.coinType && mode.debtCoinType === owed.coinType);

    const gap = bookedApr(owed.interestApr, owed.tokenApr, debt) - bookedApr(backing.interestApr, backing.tokenApr, collateral);
    const years = gap > 0 && Number.isFinite(risk.healthFactor) ? Math.max(0, Math.log(risk.healthFactor)) / gap : null;

    const rate = (risk.pairMode ? pair?.liquidationPenalty : undefined) ?? collateral?.liquidationPenalty;
    const takes = collateral?.liquidationTakes ?? null;
    const taken = takes === null ? null : Math.min(owed.multiple, takes.share * (takes.of === 'debt' ? owed.multiple : backing.multiple));
    return {
      risk,
      byPrice: collateral?.priceSource === undefined || collateral.priceSource !== debt?.priceSource,
      years,
      penalty: rate === undefined ? null : { rate, takes, ofOwn: taken === null ? null : taken * rate },
    };
  });
}

/** The nearest liquidation of `loop` that a price can cause; `null` when none can. */
export function nearestByPrice(loop: Strategy, rates: Pick<SiteRates, 'legs' | 'pairs'>): PositionRisk | null {
  const priced = liquidationsOf(loop, rates).filter(({ byPrice }) => byPrice);
  return priced.reduce<PositionRisk | null>((least, { risk }) => (least === null || risk.buffer < least.buffer ? risk : least), null);
}

/** A stretch of years in words: "12 days", "about 13 months", "about 3.9 years", "over 10 years". */
function yearsText(years: number): string {
  const months = years * 12;
  if (months < 2) return `${Math.max(1, Math.round(years * 365))} days`;
  if (months < 18) return `about ${Math.round(months)} months`;
  return years > 10 ? 'over 10 years' : `about ${years.toFixed(1)} years`;
}

/** "At today's rates interest alone reaches it in about 13 months." */
export function interestText({ years }: Liquidation): string {
  return years === null
    ? "At today's rates interest does not bring it closer: the deposit grows at least as fast as the debt."
    : `At today's rates interest alone reaches it in ${yearsText(years)}.`;
}

/** "If it happens: 6% penalty on up to 20% of the debt at a time, about 4.4% of your money."; `null` when the penalty is not read. */
export function penaltyText({ penalty }: Liquidation): string | null {
  if (penalty === null || penalty.rate === 0 || penalty.takes?.share === 0) return null;
  const rate = `${Number((penalty.rate * 100).toFixed(2))}%`;
  if (penalty.takes === null || penalty.ofOwn === null) return `If it happens: ${rate} penalty on the debt repaid for you.`;
  const share = `${Math.round(penalty.takes.share * 100)}% of the ${penalty.takes.of === 'debt' ? 'debt' : 'deposit'}`;
  return `If it happens: ${rate} penalty on up to ${share} at a time, about ${(penalty.ofOwn * 100).toFixed(1)}% of your money.`;
}

/** Why no price move liquidates it: "NAVI prices both coins from one feed". */
export function oneFeedText(risk: PositionRisk): string {
  return `${appOf(risk.protocol).name} prices both coins from one feed`;
}

/** The fact a visitor reads before opening the loan. */
export function liquidationNote({ risk, byPrice }: Liquidation): string {
  const app = appOf(risk.protocol).name;
  return byPrice
    ? `On ${app} you are liquidated if ${risk.collateralSymbol} loses ${percent(risk.buffer)}% against ${risk.debtSymbol}, or if the debt grows that much.`
    : `${oneFeedText(risk)}, so ${risk.collateralSymbol} losing its price against ${risk.debtSymbol} does not liquidate you there. Only the debt outgrowing the deposit by ${percent(risk.healthFactor - 1)}% does.`;
}
