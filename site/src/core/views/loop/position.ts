import { amountShown, LISTED_LOOP_USD, UNQUOTED_SWAP_COST, upToUsd, type SiteRates } from '../../backend.ts';
import { amountFieldNote } from '../../data/amount-field.ts';
import { appHrefOf, appOf, marketUrlOf } from '../../data/apps.ts';
import { startingAmount } from '../../data/coins.ts';
import { dexExitText, emberExitOf } from '../../data/ember-exit.ts';
import { interestText, type Liquidation, liquidationsOf, oneFeedText, penaltyText } from '../../data/liquidation.ts';
import { coins, DAY_MS, dayText, money, percent } from '../../data/format.ts';
import { partsAddingUp } from '../../data/parts.ts';
import {
  CALM_FROM,
  closeSwapCostOf,
  costText,
  fitsAmount,
  healthOf,
  healthText,
  levelForLeverage,
  LISTED_LOOP_TEXT,
  mostThatFits,
  plainDepositText,
  plainOf,
  priceOf,
  shownHealth,
  strategyAt,
  toneOf,
  WATCH_FROM,
  type HealthTone,
  type Holding,
  type Strategy,
} from '../../data/strategy.ts';
import { appIconSrc, coinIconSrc } from '../../icons.ts';
import { LOOP_COPY } from './copy.ts';

/**
 * The position to try out: the amount and the leverage with their rules, what it earns, what it costs
 * to open and to close, its health and liquidation, where the money sits and the slide rule's
 * engraving. Numbers, words and rules only, no markup.
 */

/**
 * What closing the loop costs, the swaps back, which the opening cost leaves out: `hint` for the
 * page, `short` for the share card.
 */
export function closeText(loop: Strategy, rates: SiteRates): { hint: string; short: string } {
  const { cost, overLimit } = closeSwapCostOf(loop, rates);
  const priced = cost === null ? 'no quote right now' : costText(cost);
  const ember = emberExitOf(loop, rates);
  if (ember !== null && !overLimit) {
    const steps = ember.steps === null || ember.steps === 1 ? '' : `, in about ${ember.steps} steps`;
    return { hint: `Closing cost: ${priced} through Ember Atomic${steps}. ${dexExitText(ember)}`, short: `closing: ${priced}` };
  }
  const figure = !overLimit ? priced : cost === null ? 'unknown' : `from ${priced}`;
  return {
    hint: `Closing cost: ${figure}${overLimit ? '. No single swap back takes a position this large.' : ''}`,
    short: `closing: ${figure}`,
  };
}

/** The opening cost with unquoted swaps guessed (`UNQUOTED_SWAP_COST`, marked with a tilde), a fraction of own money. */
export function openCostOf(loop: Strategy): number {
  const unquoted = loop.swaps.filter((swap) => swap.cost === null);
  const guess = unquoted.reduce((sum, swap) => sum + swap.multiple * UNQUOTED_SWAP_COST, 0);
  return loop.openCost + guess;
}

/** The opening cost as shown: "2.29%", "~0.10%" when a swap has no quote. */
export function openCostText(loop: Strategy): string {
  const unquoted = loop.swaps.filter((swap) => swap.cost === null);
  return `${unquoted.length > 0 ? '~' : ''}${percent(openCostOf(loop))}%`;
}

/** The warning when no route takes a swap of the position's size. */
export const SWAP_TOO_BIG = "A position this large can't be swapped in one go: no route takes it. The real cost of opening may differ.";
/** The warning when a swap of the position's size is larger than any size priced. */
export const SWAP_UNPRICED = 'A position this large needs a swap larger than any we price. The real cost of opening may differ.';

/** The swaps of the position larger than they are known to go through for. */
function oversizedSwaps(loop: Strategy) {
  return loop.swaps.filter((swap) => swap.limitUsd !== null && swap.multiple * loop.amountUsd > swap.limitUsd);
}

/** The warning when an Ember vault has no room for a deposit of the position's size. */
export const MINT_TOO_BIG = 'The Ember vault has no room for a deposit this large. The real cost of opening may differ.';

