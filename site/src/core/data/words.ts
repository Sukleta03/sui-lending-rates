import { SMALLEST_SHOWN_APR, type SiteCoin, type SiteLeg, type SiteOffer, type Strategy } from '../backend.ts';
import { percent } from './format.ts';

/** Plain-words text about rates: how one splits up, and what to know about a coin. */

/** The line under a counted rate: what the app pays today, all bonuses in full ("7.72% today"); null where the two agree. */
export function todayText(apr: number | undefined): string | null {
  return apr === undefined ? null : `${percent(apr)}% today`;
}

/** What `todayText` means and why an app may print another number still: under the tables that have it. */
export const TODAY_NOTE =
  '“Today” is what the app pays right now. Our rate is lower where a bonus is too new, or ends too soon, to count for a full month. Rates are not compounded (APR); an app that prints APY shows a slightly higher number.';
/** The same for loans, where a bonus lowers the cost. */
export const TODAY_LOAN_NOTE =
  '“Today” is what the loan costs right now. Our cost is higher where a bonus is too new, or ends too soon, to count for a full month. Rates are not compounded (APR); an app that prints APY shows a slightly higher number.';

/** Under loans that count Scallop's borrow bonus, and in the notes of a loop with one: the app prints it as a range, whose top needs veSCA. */
export const SCALLOP_BOOST_NOTE = 'Scallop pays borrowers up to four times its bonus if they lock its SCA token (veSCA). We count the bonus without it.';

/** What to know of a loop of two bitcoin wrappers. */
export const BITCOIN_WRAPPERS_NOTE = 'Each bitcoin wrapper rests on its own custodian or bridge. If one fails, that wrapper can lose its price while the other does not.';

/** How a rate splits into interest, rewards and the coin's own price growth, in plain words. Rewards too small to print count as none. */
export function splitText(offer: SiteOffer): string {
  const growth = offer.tokenApr ?? 0;
  if (offer.rewardApr < SMALLEST_SHOWN_APR && growth === 0) return 'All of it is regular interest, no bonus rewards.';
  const parts = [`Interest ${percent(offer.interestApr)}%`];
  if (offer.rewardApr >= SMALLEST_SHOWN_APR) parts.push(`bonus rewards ${percent(offer.rewardApr)}%`);
  // Not paid by the app: the coin itself is worth more dollars over time.
  if (growth !== 0) parts.push(`price growth ${percent(growth)}%`);
  return parts.join(' + ');
}

/** Whom Ember's terms leave out: its vaults' shares are deposited in lending apps too. */
const EMBER_TERMS = 'Ember does not offer its vaults to US persons and restricts them in the UK, China and North Korea.';

/** Whom an issuer does not sell its coin to, by symbol: the site only shows rates, but a visitor should know. */
const COIN_TERMS: Readonly<Record<string, string>> = {
  USDY: 'Ondo does not sell USDY to US persons or to residents of some other countries.',
  eEARN: EMBER_TERMS,
  PPLUS: `A share of a leveraged credit vault run by Ember and Bitwise: it can lose part or all of its value. ${EMBER_TERMS}`,
};

/** Plain-words facts about a coin to show next to its deposit rates. */
export function coinNotes(coin: Pick<SiteCoin, 'symbol' | 'priceByOperator'>): string[] {
  const notes: string[] = [];
  if (coin.priceByOperator) notes.push(`${coin.symbol}'s price growth is the growth of its share price, which the vault's operator posts.`);
  const terms = COIN_TERMS[coin.symbol];
  if (terms !== undefined) notes.push(terms);
  return notes;
}

/** A note per coin of the strategy whose growth, counted in its numbers, is a share price its vault's operator posts. */
export function operatorNotes(strategy: Pick<Strategy, 'holdings'>, legs: SiteLeg[]): string[] {
  const growth = new Map<string, number>();
  for (const held of strategy.holdings) {
    const leg = legs.find((candidate) => candidate.protocol === held.protocol && candidate.coinType === held.coinType);
    if (leg?.priceByOperator) growth.set(held.symbol, held.tokenApr);
  }
  return [...growth].map(
    ([symbol, apr]) => `The numbers count ${symbol}'s price growth of ${percent(apr)}% a year: the growth of its share price, which the vault's operator posts.`,
  );
}
