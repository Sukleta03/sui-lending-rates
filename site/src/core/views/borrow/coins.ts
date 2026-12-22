/** Each coin's loans, market by market: the tables of /borrow, the coin pages and their addresses. */

import { upToUsd, type SiteHistory, type SiteLeg, type SiteRates } from '../../backend.ts';
import { appHrefOf, appOf, homeOf, marketLinkOf, type AppLink } from '../../data/apps.ts';
import { coinNameOf, coinSlugOf } from '../../data/coins.ts';
import { kindLabel, type DatedText } from '../../data/format.ts';
import { averagesText } from '../../data/history.ts';
import { withSite } from '../../data/seo.ts';
import { AGAINST_PAGES, BORROW_HERO, BORROW_PAGE, BORROW_PATH } from './copy.ts';
import { borrowCost, borrowTerms, costParts, costWords, feeText, hasScallopBonus, lends, perHundred, type BorrowTerms } from './terms.ts';

/** A coin gets a page of its own (/borrow/<slug>) when at least this many markets lend it. */
export const BORROW_PAGE_OFFERS = 2;

/** One market that lends the coin. */
export interface BorrowRow {
  protocol: string;
  name: string;
  href: string | null;
  rank: number;
  best: boolean;
  cost: number;
  /** The interest as printed, as a number to rank by: a fraction a year. */
  interest: number;
  interestText: string;
  rewardText: string | null;
  costText: string;
  /** "4.97% today": the cost with every bonus as it pays now, where one is counted in part; null otherwise. */
  todayText: string | null;
  feeText: string;
  roomText: string;
  /** The coins it takes as collateral for this loan, those it lends most against first. */
  collateral: string[];
  /** "SUI, USDC, wBTC and 9 more". */
  againstText: string;
  /** "up to $90 per $100": the most it lends against any of them. */
  mostText: string;
  /** The way to the coin's market in the app: "Borrow". */
  open: AppLink;
}

/** A coin's loans, cheapest first. */
export interface BorrowTableView {
  slug: string;
  symbol: string;
  name: string;
  coinType: string;
  kindText: string;
  rows: BorrowRow[];
  /** True when some market pays borrowers bonus rewards. */
  rewards: boolean;
  /** True when some loan costs less today than is counted: the table gets a note. */
  today: boolean;
  /** True when a loan counts Scallop's borrow bonus: the table gets a note. */
  scallopBonus: boolean;
  /** Its own page; null when fewer than `BORROW_PAGE_OFFERS` markets lend it. */
  pageHref: string | null;
  /** The answer without the time, to follow "As of …, ". */
  answer: string;
  summary: string;
}

/** How many collateral coins a row names before it counts the rest. */
const COLLATERAL_NAMED = 3;

function againstText(symbols: string[]): string {
  const more = symbols.length - COLLATERAL_NAMED;
  // One left over is named too: "and 1 more" is no shorter.
  if (more <= 1) return symbols.join(', ');
  return `${symbols.slice(0, COLLATERAL_NAMED).join(', ')} and ${more} more`;
}

/** The markets that lend the coin of `coinType` against something, cheapest first. */
export function borrowRowsOf(rates: SiteRates, coinType: string): BorrowRow[] {
  return rates.legs
    .filter((leg) => leg.coinType === coinType && lends(leg))
    .map((leg) => {
      const taken = rates.legs
        .map((other) => ({ symbol: other.symbol, terms: borrowTerms(other, leg, rates.pairs) }))
        .filter((other): other is { symbol: string; terms: BorrowTerms } => other.terms !== null)
        .sort((a, b) => b.terms.most - a.terms.most);
      return { leg, taken };
    })
    .filter(({ taken }) => taken.length > 0)
    .sort((a, b) => borrowCost(a.leg) - borrowCost(b.leg))
    .map(({ leg, taken }, place) => {
      const collateral = [...new Set(taken.map((other) => other.symbol))];
      return {
        protocol: leg.protocol,
        name: appOf(leg.protocol).name,
        href: appHrefOf(leg.protocol),
        rank: place + 1,
        best: place === 0,
        cost: borrowCost(leg),
        ...costParts(leg),
        feeText: feeText(leg.borrowFee),
        roomText: upToUsd(leg.borrowRoomUsd),
        collateral,
        againstText: againstText(collateral),
        mostText: `up to ${perHundred(taken[0]!.terms.most)} per $100`,
        open: marketLinkOf(leg.protocol, leg, 'borrow', coinNameOf(leg, rates)),
      };
    });
}