/** The warning on the swap part of the opening cost, or `null` when every swap is within its known size. */
export function swapWarning(loop: Strategy): string | null {
  const oversized = oversizedSwaps(loop);
  if (oversized.length === 0) return null;
  if (oversized.every((swap) => swap.via === 'mint')) return MINT_TOO_BIG;
  return oversized.some((swap) => swap.routeEnds) ? SWAP_TOO_BIG : SWAP_UNPRICED;
}

/** True when the position's own money moves its APR more than a tenth away from the listed amount's. */
export function movesRates(netApr: number, listedApr: number): boolean {
  return listedApr !== 0 && Math.abs(netApr - listedApr) / Math.abs(listedApr) > 0.1;
}

/** The amount field. */
export interface AmountView {
  /** The field's label. */
  label: string;
  /** The text in the field: what was typed, or about $1,000 of the first coin before typing. */
  text: string;
  /** The amount in `text` as printed elsewhere: "1,000.50". */
  shown: string;
  /** The amount in coins; 0 for none. */
  amount: number;
  /** The coin it is in. */
  symbol: string;
  /** The coin's logo file, or `null` when it has none. */
  iconSrc: string | null;
  /** The amount in dollars at market value. */
  usd: number;
  /** `usd` as shown under the field, with its sign: "$999.25". */
  usdText: string;
  /** The line under the field (`amountFieldNote`); `null` for none. */
  note: string | null;
  /**
   * The refusals in a row so far (0 for none): it changes on every refusal, so the line under the
   * field can be put up anew and a screen reader says it again.
   */
  refusals: number;
}

/** The leverage slider. */
export interface LeverageView {
  /** The slider's label. */
  label: string;
  /** The position's leverage: all deposits over own money. */
  value: number;
  /** The leverage as shown: "×8.47". */
  text: string;
  /** The slider's lowest value: 1. */
  min: number;
  /** The slider's highest value: the loop's highest leverage. */
  max: number;
  /** The slider's step: 0.01. */
  step: number;
  /** The label of the low end: "×1.0". */
  minText: string;
  /** The label of the high end: "×8.5". */
  maxText: string;
  /** How far along the slider the value is, 0 to 1. */
  fill: number;
  /** The leverage the page opens at (`openingLevel`). */
  opening: number;
  /** Said under the slider: that the page opened below the highest leverage, or that a link asked for more than the loop takes now; `null` otherwise. */
  note: string | null;
}

/** Shown in place of the yield for an amount the loop does not take. */
export interface TooLargeView {
  /** "Does not fit. Most that fits at this leverage: $70K. A pool it needs has no room for more." */
  text: string;
  /** The button that fills in the most that fits, "Use $70K", and the text it puts in the field; `null` when nothing fits. */
  fill: { label: string; amountText: string } | null;
}

/** When the loop has earned more than its start coin would have simply deposited, its costs taken off. */
export interface PaybackView {
  /** "Beats a plain deposit". */
  label: string;
  /** "after 64 days", "from the first day", "never at these rates". */
  text: string;
  /** "first year 11.23%, opening and closing taken off". */
  note: string;
  /** It never does, or the bonus it lives on is funded for less: printed as a risk. */
  risk: boolean;
  /** "Its bonus is funded only until 29 Dec 2026."; `null` when that is no matter. */
  warning: string | null;
}

/** One figure of the position panel. */
export interface PositionFact {
  /** The figure's label. */
  label: string;
  /** The figure as shown. */
  text: string;
  /** A small line under the figure, or `null`. */
  note: string | null;
  /** A warning explaining the figure (it is shown red with the text on hover), or `null`. */
  warning: string | null;
}

