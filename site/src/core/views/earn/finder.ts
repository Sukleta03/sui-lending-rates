import { amountOf, shortUsd, SMALLEST_SHOWN_APR, upToUsd, type SiteCoin, type SiteOffer, type SiteRates } from '../../backend.ts';
import { appHrefOf, appOf, homeOf, marketLinkOf, marketNote, marketUrlOf, protocolOf, OFF_RECORD_APPS, type AppLink } from '../../data/apps.ts';
import { comparable, startingAmount, coinHrefOf } from '../../data/coins.ts';
import { hasRoom, offersAtSize } from '../../data/deposit-size.ts';
import { coins, money, percent, stamp } from '../../data/format.ts';
import { partsAddingUp } from '../../data/parts.ts';
import { coinNotes, splitText, todayText } from '../../data/words.ts';
import { FINDER_TEXT } from './copy.ts';

/**
 * The coin finder of /earn: "I have this much of this coin: where it earns the most and how much that
 * is", and how an offer's rate splits into its parts. Numbers, words and rules only, no markup.
 */

/** The amount in the field when there is no coin to price it by, as typed text (see `finderStartingAmount`). */
export const FINDER_DEFAULT_AMOUNT = '1000';

/** Shortest bar in the finder's list of apps, in percent of the best app's bar, so that a tiny rate still shows. */
export const FINDER_BAR_MIN_PERCENT = 3;

/** How an offer's rate splits into regular interest and bonus rewards. */
export interface OfferSplitView {
  /** Regular interest, a fraction per year. */
  interestApr: number;
  /** Regular interest in percent with two decimals, without the % sign: "4.12". */
  interestAprText: string;
  /** Bonus rewards, a fraction per year. */
  rewardApr: number;
  /** Bonus rewards in percent with two decimals, without the % sign. */
  rewardAprText: string;
  /** False when the rewards are below `SMALLEST_SHOWN_APR`: `text` then says there are none. */
  hasRewards: boolean;
  /**
   * Growth of the coin's own price, a fraction per year (a dollar token that earns by it: USDY,
   * eEARN); part of the total, though the app does not pay it. 0 when there is none.
   */
  tokenApr: number;
  /** The price growth in percent with two decimals, without the % sign. */
  tokenAprText: string;
  /** True when the rate has a price growth part (`tokenApr` not 0). */
  hasGrowth: boolean;
  /** The split in words: "Interest 4.12% + bonus rewards 1.30%", "Interest 1.52% + price growth 4.09%" or "All of it is regular interest, no bonus rewards.". */
  text: string;
  /** "7.72% today": the whole rate as the app pays it now, where a bonus is counted in part; null otherwise. */
  todayText: string | null;
}

/**
 * The split of `offer` into interest and rewards. The parts' texts are rounded so that they add up
 * to the total as printed (`partsAddingUp`); a reward too small to show is counted in the interest.
 */
export function offerSplit(offer: SiteOffer): OfferSplitView {
  const hasRewards = !(offer.rewardApr < SMALLEST_SHOWN_APR);
  const tokenApr = offer.tokenApr ?? 0;
  const [interest, reward, growth] = partsAddingUp(
    [offer.interestApr + (hasRewards ? 0 : offer.rewardApr), hasRewards ? offer.rewardApr : 0, tokenApr],
    offer.totalApr,
  ) as [number, number, number];
  return {
    interestApr: offer.interestApr,
    interestAprText: percent(interest),
    rewardApr: offer.rewardApr,
    rewardAprText: percent(hasRewards ? reward : offer.rewardApr),
    hasRewards,
    tokenApr,
    tokenAprText: percent(growth),
    hasGrowth: tokenApr !== 0,
    text: splitText({ ...offer, interestApr: interest, rewardApr: reward, tokenApr: growth }),
    todayText: todayText(offer.todayApr),
  };
}

