import type { SiteCoin, SiteRates } from '../../backend.ts';
import { appHrefOf, protocolOf } from '../../data/apps.ts';
import { comparable, coinHrefOf, coinSlugOf } from '../../data/coins.ts';
import { LARGE_DEPOSIT_TEXT, lowerLargeOffer } from '../../data/deposit-size.ts';
import { kindLabel, percent, type DatedText } from '../../data/format.ts';
import { coinNotes } from '../../data/words.ts';
import { type OfferSplitView, offerSplit } from './finder.ts';

/**
 * The cards of the largest coins and their best rates, which the home page lists too, the rate board
 * at the head of /earn and the page's dated sentence. Numbers, words and rules only, no markup.
 */

/** How many rate cards the page shows: the first coins of `cardCoins`. */
export const RATE_CARDS = 6;

/** A rate card: one coin and what it pays at best. */
export interface RateCardView {
  /** The coin's symbol. */
  symbol: string;
  /** The coin's type. */
  coinType: string;
  /** The coin's kind in words: "Stablecoin", "Network coin". */
  kindText: string;
  /** The best total rate, a fraction per year. */
  apr: number;
  /** The best total rate in percent with two decimals, without the % sign. */
  aprText: string;
  /** The best offer's app or market id. */
  protocol: string;
  /** The best offer's app or market name. */
  appName: string;
  /** The coin's own page ("/earn/usdc"); null when it has none. */
  coinHref: string | null;
  /** The profile page of the best offer's app ("/apps/navi"); null when it has none. */
  appHref: string | null;
  /** The best offer's split into interest and rewards. */
  split: OfferSplitView;
  /** What a $100K deposit gets at most, where that is another place or noticeably less; null otherwise. */
  large: { aprText: string; appName: string; text: string } | null;
  /** Facts about the coin, each a sentence (see `FinderView.coinNotes`); often none. */
  coinNotes: string[];
}

/**
 * The coins the cards are made of: every comparable coin, largest first, but one staking token of
 * SUI, the one that pays the most, in the place of the largest. They all earn the same staking, so
 * a card each would say it three times and push other coins off; which pays most is the question.
 */
function cardCoins(rates: SiteRates): SiteCoin[] {
  const coins = comparable(rates);
  const staking = coins.filter((coin) => coin.kind === 'staked-sui');
  const best = staking.reduce<SiteCoin | undefined>((top, coin) => (top === undefined || coin.offers[0]!.totalApr > top.offers[0]!.totalApr ? coin : top), undefined);
  return coins.flatMap((coin) => (coin.kind !== 'staked-sui' ? [coin] : coin === staking[0] ? [best!] : []));
}

/** The rate cards over `rates`: the first `RATE_CARDS` of `cardCoins`. */
export function rateCardsView(rates: SiteRates): RateCardView[] {
  return cardCoins(rates)
    .slice(0, RATE_CARDS)
    .map((coin) => {
      const best = coin.offers[0]!;
      const large = lowerLargeOffer(rates, coin);
      const largeApr = large && percent(large.totalApr);
      return {
        symbol: coin.symbol,
        coinType: coin.coinType,
        kindText: kindLabel(coin),
        apr: best.totalApr,
        aprText: percent(best.totalApr),
        protocol: best.protocol,
        appName: protocolOf(best).name,
        coinHref: coinHrefOf(coin.coinType, rates),
        appHref: appHrefOf(best.protocol),
        split: offerSplit(best),
        large: large && { aprText: largeApr!, appName: protocolOf(large).name, text: `${LARGE_DEPOSIT_TEXT}: ${largeApr}% on ${protocolOf(large).name}` },
        coinNotes: coinNotes(coin),
      };
    });
}

/** The card that pays the most, the first of equals; undefined without cards. */
function bestCardOf(cards: readonly RateCardView[]): RateCardView | undefined {
  return cards.reduce<RateCardView | undefined>((top, card) => (top === undefined || card.apr > top.apr ? card : top), undefined);
}

/**
 * The best deposit among the rate cards (the largest coins), and the card of `coin` when it is
 * another one: what the dated sentences of /earn and the home page name. Null without cards.
 */
export function bestDeposits(rates: SiteRates, coin: string): { best: RateCardView; named: RateCardView | undefined } | null {
  const cards = rateCardsView(rates);
  const best = bestCardOf(cards);
  if (best === undefined) return null;
  return { best, named: cards.find((card) => card.symbol === coin && card !== best) };
}

/**
 * After a sentence that names the best rates of `cards`: " A $100K deposit in one place gets less: 6.72% for USDC
 * on NAVI · WBTC/USDC."; empty when it gets about the same.
 */
export function largeDepositSentence(cards: ReadonlyArray<RateCardView | undefined>): string {
  const parts = cards.flatMap((card) => (card?.large ? [`${card.large.aprText}% for ${card.symbol} on ${card.large.appName}`] : []));
  return parts.length === 0 ? '' : ` A ${LARGE_DEPOSIT_TEXT} deposit in one place gets less: ${parts.join(' and ')}.`;
}

/** The coin /earn's dated sentence names after the best deposit, when it is not the best itself. */
export const EARN_AS_OF_COIN = 'USDC';

/**
 * /earn's dated answer-first sentence, from the page's own cards: "As of 10 Dec 2026, 20:02 UTC,
 * the best deposit among the largest coins on Sui is 17.75% a year for USDSUI on NAVI; USDC pays
 * up to 15.06% on Current · Market01. A $100K deposit in one place gets less: 6.72% for USDC on NAVI."
 */
export function earnAsOf(rates: SiteRates): DatedText {
  const found = bestDeposits(rates, EARN_AS_OF_COIN);
  const dated = (after: string): DatedText => ({ before: 'As of ', atMs: rates.updatedAtMs, after });
  if (found === null) return dated(', no lending app on Sui has a deposit offer we list.');
  const { best, named } = found;
  return dated(
    `, the best deposit among the largest coins on Sui is ${best.aprText}% a year for ${best.symbol} on ${best.appName}${
      named ? `; ${named.symbol} pays up to ${named.aprText}% on ${named.appName}` : ''
    }.${largeDepositSentence([best, named])}`,
  );
}

/** One row of the rate board: a coin and the best rate any app pays for it. */
export interface RateBoardRow {
  symbol: string;
  /** "9.84%". */
  rateText: string;
  /** The coin's own page ("/earn/usdc"), or else its table further down /earn ("#pplus"): one app offers it. */
  href: string;
  /** The highest rate on the board: the deposit the page's dated sentence names first. */
  best: boolean;
}

/**
 * The rate board: the rate cards' coins (the largest) with the best rate each earns, highest first,
 * named by coin only, so the drawing around it holds however many apps there are. Every coin links:
 * to its page, or to its table on /earn (`earnCoinsOf` prints one for every comparable coin). The
 * highest is marked once, the card `bestDeposits` picks.
 */
export function rateBoardView(rates: SiteRates): RateBoardRow[] {
  const cards = rateCardsView(rates);
  const best = bestCardOf(cards);
  const byRate = [...cards].sort((a, b) => b.apr - a.apr);
  return byRate.map((card) => ({ symbol: card.symbol, rateText: `${card.aprText}%`, href: card.coinHref ?? `#${coinSlugOf(card, rates)}`, best: card === best }));
}