/** The opening cost of the position; shown when it costs something or swaps. */
export interface OpeningCostView {
  /** "Opening cost". */
  label: string;
  /** The closing cost, shown as a hint by the label when the loop swaps; `null` without swaps. */
  closingHint: string | null;
  /** The closing cost in a few words, for the share card: "closing: 0.05%"; `null` without swaps. */
  closingText: string | null;
  /** The one-time cost, a fraction of own money (unquoted swaps guessed). */
  value: number;
  /** The cost as shown: "2.29%", "~0.10%". */
  text: string;
  /** The swap warning on the whole figure, when there is no borrow fee to split it from; else `null`. */
  warning: string | null;
  /**
   * The split under the figure when the loop has both a borrow fee and swaps: the two parts, or
   * the words "borrow fee + swap, not quoted now" when a swap has no quote. `null` otherwise.
   */
  breakdown:
    | {
        /** Every swap is quoted. */
        quoted: true;
        /** "2.24% borrow fee". */
        borrowFeeText: string;
        /** " + " between the two parts. */
        joiner: string;
        /** "0.05% swap". */
        swapText: string;
        /** The swap warning on the swap part, or `null`. */
        swapWarning: string | null;
      }
    | {
        /** A swap has no quote. */
        quoted: false;
        /** "borrow fee + swap, not quoted now". */
        text: string;
      }
    | null;
}

/** The health factor of the position. */
export interface HealthView {
  /** "Health factor". */
  label: string;
  /** The lowest health factor among the positions; Infinity without one. */
  value: number;
  /** The factor as shown: "1.04", "∞". */
  text: string;
  /** 'calm' from 1.25, 'watch' from 1.1, 'tight' below. */
  tone: HealthTone;
  /** "liquidation at 1.00". */
  note: string;
}

/** A liquidation price closer than this fall, a fraction, is printed as a risk. */
export const LIQUIDATION_WARNING_BUFFER = 0.05;

/** Where a borrowing position is liquidated. */
export interface LiquidationFact {
  /** A key unique on the page. */
  key: string;
  /** "Liquidation on NAVI". */
  label: string;
  /** "if USDC falls 4.13%"; "by debt growth" where the app prices both coins from one feed; "not by price" next to no debt (at ×1). */
  text: string;
  /** The fall that liquidates, a fraction; `null` when none does. */
  buffer: number | null;
  /** The fall is under `LIQUIDATION_WARNING_BUFFER`, or interest alone gets there within `LIQUIDATION_WARNING_YEARS`. */
  tight: boolean;
  /** "against USDT", "NAVI prices both coins from one feed", or `null` next to no debt. */
  note: string | null;
  /** Sentences under it: what a discount costs, how soon interest alone gets there, the penalty. */
  details: string[];
  /** The app whose loan it is: "NAVI". */
  app: string;
  /** The coin whose fall liquidates, or `null` when none does. */
  coin: string | null;
}

/** Interest that alone takes a loan to its liquidation sooner than this is printed as a risk. */
const LIQUIDATION_WARNING_YEARS = 0.25;

/** The fact of one loan of `loop`. */
function liquidationFact(loop: Strategy, liquidation: Liquidation): LiquidationFact {
  const { risk, byPrice, years } = liquidation;
  const app = appOf(risk.protocol).name;
  const fact = { key: `${risk.protocol}${risk.collateralSymbol}${risk.debtSymbol}`, label: `Liquidation on ${app}`, app };
  if (!Number.isFinite(shownHealth(risk.healthFactor))) return { ...fact, text: 'not by price', buffer: null, tight: false, note: null, details: [], coin: null };
  const penalty = penaltyText(liquidation);
  const soon = years !== null && years < LIQUIDATION_WARNING_YEARS;
  const after = [interestText(liquidation), ...(penalty === null ? [] : [penalty])];
  if (byPrice) {
    return {
      ...fact,
      text: `if ${risk.collateralSymbol} falls ${percent(Math.max(0, risk.buffer))}%`,
      buffer: risk.buffer,
      tight: soon || risk.buffer < LIQUIDATION_WARNING_BUFFER,
      note: `against ${risk.debtSymbol}`,
      details: after,
      coin: risk.collateralSymbol,
    };
  }
  // Closing a loop sells the deposited coin for the whole debt: a discount costs that many times over.
  const sold = loop.kind === 'loop' ? loop.swaps[0]?.multiple : undefined;
  const discount = sold === undefined ? [] : [`Were ${risk.collateralSymbol} to trade 1% under ${risk.debtSymbol}, closing would cost you about ${sold.toFixed(1)}% of your money more.`];
  return { ...fact, text: 'by debt growth', buffer: null, tight: soon, note: oneFeedText(risk), details: [...discount, ...after], coin: null };
}