/** One app's offer for a coin, as a bar against the best offer. */
export interface OfferBarView {
  /** The offer's app or side market id. */
  protocol: string;
  /** The app's or market's name ("NAVI", "NAVI · vSUI/USDC"). */
  name: string;
  /** What a side market is and what backs its loans (`marketNote`); null for an app's main one. */
  marketText: string | null;
  /** The profile page of the app the offer belongs to: "/apps/navi" (the list of apps for an app without one). */
  href: string;
  /** True for the first offer, the best one. */
  best: boolean;
  /** Its total rate, interest and rewards, a fraction per year. */
  apr: number;
  /** Its total rate in percent with two decimals, without the % sign. */
  aprText: string;
  /** Its total rate as a fraction of the best offer's (1 for the best). */
  shareOfBest: number;
  /** The bar's length in percent of the best one's, at least the minimum the list uses. */
  barPercent: number;
  /**
   * True when its bonus rewards are paid off the chain (`OFF_RECORD_APPS`) and so are missing from
   * the daily record: its history line is interest only.
   */
  rewardsOffRecord: boolean;
  /** The total split into interest and rewards. */
  split: OfferSplitView;
  /** "no deposit limit", or "room left $1.2M". */
  roomText: string;
  /** The way to the coin's market in the app: "Deposit". */
  open: AppLink;
}

function offerBars(coin: SiteCoin, offers: readonly SiteOffer[], minPercent: number): OfferBarView[] {
  const best = offers[0]!;
  return offers.map((offer, place) => ({
    protocol: offer.protocol,
    name: protocolOf(offer).name,
    marketText: marketNote(offer.protocol),
    href: appHrefOf(offer.protocol) ?? '/apps',
    best: place === 0,
    apr: offer.totalApr,
    aprText: percent(offer.totalApr),
    shareOfBest: offer.totalApr / best.totalApr,
    barPercent: Math.max(minPercent, (offer.totalApr / best.totalApr) * 100),
    rewardsOffRecord: OFF_RECORD_APPS.includes(homeOf(offer.protocol)) && !(offer.rewardApr < SMALLEST_SHOWN_APR),
    split: offerSplit(offer),
    roomText: offer.roomUsd === null ? FINDER_TEXT.noLimit : `${FINDER_TEXT.roomLeft} ${upToUsd(offer.roomUsd)}`,
    open: marketLinkOf(offer.protocol, coin, 'deposit'),
  }));
}

/** A coin button of the finder. */
export interface CoinChoiceView {
  /** The coin's symbol, also the button's text. */
  symbol: string;
  /** True for the coin the finder shows (aria-pressed). */
  selected: boolean;
}

/** What an amount earns in a year at a rate. */
export interface EarningsView {
  /** Coins earned in a year. */
  earned: number;
  /** Coins earned, two decimals with thousands grouped ("1,234.56"), or four significant digits below 1 ("0.0004116"). */
  earnedText: string;
  /** The same in dollars at the coin's price. */
  earnedUsd: number;
  /** Dollars, two decimals with thousands grouped, without the $ sign. */
  earnedUsdText: string;
}

/** What `held` coins earn in a year at `apr` (a fraction per year) and `priceUsd`. */
export function finderEarnings(held: number, apr: number, priceUsd: number): EarningsView {
  const earned = held * apr;
  return { earned, earnedText: coins(earned), earnedUsd: earned * priceUsd, earnedUsdText: money(earned * priceUsd) };
}

