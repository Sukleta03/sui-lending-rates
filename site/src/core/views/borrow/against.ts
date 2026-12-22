/** Dollar loans against one coin, app by app: the tables and sentences of /borrow/against-sui and /borrow/against-btc. */

import { MIN_ROOM_USD, SMALLEST_SHOWN_APR, upToUsd, type SiteLeg, type SiteRates } from '../../backend.ts';
import { appHrefOf, appOf, homeOf, marketLinkOf, type AppLink } from '../../data/apps.ts';
import { coinNameOf, coinSlugOf } from '../../data/coins.ts';
import { percent } from '../../data/format.ts';
import { bestDeposits } from '../earn/cards.ts';
import { AGAINST_PAGES, BORROW_TABLE_TEXT, LOAN_TEXT, type AgainstPage } from './copy.ts';
import { borrowCost, borrowTerms, costParts, costWords, feeText, lends, perHundred, type BorrowTerms } from './terms.ts';

/** One dollar coin one app lends against the collateral. */
export interface CoinLoan {
  /** "navi|USDC". */
  id: string;
  protocol: string;
  name: string;
  href: string | null;
  symbol: string;
  rank: number;
  best: boolean;
  cost: number;
  /** The interest as printed, as a number to rank by: a fraction a year. */
  interest: number;
  interestText: string;
  rewardText: string | null;
  costText: string;
  todayText: string | null;
  feeText: string;
  /** "$75": the most lent per $100 of the collateral. */
  mostText: string;
  /** What the collateral earns meanwhile, a fraction a year: 0 where it earns nothing. */
  earns: number;
  /** "1.20%"; the dash where collateral earns nothing. */
  earnsText: string;
  roomUsd: number;
  roomText: string;
  terms: BorrowTerms;
  /** The app's price of the collateral, in dollars. */
  priceUsd: number;
  /** Dollars of the collateral the app still takes; null for no limit. */
  takesUsd: number | null;
  /** The way to the coin's market in the app: "Borrow". */
  open: AppLink;
}

/** Every stablecoin loan against the coin of `coinType`, cheapest first. */
export function loansAgainst(rates: SiteRates, coinType: string): CoinLoan[] {
  return rates.legs
    .filter((leg) => leg.coinType === coinType)
    .flatMap((held) =>
      rates.legs.flatMap((leg) => {
        if (leg.kind !== 'stablecoin' || !lends(leg)) return [];
        const terms = borrowTerms(held, leg, rates.pairs);
        return terms === null ? [] : [{ held, leg, terms }];
      }),
    )
    .sort((a, b) => borrowCost(a.leg) - borrowCost(b.leg))
    .map(({ held, leg, terms }, place) => ({
      id: `${leg.protocol}|${leg.symbol}`,
      protocol: leg.protocol,
      name: appOf(leg.protocol).name,
      href: appHrefOf(leg.protocol),
      symbol: leg.symbol,
      rank: place + 1,
      best: place === 0,
      cost: borrowCost(leg),
      ...costParts(leg),
      feeText: feeText(leg.borrowFee),
      mostText: perHundred(terms.most),
      earns: earningsOf(held),
      earnsText: earningsOf(held) >= SMALLEST_SHOWN_APR ? `${percent(earningsOf(held))}%` : BORROW_TABLE_TEXT.none,
      roomUsd: leg.borrowRoomUsd,
      roomText: upToUsd(leg.borrowRoomUsd),
      terms,
      priceUsd: held.priceUsd,
      takesUsd: held.collateralRoomUsd === undefined ? held.depositRoomUsd : held.collateralRoomUsd,
      open: marketLinkOf(leg.protocol, leg, 'borrow'),
    }));
}

/** What a coin put up as collateral earns meanwhile, a fraction a year. */
function earningsOf(leg: SiteLeg): number {
  return leg.collateralEarns ? leg.supplyApr + leg.supplyRewardApr : 0;
}

/** A coin to put up on a page of loans. */
export interface Backing {
  coinType: string;
  symbol: string;
  /** Told apart from a namesake: "WBTC (0x41f9…)". */
  name: string;
  /** Its hash in the page's address: "xbtc". */
  slug: string;
}

/** The coins of `kind` some app lends dollars against, the most deposited first. */
export function backingsOf(rates: SiteRates, kind: AgainstPage['kind']): Backing[] {
  const held = new Map<string, { leg: SiteLeg; usd: number }>();
  for (const leg of rates.legs) {
    if (leg.kind !== kind) continue;
    held.set(leg.coinType, { leg, usd: (held.get(leg.coinType)?.usd ?? 0) + (leg.pool?.suppliedUsd ?? 0) });
  }
  return [...held.values()]
    .filter(({ leg }) => loansAgainst(rates, leg.coinType).length > 0)
    .sort((a, b) => b.usd - a.usd)
    .map(({ leg }) => ({ coinType: leg.coinType, symbol: leg.symbol, name: coinNameOf(leg, rates), slug: coinSlugOf(leg, rates) }));
}