/** One pile of coins in one app at the amount typed. */
export interface SpreadLine {
  /** A key unique within its app. */
  key: string;
  /** 'deposit' or 'debt'. */
  side: 'deposit' | 'debt';
  /** "Deposited" or "Borrowed". */
  label: string;
  /** The pile in coins. */
  amount: number;
  /** The pile as shown: "8,474.58 USDC". */
  text: string;
  /** The coin. */
  symbol: string;
}

/** The piles in one app. */
export interface SpreadApp {
  /** The protocol id. */
  protocol: string;
  /** The app's name. */
  name: string;
  /** The app's colour (a CSS colour). */
  color: string;
  /** The app's logo file, or `null` when it has none. */
  iconSrc: string | null;
  /** The app's profile page ("/apps/navi"); null for an app without one. */
  href: string | null;
  /** Its piles larger than 0.00005 of own money. */
  lines: SpreadLine[];
}

/** A button that opens an app in a new tab. */
export interface OpenLink {
  /** The protocol id. */
  protocol: string;
  /** "Open NAVI". */
  text: string;
  /** The app's site (open with target _blank, rel noopener noreferrer). */
  href: string;
}

/** The position panel: amount, leverage, figures, piles and the apps to open. */
export interface PositionView {
  /** "Your position". */
  heading: string;
  /** "Preview". */
  pill: string;
  /** The amount field. */
  amount: AmountView;
  /** The leverage slider. */
  leverage: LeverageView;
  /** The position's net APR, raw: a fraction per year. */
  netAprValue: number;
  /** "At ×1 there is no loan: this is a plain USDC deposit on Scallop."; `null` with a loan. */
  plainText: string | null;
  /** Net APR, with a warning when the position does not fit or moves the rates by more than a tenth. */
  netApr: PositionFact;
  /** What the position earns a year. */
  earn: {
    /** "You earn a year". */
    label: string;
    /** The yearly earnings in the first coin. */
    coins: number;
    /** `coins` as shown with the coin: "474.02 USDC"; "less than $0.01" for less. */
    text: string;
    /** The yearly earnings in dollars. */
    usd: number;
    /** `usd` as shown: "$473.95"; `null` where `text` says it. */
    usdText: string | null;
  };
  /** The amount is more than the loop takes: what it would pay is not shown. `null` when it fits. */
  tooLarge: TooLargeView | null;
  /** The opening cost; `null` when opening costs nothing and makes no swap. */
  openingCost: OpeningCostView | null;
  /** When the loop overtakes a plain deposit; `null` without a loan, an amount, or one that fits. */
  payback: PaybackView | null;
  /** The health factor. */
  health: HealthView;
  /** Where each borrowing position is liquidated. */
  liquidations: LiquidationFact[];
  /** "Where the money sits". */
  spreadHeading: string;
  /** The piles per app, in the order money reaches them. */
  spread: SpreadApp[];
  /** The buttons that open the apps. */
  open: OpenLink[];
  /** The line under them. */
  openFine: string;
}

/** The net APR's warning: the position's size moves the rates; `null` otherwise. */
export function netAprWarning(loop: Strategy, base: Strategy | null, ownUsd: number): string | null {
  if (base === null || !(ownUsd > base.amountUsd) || !movesRates(loop.netApr, base.netApr)) return null;
  return `A position this large changes the pool's economics. With ${LISTED_LOOP_TEXT} it pays ${percent(base.netApr)}%.`;
}

/** Why the loop takes no more than `most` dollars of own money, in the order the limits are met. */
function limitReason(loop: Strategy, most: number): string {
  if (loop.roomLimitUsd === most) return 'A pool it needs has no room for more.';
  const tightest = loop.swaps.find((swap) => swap.limitUsd !== null && swap.limitUsd / swap.multiple === most);
  if (loop.swapLimitUsd === most && tightest?.via === 'mint') return 'The Ember vault it buys into has no room for more.';
  if (loop.swapLimitUsd === most) return loop.swaps.some((swap) => swap.routeEnds) ? 'No swap route into it takes more in one go.' : 'We price no larger swap into it.';
  if (loop.exit?.reason === 'cost') return 'Closing a larger position would cost over 1% of your money more.';
  if (loop.exit?.swap?.via === 'atomic') return "Ember Atomic's reserve, the way out, buys no more at once.";
  return loop.exit?.reason === 'route' ? 'No swap route out of it takes more in one go.' : 'We price no larger swap out of it.';
}