/** The finder for one coin and one amount. */
export interface FinderView {
  /** The coins to pick from, every comparable coin, largest first: a cut would hide the small ones (USDY), whose notes matter. */
  choices: CoinChoiceView[];
  /** The picked coin's symbol, shown beside the amount field and after the earned amount. */
  symbol: string;
  /** The address of the coin's own page ("/earn/usdc"); null when it has none (`coinHrefOf`). */
  pageHref: string | null;
  /** The picked coin's price in dollars. */
  priceUsd: number;
  /** The amount field's text, as typed. */
  amount: string;
  /** The amount as a number of coins; 0 for none. */
  held: number;
  /**
   * The id of the best offer's app or market for the amount held: the first offer, by the rate that amount gets, with room
   * for all of it (`pickOffer`). It changes when another app becomes best.
   */
  bestProtocol: string;
  /** The best total rate, a fraction per year. */
  apr: number;
  /** The best total rate in percent with two decimals, without the % sign: "75.72". Every rate of the finder is what the amount held gets. */
  aprText: string;
  /** The name of the best offer's app or market: "a year on NAVI". */
  appName: string;
  /** What the held amount earns in a year at the best rate. */
  earnings: EarningsView;
  /** The dollars of `earnings` in brackets, as shown after "a year": "(≈ $110.32)"; at the final rate, not the animated one. */
  earnedUsdNote: string;
  /** The whole earnings line: "You would earn about 110.34 USDC a year (≈ $110.32)"; at the final rate. */
  earnText: string;
  /** The best offer's split into interest and rewards. */
  split: OfferSplitView;
  /** Every app's offer for the coin at the amount held, best first. */
  offers: OfferBarView[];
  /** "Your money lowers this rate: a small deposit gets 15.12%."; null when the printed rate is the same. */
  loweredText: string | null;
  /** The deposit button's text: "Deposit on NAVI". */
  depositLabel: string;
  /** The deposit button's address: the coin's market in the app, opened in a new tab (rel noopener noreferrer). */
  depositHref: string;
  /** The name of the app whose site the button opens (the app a side market belongs to). */
  homeName: string;
  /** "Opens NAVI's own site." */
  opensText: string;
  /** Dollars that can still be deposited with the best offer; null when its pool has no cap. */
  roomUsd: number | null;
  /** The amount held in dollars at the coin's price. */
  heldUsd: number;
  /** False when no offer has room for the amount held: the best offer is then the top rate. */
  fits: boolean;
  /**
   * "No deposit limit there.", "Room left there: $1.2M." or, when no offer has room for the amount
   * held, "Only $19K of room left there, less than your $96K."
   */
  roomText: string;
  /**
   * When the best offer for the amount is not the top rate because that pool is too full: "Current
   * pays 1.96%, but only $19K of room is left there."; null otherwise.
   */
  skippedText: string | null;
  /** When the rates were published, ms. */
  updatedAtMs: number;
  /** "Rates as of 10 Dec, 17:01 UTC." */
  asOfText: string;
  /** The whole note under the button: `opensText`, `roomText` and `asOfText` joined by spaces. */
  note: string;
  /** Facts about the coin to read before depositing (who posts its share price, whom its issuer does not sell to), each a sentence; often none. */
  coinNotes: string[];
}

/** A `FinderView` without the rates' time and the words that print it. */
export type FinderFigures = Omit<FinderView, 'updatedAtMs' | 'asOfText' | 'note'>;

/**
 * The best offer for `heldUsd` dollars: the first of `offers` (best rate first) with room for all of
 * it, its pool uncapped or with at least that much room left; null when none has room.
 */
export function pickOffer(offers: readonly SiteOffer[], heldUsd: number): SiteOffer | null {
  return offers.find((offer) => hasRoom(offer, heldUsd)) ?? null;
}

/**
 * The finder over `rates` for the coin `selected` (falls back to the largest coin when it is not
 * among the choices) and the typed `amount`; null when there is no coin to compare.
 */