function borrowAnswer(name: string, rows: BorrowRow[]): string {
  const best = rows[0]!;
  const against = best.collateral.length === 1 ? `, against ${best.collateral[0]} only` : '';
  const first = `${rows.length === 1 ? `the only ${name} loan` : `the cheapest ${name} loan`} on Sui ${costWords(best.cost)}, on ${best.name}${against}, with ${best.roomText} left to borrow.`;
  if (rows.length === 1) return first;
  const apps = new Set(rows.map((row) => homeOf(row.protocol))).size;
  const who = apps === rows.length ? `${apps} lending apps lend` : `${apps} lending ${apps === 1 ? 'app lends' : 'apps lend'}`;
  const where = apps === rows.length ? '' : ` in ${rows.length} markets`;
  return `${first} ${who} ${name}${where}, at ${best.costText}% to ${rows[rows.length - 1]!.costText}% a year after bonus rewards.`;
}

/** Every coin some market lends, the most borrowed first. */
export function borrowTablesView(rates: SiteRates): BorrowTableView[] {
  const owed = new Map<string, number>();
  const first = new Map<string, SiteLeg>();
  for (const leg of rates.legs) {
    if (!lends(leg)) continue;
    owed.set(leg.coinType, (owed.get(leg.coinType) ?? 0) + (leg.pool?.borrowedUsd ?? 0));
    if (!first.has(leg.coinType)) first.set(leg.coinType, leg);
  }
  return [...owed]
    .sort((a, b) => b[1] - a[1])
    .flatMap(([coinType]) => {
      const leg = first.get(coinType)!;
      const rows = borrowRowsOf(rates, coinType);
      if (rows.length === 0) return [];
      const slug = coinSlugOf(leg, rates);
      const name = coinNameOf(leg, rates);
      const answer = borrowAnswer(name, rows);
      return [
        {
          slug,
          symbol: leg.symbol,
          name,
          coinType,
          kindText: kindLabel(leg),
          rows,
          rewards: rows.some((row) => row.rewardText !== null),
          today: rows.some((row) => row.todayText !== null),
          scallopBonus: hasScallopBonus(rows),
          pageHref: rows.length >= BORROW_PAGE_OFFERS ? hrefOfBorrowPage(slug) : null,
          answer,
          summary: answer.charAt(0).toUpperCase() + answer.slice(1),
        },
      ];
    });
}

export function hrefOfBorrowPage(slug: string): string {
  return `${BORROW_PATH}/${slug}`;
}

/** The coins with a borrow page of their own. */
export function borrowPagesOf(rates: SiteRates): BorrowTableView[] {
  return borrowTablesView(rates).filter((table) => table.pageHref !== null);
}

/** The borrow page of the coin of `coinType`; null when it has none. */
export function borrowHrefOf(coinType: string, rates: SiteRates): string | null {
  return borrowPagesOf(rates).find((table) => table.coinType === coinType)?.pageHref ?? null;
}

/** Every address of this section that is indexed. */
export function borrowPaths(rates: SiteRates): string[] {
  return [
    ...(BORROW_PAGE.index ? [BORROW_PATH] : []),
    ...AGAINST_PAGES.filter((page) => page.index).map((page) => page.path),
    ...borrowPagesOf(rates).map((table) => table.pageHref!),
  ];
}

export function borrowCoinHeading(name: string): string {
  return `Borrow ${name} on Sui`;
}

/** The <title> of a coin's borrow page, without figures. */
export function borrowCoinTitle(name: string): string {
  return withSite(`${borrowCoinHeading(name)}: loan rates compared`);
}

export function borrowCoinDescription(name: string): string {
  return `What a ${name} loan costs on Sui: interest, bonus rewards, fees and accepted collateral on every lending app, read from the blockchain.`;
}

/**
 * What borrowing the coin cost in each market over the last 30 and 90 days, in words, one line a
 * market: "NAVI 6.10% over 30 days and 5.40% over 90". Markets without a history are left out.
 */
export function borrowPast(rates: SiteRates, history: SiteHistory | null, coinType: string): string[] {
  if (history === null) return [];
  return borrowRowsOf(rates, coinType).flatMap((row) => {
    const days = history.legs[`${row.protocol}|${coinType}`];
    if (!days) return [];
    const points = days.flatMap((day, i): Array<[number, number]> => (day && history.days[i] ? [[history.days[i]!.atMs, day[2] - day[3]]] : []));
    const text = averagesText(row.name, points);
    return text === null ? [] : [text];
  });
}

/** /borrow's dated sentence. */
export function borrowAsOf(rates: SiteRates): DatedText {
  const usdc = borrowTablesView(rates).find((table) => table.symbol === 'USDC') ?? borrowTablesView(rates)[0];
  return { before: 'As of ', atMs: rates.updatedAtMs, after: usdc ? `, ${usdc.answer}` : ', no lending app on Sui has a loan we list.' };
}

export function borrowCrumbs(name: string, path: string): Array<{ label: string; href: string | null; path: string }> {
  return [
    { label: BORROW_HERO.heading, href: BORROW_PATH, path: BORROW_PATH },
    { label: name, href: null, path },
  ];
}