/** What stands in place of the yield when the loop does not take `ownUsd` dollars; `null` when it does. */
export function tooLargeView(loop: Strategy, ownUsd: number, priceUsd: number): TooLargeView | null {
  const most = mostThatFits(loop);
  if (most === null || fitsAmount(loop, ownUsd)) return null;
  if (most < 1) return { text: `Does not fit. ${limitReason(loop, most)}`, fill: null };
  const upTo = upToUsd(most);
  return {
    text: `Does not fit. Most that fits at this leverage: ${upTo}. ${limitReason(loop, most)}`,
    // A little under the limit, which moves with every refresh.
    fill: { label: `Use ${upTo}`, amountText: startingAmount(priceUsd, most * 0.995, 3) },
  };
}

/** What a loop costs to open and to close, against what it earns over a plain deposit of its start coin. */
export interface Payback {
  /** Opening and closing together, a fraction of own money (swaps without a quote guessed). */
  cost: number;
  /** Days until the loop has earned more than the deposit would have; `null` when it never does. */
  days: number | null;
  /**
   * When the first bonus ends (ms) of those that bring at least half of the loop's lead over the
   * deposit and end before those days are over; `null` when the lead does not hang on them.
   */
  bonusEndsAtMs: number | null;
  /** What the first year pays at today's rates, both costs taken off: a fraction of own money. */
  firstYear: number;
}

/** The counted APR of the bonus programs a holding gets that end before `atMs`, and the first end. */
function endingRewards(held: Holding, rates: SiteRates, atMs: number): { apr: number; firstEndMs: number } {
  const leg = held.rewardApr === 0 ? undefined : rates.legs.find((candidate) => candidate.protocol === held.protocol && candidate.coinType === held.coinType);
  const side = held.side === 'deposit' ? 'supply' : 'borrow';
  const ending = (leg?.rewards ?? []).filter((reward) => reward.side === side && reward.endsAtMs !== null && reward.endsAtMs < atMs);
  return { apr: ending.reduce((sum, reward) => sum + held.multiple * (reward.countedApr ?? 0), 0), firstEndMs: Math.min(...ending.map((reward) => reward.endsAtMs!)) };
}

/** When `loop`, at its own amount, overtakes a plain deposit of its start coin with its costs taken off. */
export function paybackOf(loop: Strategy, rates: SiteRates): Payback {
  const closing = closeSwapCostOf(loop, rates).cost ?? loop.swaps.reduce((sum, swap) => sum + swap.multiple * UNQUOTED_SWAP_COST, 0);
  const cost = openCostOf(loop) + closing;
  const lead = loop.netApr - Math.max(0, plainOf(loop, rates));
  const days = lead > 0 ? (cost / lead) * 365 : null;
  const firstYear = loop.netApr - cost;
  if (days === null) return { cost, days, bonusEndsAtMs: null, firstYear };
  const byMs = rates.updatedAtMs + days * DAY_MS;
  const ending = loop.holdings.map((held) => endingRewards(held, rates, byMs));
  // The deposit loses the bonus of the coin it shares with the loop as well.
  const first = loop.holdings[0]!;
  const plain = strategyAt(`deposit:${first.protocol}.${first.symbol}`, rates, 1, loop.amountUsd)?.holdings[0];
  const lost = ending.reduce((sum, { apr }) => sum + apr, 0) - (plain ? endingRewards(plain, rates, byMs).apr : 0);
  return { cost, days, bonusEndsAtMs: lost >= lead / 2 ? Math.min(...ending.map(({ firstEndMs }) => firstEndMs)) : null, firstYear };
}

/** Days in words: "a day", "64 days", "about 3 years". */
function daysText(days: number): string {
  if (days <= 1) return 'a day';
  return days < 730 ? `${Math.ceil(days)} days` : `about ${Math.round(days / 365)} years`;
}