/** The coin chosen among those offered: the first until the visitor chooses, and when a refresh took theirs away. */
export function chosenBacking(backings: readonly Backing[], chosen: string | null): Backing | undefined {
  return backings.find((backing) => backing.coinType === chosen) ?? backings[0];
}

/** The way from a coin to its page of loans, opened on that coin; null when no app lends dollars against it. */
export function againstLinkOf(coinType: string, rates: SiteRates): { path: string; heading: string } | null {
  const page = againstPageOf(coinType, rates);
  if (page === null) return null;
  const backings = backingsOf(rates, page.kind);
  const own = chosenBacking(backings, coinType);
  return { path: own === undefined || own === backings[0] ? page.path : `${page.path}#${own.slug}`, heading: page.heading };
}

/** The apps that lend dollars against the coin but have next to no room for more of it. */
export function fullAppsOf(rates: SiteRates, coinType: string): string[] {
  const names = rates.legs.flatMap((held) => {
    if (held.coinType !== coinType) return [];
    const { collateralRoomUsd: _room, ...rest } = held;
    const roomy: SiteLeg = { ...rest, depositRoomUsd: null };
    const full = rates.legs.some((leg) => leg.kind === 'stablecoin' && lends(leg) && borrowTerms(held, leg, rates.pairs) === null && borrowTerms(roomy, leg, rates.pairs) !== null);
    return full ? [appOf(held.protocol).name] : [];
  });
  return [...new Set(names)];
}

/** The page of loans against the coin of `coinType`; null when no app lends dollars against it. */
export function againstPageOf(coinType: string, rates: SiteRates): AgainstPage | null {
  return AGAINST_PAGES.find((page) => backingsOf(rates, page.kind).some((backing) => backing.coinType === coinType)) ?? null;
}

/** Room for collateral under this many dollars is said under the table. */
const LITTLE_ROOM_USD = 100_000;

/** "Current takes only $10K more hBTC as collateral." for every app almost full of the coin, and for the `full` ones, which list no loan; empty for none. */
export function roomNote(loans: CoinLoan[], symbol: string, full: readonly string[] = []): string {
  const little = new Map(loans.flatMap((loan) => (loan.takesUsd !== null && loan.takesUsd < LITTLE_ROOM_USD ? [[loan.name, loan.takesUsd] as const] : [])));
  return [
    ...[...little].map(([name, usd]) => `${name} ${LOAN_TEXT.fullOf(upToUsd(usd), symbol)} as collateral.`),
    ...full.map((name) => `${name} is not listed: it takes less than $${MIN_ROOM_USD.toLocaleString('en-US')} more ${symbol} as collateral.`),
  ].join(' ');
}

/** What the borrowed dollars would earn as a plain deposit, for whoever borrows to lend them on; null without such a rate. */
export function onwardNote(rates: SiteRates): { text: string; href: string; linkText: string } | null {
  const usdc = bestDeposits(rates, 'USDC');
  const card = usdc === null ? undefined : usdc.best.symbol === 'USDC' ? usdc.best : usdc.named;
  if (card === undefined || card.coinHref === null) return null;
  return {
    text: `If you mean to lend the dollars on: the best plain USDC deposit pays ${card.aprText}% a year now, on ${card.appName}. Both rates move, and a bonus can end while the loan stays.`,
    href: card.coinHref,
    linkText: 'USDC deposit rates',
  };
}

/** The dated answer of a page of loans, to follow "As of …, ". */
export function loansAnswer(loans: CoinLoan[], symbol: string): string {
  const best = loans[0];
  if (best === undefined) return `no lending app on Sui we follow lends a stablecoin against ${symbol}.`;
  const apps = new Set(loans.map((loan) => homeOf(loan.protocol))).size;
  const most = loans.reduce((top, loan) => (loan.terms.most > top.terms.most ? loan : top), best);
  const plain = loans.reduce((low, loan) => (loan.interest < low.interest ? loan : low), best);
  return (
    `the cheapest stablecoin loan against ${symbol} ${costWords(best.cost)}: ${best.symbol} on ${best.name}. ` +
    (plain === best && best.rewardText === null ? '' : `The lowest interest before bonus rewards is ${plain.interestText}%, for ${plain.symbol} on ${plain.name}. `) +
    (apps === 1
      ? `Only one app takes more ${symbol} as collateral for a stablecoin loan now; it lends up to ${most.mostText} per $100 of ${symbol}.`
      : `${apps} apps take ${symbol} as collateral for a stablecoin loan now; the most any of them lends is ${most.mostText} per $100 of ${symbol}, on ${most.name}.`) +
    (loans.some((loan) => loan.earns >= SMALLEST_SHOWN_APR) ? ` On some apps the ${symbol} you put up earns too, so another loan can come out cheaper: the calculator counts both.` : '')
  );
}