export function finderView(rates: SiteRates, selected: string | null, amount: string): FinderView | null {
  const choices = comparable(rates);
  const coin = choices.find((choice) => choice.symbol === selected) ?? choices[0];
  if (!coin || coin.offers.length === 0) return null;
  const held = amountOf(amount);
  const heldUsd = held * coin.priceUsd;
  const offers = offersAtSize(rates, coin, heldUsd);
  const top = offers[0]!;
  const picked = pickOffer(offers, heldUsd);
  const best = picked ?? top;
  const smallApr = coin.offers.find((offer) => offer.protocol === best.protocol)!.totalApr;
  const app = protocolOf(best);
  const homeName = appOf(homeOf(best.protocol)).name;
  const opensText = `Opens ${homeName}'s own site.`;
  const roomText =
    best.roomUsd === null
      ? 'No deposit limit there.'
      : picked
        ? `Room left there: ${upToUsd(best.roomUsd)}.`
        : `Only ${upToUsd(best.roomUsd)} of room left there, less than your ${shortUsd(heldUsd)}.`;
  const skippedText =
    best !== top && top.roomUsd !== null
      ? `${protocolOf(top).name} pays ${percent(top.totalApr)}%, but only ${upToUsd(top.roomUsd)} of room is left there.`
      : null;
  const earnings = finderEarnings(held, best.totalApr, coin.priceUsd);
  const earnedUsdNote = `(≈ $${earnings.earnedUsdText})`;
  const figures: FinderFigures = {
    choices: choices.map((choice) => ({ symbol: choice.symbol, selected: choice.symbol === coin.symbol })),
    symbol: coin.symbol,
    pageHref: coinHrefOf(coin.coinType, rates),
    priceUsd: coin.priceUsd,
    amount,
    held,
    bestProtocol: best.protocol,
    apr: best.totalApr,
    aprText: percent(best.totalApr),
    appName: app.name,
    earnings,
    earnedUsdNote,
    earnText: `${FINDER_TEXT.earnBefore} ${earnings.earnedText} ${coin.symbol} ${FINDER_TEXT.earnAfter} ${earnedUsdNote}`,
    split: offerSplit(best),
    offers: offerBars(coin, offers, FINDER_BAR_MIN_PERCENT),
    loweredText: smallApr <= best.totalApr || percent(smallApr) === percent(best.totalApr) ? null : `Your money lowers this rate: a small deposit gets ${percent(smallApr)}%.`,
    depositLabel: `Deposit on ${app.name}`,
    depositHref: marketUrlOf(best.protocol, coin, 'deposit'),
    homeName,
    opensText,
    roomUsd: best.roomUsd,
    heldUsd,
    fits: picked !== null,
    roomText,
    skippedText,
    coinNotes: coinNotes(coin),
  };
  return finderAt(figures, rates.updatedAtMs);
}

/**
 * The finder for the same coin with no amount, at the rate the tables print: what a picture without
 * the visitor's amounts shows.
 */
export function startingView(rates: SiteRates, view: FinderView): FinderView {
  const standard = finderView(rates, view.symbol, '');
  return standard === null ? view : finderAt(standard, view.updatedAtMs);
}

/**
 * `view` as of the rates published at `atMs`: the same figures with the time's words (`asOfText`,
 * `note`) for that time; `view` itself when it is already at that time. A refresh that changes only
 * the time costs no more than this.
 */
export function finderAt(view: FinderFigures | FinderView, atMs: number): FinderView {
  if ('updatedAtMs' in view && view.updatedAtMs === atMs) return view;
  const asOfText = `Rates as of ${stamp(atMs)}.`;
  return { ...view, updatedAtMs: atMs, asOfText, note: `${view.opensText} ${view.roomText} ${asOfText}` };
}

/**
 * The amount in the field before the visitor types: about $1,000 of `coin` (`startingAmount`, as on
 * a loop page), so that a coin worth $95,000 starts at 0.011 and not at 1000 coins.
 */
export function finderStartingAmount(coin: SiteCoin | undefined): string {
  return coin ? startingAmount(coin.priceUsd) : FINDER_DEFAULT_AMOUNT;
}

/** The finder's coin and every app's offer for it, best first, as `FinderView` has them. */
export interface FinderOffersView {
  /** The picked coin's symbol. */
  symbol: string;
  /** Every app's offer for the coin, best first. */
  offers: OfferBarView[];
}

/** The coin picked in the finder and its offers over `rates`; null when there is no coin to compare. */
export function finderOffersView(rates: SiteRates, selected: string | null): FinderOffersView | null {
  const choices = comparable(rates);
  const coin = choices.find((choice) => choice.symbol === selected) ?? choices[0];
  if (!coin || coin.offers.length === 0) return null;
  return { symbol: coin.symbol, offers: offerBars(coin, coin.offers, FINDER_BAR_MIN_PERCENT) };
}

/** The coin `symbol` and its offers over `rates`, whatever the finder shows; null when no app offers it. */
export function coinOffersView(rates: SiteRates, symbol: string): FinderOffersView | null {
  const coin = rates.coins.find((candidate) => candidate.symbol === symbol);
  if (!coin || coin.offers.length === 0) return null;
  return { symbol: coin.symbol, offers: offerBars(coin, coin.offers, FINDER_BAR_MIN_PERCENT) };
}