/** The payback fact of the position; `null` without a loan or an amount. */
export function paybackView(loop: Strategy, rates: SiteRates): PaybackView | null {
  if (loop.kind === 'deposit' || !(loop.amountUsd > 0)) return null;
  const { cost, days, bonusEndsAtMs, firstYear } = paybackOf(loop, rates);
  const text = days === null ? LOOP_COPY.paybackNever : cost < 0.00005 ? LOOP_COPY.paybackAtOnce : `after ${daysText(days)}`;
  return {
    label: LOOP_COPY.payback,
    text,
    note: `first year ${percent(firstYear)}%, opening and closing taken off`,
    risk: days === null || bonusEndsAtMs !== null,
    warning: bonusEndsAtMs === null ? null : `Its bonus is funded only until ${dayText(bonusEndsAtMs, true)}.`,
  };
}

/**
 * The line under the dated answer when the loop may never earn its costs back: the bonuses that
 * bring at least half of its lead over a plain deposit end before that lead covers opening and
 * closing it. `null` otherwise.
 */
export function paybackCaution(loop: Strategy, rates: SiteRates): string | null {
  const { cost, days, bonusEndsAtMs } = paybackOf(loop, rates);
  if (days === null || bonusEndsAtMs === null) return null;
  const about = loop.swaps.some((swap) => swap.cost === null) ? '~' : '';
  return `Opening and closing it costs ${about}${percent(cost)}% of your money: at today's rates it needs ${daysText(days)} to beat a plain ${loop.holdings[0]!.symbol} deposit, and its bonus is funded only until ${dayText(bonusEndsAtMs, true)}. If it is not renewed, the loop may never get there.`;
}

/** The opening cost figure; `null` when the position costs nothing to open and makes no swap. */
export function openingCostView(loop: Strategy, rates: SiteRates): OpeningCostView | null {
  if (!(loop.openCost > 0 || loop.swaps.length > 0)) return null;
  const warning = swapWarning(loop);
  const closing = loop.swaps.length > 0 ? closeText(loop, rates) : null;
  // The two parts add up to the cost as printed.
  const [borrowFee, swap] = partsAddingUp([loop.borrowFeeCost, loop.swapCost], loop.openCost) as [number, number];
  return {
    label: LOOP_COPY.openingCost,
    closingHint: closing?.hint ?? null,
    closingText: closing?.short ?? null,
    value: openCostOf(loop),
    text: openCostText(loop),
    warning: loop.borrowFeeCost > 0 ? null : warning,
    breakdown:
      loop.borrowFeeCost > 0 && loop.swaps.length > 0
        ? loop.swaps.every((swap) => swap.cost !== null)
          ? {
              quoted: true,
              borrowFeeText: `${percent(borrowFee)}% borrow fee`,
              joiner: ' + ',
              swapText: `${percent(swap)}% ${loop.swaps.every((made) => made.via === 'mint') && swap === 0 ? 'mint' : 'swap'}`,
              swapWarning: warning,
            }
          : { quoted: false, text: 'borrow fee + swap, not quoted now' }
        : null,
  };
}

/** Dollars with a true minus before the sign for a loss: "−$5,285.95". */
function signedUsd(value: number): string {
  return value < 0 ? `−$${money(-value)}` : `$${money(value)}`;
}

/**
 * The position panel for the position at the amount typed (`loop`), next to the loop at its
 * highest leverage (`top`). `refusals` counts the amounts the field has just refused in a row;
 * `askedLeverage` is what a link asked for when the loop takes less now.
 */
export function positionView(
  top: Strategy,
  loop: Strategy,
  base: Strategy | null,
  rates: SiteRates,
  amountText: string,
  amount: number,
  ownUsd: number,
  refusals = 0,
  askedLeverage: number | null = null,
): PositionView {
  const first: Holding = top.holdings[0]!;
  const opening = strategyAt(top.id, rates, openingLevel(top))?.leverage ?? top.leverage;
  // A factor beyond any meaningful range (a loan of almost nothing, as at ×1) reads as no debt: ∞.
  const health = shownHealth(healthOf(loop));
  const alone = loop.kind === 'deposit';
  const earnUsd = ownUsd * loop.netApr;
  const underCent = earnUsd > 0 && earnUsd < 0.01;
  const tooLarge = tooLargeView(loop, ownUsd, priceOf(first, rates));
  return {
    heading: LOOP_COPY.positionHeading,
    pill: LOOP_COPY.positionPill,
    amount: {
      label: LOOP_COPY.amountLabel,
      text: amountText,
      shown: amountShown(amountText),
      amount,
      symbol: first.symbol,
      iconSrc: coinIconSrc(first.symbol),
      usd: ownUsd,
      usdText: signedUsd(ownUsd),
      note: amountFieldNote(amountText, refusals),
      refusals,
    },
    leverage: {
      label: LOOP_COPY.leverageLabel,
      value: loop.leverage,
      text: `×${loop.leverage.toFixed(2)}`,
      min: 1,
      max: top.leverage,
      step: 0.01,
      minText: '×1.0',
      maxText: `×${top.leverage.toFixed(1)}`,
      fill: (loop.leverage - 1) / (top.leverage - 1 || 1),
      opening,
      note:
        askedLeverage !== null
          ? `The link asks for ×${askedLeverage.toFixed(2)}. The most this loop takes now is ×${top.leverage.toFixed(2)}.`
          : loop.leverage === opening && opening < top.leverage
            ? `Set to a health factor of ${OPENING_HEALTH}, not to the most this loop takes, ×${top.leverage.toFixed(1)}.`
            : null,
    },
    netAprValue: loop.netApr,
    plainText: alone ? plainDepositText(loop) : null,
    netApr: {
      label: LOOP_COPY.netApr,
      text: tooLarge ? LOOP_COPY.noFigure : `${percent(loop.netApr)}%`,
      note: ownUsd > 0 && !tooLarge ? LOOP_COPY.netAprNote : null,
      warning: tooLarge ? null : netAprWarning(loop, base, ownUsd),
    },
    tooLarge,
    earn: {
      label: LOOP_COPY.earnYear,
      coins: amount * loop.netApr,
      text: tooLarge ? LOOP_COPY.noFigure : underCent ? LOOP_COPY.underCent : `${coins(amount * loop.netApr)} ${first.symbol}`,
      usd: earnUsd,
      usdText: underCent || tooLarge ? null : signedUsd(earnUsd),
    },
    openingCost: openingCostView(loop, rates),
    payback: tooLarge ? null : paybackView(loop, rates),
    health: { label: LOOP_COPY.healthFactor, value: health, text: healthText(health), tone: toneOf(health), note: alone ? LOOP_COPY.healthNoLoan : LOOP_COPY.healthNote },
    liquidations: liquidationsOf(loop, rates).map((liquidation) => liquidationFact(loop, liquidation)),
    spreadHeading: LOOP_COPY.spreadHeading,
    spread: loop.protocols.map((protocol) => ({
      protocol,
      name: appOf(protocol).name,
      color: appOf(protocol).color,
      iconSrc: appIconSrc(protocol),
      href: appHrefOf(protocol),
      lines: loop.holdings
        .filter((held) => held.protocol === protocol && held.multiple > 0.00005)
        .map((held) => {
          const amountHeld = (ownUsd * held.multiple) / priceOf(held, rates);
          return {
            key: `${held.side}${held.symbol}`,
            side: held.side,
            label: held.side === 'debt' ? 'Borrowed' : 'Deposited',
            amount: amountHeld,
            text: `${coins(amountHeld)} ${held.symbol}`,
            symbol: held.symbol,
          };
        }),
    })),
    open: loop.protocols.map((protocol) => {
      const first = loop.holdings.find((holding) => holding.protocol === protocol && holding.side === 'deposit');
      return { protocol, text: `Open ${appOf(protocol).name}`, href: first ? marketUrlOf(protocol, first, 'deposit') : appOf(protocol).url };
    }),
    openFine: LOOP_COPY.openFine,
  };
}

/** A leverage and what is printed at it: "×3" over the slide rule, "18.00%" under it. */
export interface LoopRuleMark {
  value: number;
  text: string;
}

/** A stretch of leverage where the health turns watch or tight. */
export interface LoopRuleZone {
  from: number;
  to: number;
  tone: 'watch' | 'tight';
}

/**
 * The slide rule's engraving for a loop: whole leverages over the rule (and the highest), the APR
 * `LISTED_LOOP_USD` gets read off under it at those leverages, and the stretches where the health turns
 * watch or tight (the core's tones). The health falls as the share borrowed grows, one to one, so
 * the level of a health is the health at the highest leverage over it.
 */
export function loopRule(id: string, rates: SiteRates, max: number): { marks: LoopRuleMark[]; scale: LoopRuleMark[]; zones: LoopRuleZone[] } {
  const every = max > 12 ? 2 : 1;
  const wholes: number[] = [];
  for (let v = 1; v <= max + 1e-9; v += every) wholes.push(v);
  const marks: LoopRuleMark[] = wholes.map((value) => ({ value, text: `×${value}` }));
  if (max - wholes[wholes.length - 1]! > 0.25 * every) marks.push({ value: max, text: `×${max.toFixed(1)}` });
  const scale: LoopRuleMark[] = marks.flatMap((mark) => {
    const level = mark.value >= max - 0.005 ? 1 : mark.value <= 1 ? 0 : levelForLeverage(id, rates, mark.value);
    const loop = strategyAt(id, rates, level, LISTED_LOOP_USD);
    return loop ? [{ value: mark.value, text: `${percent(loop.netApr)}%` }] : [];
  });
  const top = strategyAt(id, rates, 1);
  const health = top ? healthOf(top) : Infinity;
  const leverageAt = (at: number) => (health >= at ? max : (strategyAt(id, rates, health / at)?.leverage ?? max));
  const [watchFrom, tightFrom] = [leverageAt(CALM_FROM), leverageAt(WATCH_FROM)];
  const zones: LoopRuleZone[] = [
    { from: watchFrom, to: tightFrom, tone: 'watch' },
    { from: tightFrom, to: max, tone: 'tight' },
  ];
  return { marks, scale, zones: zones.filter((zone) => zone.to > zone.from) };
}

/** The health factor the calculator opens at, where the highest leverage leaves less: 1.25, the least that reads as calm. */
export const OPENING_HEALTH = CALM_FROM;

/**
 * The level the calculator opens at: 1, the highest leverage, for a loop whose health is
 * `OPENING_HEALTH` or better there (`top`), else the level at which it is that. The health falls as
 * the share borrowed grows, one to one.
 */
export function openingLevel(top: Strategy): number {
  const health = healthOf(top);
  // A hair under, so that rounding does not leave the health a hair short of calm.
  return health >= OPENING_HEALTH ? 1 : (health / OPENING_HEALTH) * (1 - 1e-9);
}

/** The level for a leverage picked on the slider: the top end snaps to level 1 (the highest leverage), the low end to 0 (no loan). */
export function levelForSlider(id: string, rates: SiteRates, top: Strategy, wanted: number): number {
  if (wanted < 1.005) return 0;
  return wanted >= top.leverage - 0.005 ? 1 : levelForLeverage(id, rates, wanted);
}

/**
 * The level for the leverage a link asks for, the highest when the loop takes less now. `null` for
 * the one the page opens at anyway, to the two decimals a link carries: it is left there, and not a
 * hair above it, where the health already reads as a word worse.
 */
export function levelAsked(id: string, rates: SiteRates, top: Strategy, asked: number): number | null {
  const opening = strategyAt(id, rates, openingLevel(top))?.leverage;
  if (opening !== undefined && Math.abs(asked - opening) <= 0.00501) return null;
  return levelForSlider(id, rates, top, Math.min(asked, top.leverage));
}

/** What `coins` of `symbol` in `protocol` are worth in dollars, at the app's price; a coin without a market counts as a dollar. */
export function pileUsd(rates: SiteRates, protocol: string, symbol: string, coins: number): number {
  const leg = rates.legs.find((candidate) => candidate.protocol === protocol && candidate.symbol === symbol);
  return coins * (leg ? leg.priceUsd * (leg.valueRatio ?? 1) : 1);
}
