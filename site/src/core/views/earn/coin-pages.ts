import { MIN_ROOM_USD, SMALLEST_SHOWN_APR, upToUsd, type SiteCoin, type SiteOffer, type SiteRates } from '../../backend.ts';
import { appHrefOf, appOf, homeOf, marketLinkOf, marketNote, protocolOf, type AppLink } from '../../data/apps.ts';
import { comparable, coinHrefOf, coinSlugOf, coinNameOf, hrefOfCoinPage, COIN_PAGE_OFFERS } from '../../data/coins.ts';
import { hasRoom, LARGE_DEPOSIT_TEXT, LARGE_DEPOSIT_USD, largeDepositOffer, lowerLargeOffer, offersAtSize } from '../../data/deposit-size.ts';
import { untilText } from '../../data/ends.ts';
import { kindLabel, percent, asOfView, type AsOfView, type DatedText } from '../../data/format.ts';
import { DESCRIPTION_MAX, SITE_NAME } from '../../data/seo.ts';
import { GROUPS, hrefOfLoop, loopAppsText, loopsOf, titleOf, type Strategy } from '../../data/strategy.ts';
import { coinNotes } from '../../data/words.ts';
import { COIN_PAGE_TEXT, FINDER_ANCHOR, OFFER_TABLE_TEXT } from './copy.ts';
import { type OfferSplitView, offerSplit } from './finder.ts';

/**
 * Every coin's offers: the tables on /earn and the coin pages /earn/<slug>, with their titles, their
 * dated answers and the loops from each coin. Numbers, words and rules only, no markup.
 */

/** How many loops from the coin its page links to, best first. */
export const COIN_PAGE_LOOPS = 3;

/** The coins that get a page of their own: every coin offered by at least `COIN_PAGE_OFFERS` apps or markets, largest first. */
export function coinPagesOf(rates: SiteRates): Array<{ slug: string; symbol: string }> {
  return rates.coins.filter((coin) => coin.offers.length >= COIN_PAGE_OFFERS).map((coin) => ({ slug: coinSlugOf(coin, rates), symbol: coin.symbol }));
}

/** The coins /earn prints a table for: every comparable coin and every coin with a page, largest first. */
export function earnCoinsOf(rates: SiteRates): SiteCoin[] {
  const shown = new Set(comparable(rates));
  return rates.coins.filter((coin) => shown.has(coin) || coin.offers.length >= COIN_PAGE_OFFERS);
}

/** One app's offer for a coin, as a row of the coin's table. */
export interface CoinOfferRowView {
  /** The offer's app or side market id. */
  protocol: string;
  /** The app's or market's name. */
  name: string;
  /** What a side market is and what backs its loans (`marketNote`); null for an app's main one. */
  marketText: string | null;
  /** The profile page of the app it belongs to: "/apps/navi"; null for an app without one. */
  href: string | null;
  /** Its place, 1 for the best. */
  rank: number;
  /** True for the best offer. */
  best: boolean;
  /** Its total rate, a fraction per year. */
  apr: number;
  /** Its total rate in percent with two decimals, without the % sign. */
  aprText: string;
  /** Its split into interest, bonus rewards and price growth. */
  split: OfferSplitView;
  /** Dollars that can still be deposited; null when the pool has no cap. */
  roomUsd: number | null;
  /** "$1.2M" or "No limit". */
  roomText: string;
  /** What a $100K deposit gets there: "6.72%", or "no room". */
  largeText: string;
  /** True for the place that pays the most on a $100K deposit. */
  largeBest: boolean;
  /** When its bonus rewards end, with the year: "SUI until 21 Dec 2026", "vSUI, no set end"; "—" without rewards. */
  endsText: string;
  /** The way to the coin's market in the app: "Deposit". */
  open: AppLink;
}

/** A coin's table: every app's offer for it, best first, and its summary in words. */
export interface CoinTableView {
  /** Its slug: the anchor on /earn and its page's address. */
  slug: string;
  /** The coin's symbol. */
  symbol: string;
  /** The symbol, or with the start of its address when a twin shares it (`coinNameOf`). */
  name: string;
  /** The coin's type. */
  coinType: string;
  /** "Stablecoin", "Network coin". */
  kindText: string;
  /** The offers, best first. */
  rows: CoinOfferRowView[];
  /** True when some offer has price growth: the table gets that column. */
  growth: boolean;
  /** True when some offer has bonus rewards: the table gets the rewards' end column. */
  rewards: boolean;
  /** True when some offer pays more today than is counted: the table gets a note. */
  today: boolean;
  /** How many offers (apps and side markets). */
  offerCount: number;
  /** How many apps, a side market counted as its app. */
  appCount: number;
  /** Facts about the coin to read before depositing; often none. */
  coinNotes: string[];
  /** Its own page, "/earn/usdc"; null when it has none (offered by one app only). */
  pageHref: string | null;
  /**
   * The answer in a clause and a sentence, without the time: "the best deposit rate for USDC on
   * Sui is 15.06% a year, on Current (11.70% interest plus 3.36% bonus rewards), with $1.2M of
   * room left. A $100K deposit in one place gets less: 6.72% at most, on NAVI. 5 lending apps take USDC in 11
   * markets; they pay from 1.30% to 15.06% a year."
   */
  answer: string;
  /** `answer` as a sentence of its own: its first letter in capitals. */
  summary: string;
}

/** The leg behind an offer: the same app or market and coin. */
function legOf(rates: SiteRates, protocol: string, coinType: string) {
  return rates.legs.find((leg) => leg.protocol === protocol && leg.coinType === coinType);
}

/**
 * When an offer's counted bonus rewards end, with the year: one entry per paying coin and end
 * ("SUI until 21 Dec 2026", "vSUI, no set end"); "—" when it has none worth showing.
 */
export function rewardEndsText(rates: SiteRates, offer: SiteOffer, coinType: string): string {
  if (offer.rewardApr < SMALLEST_SHOWN_APR) return OFFER_TABLE_TEXT.none;
  const rewards = (legOf(rates, offer.protocol, coinType)?.rewards ?? []).filter((reward) => reward.side === 'supply' && (reward.countedApr ?? 0) > 0);
  const texts = rewards.map((reward) =>
    reward.endsAtMs === null ? `${reward.symbol}, ${OFFER_TABLE_TEXT.noEnd}` : `${reward.symbol} ${untilText(reward.endsAtMs, rates.updatedAtMs)}`,
  );
  const unique = [...new Set(texts)];
  return unique.length > 0 ? unique.join('; ') : OFFER_TABLE_TEXT.none;
}

/** "11.70% interest plus 3.36% bonus rewards": the parts of a split that are there, as they add up. */
function partsText(split: OfferSplitView): string {
  const parts = [`${split.interestAprText}% interest`];
  if (split.hasRewards) parts.push(`${split.rewardAprText}% bonus rewards`);
  if (split.hasGrowth) parts.push(`${split.tokenAprText}% price growth`);
  return parts.join(' plus ');
}

function answerOf(coin: SiteCoin, name: string, rows: CoinOfferRowView[], appCount: number, onlyApp: string, unpaid: string[], closed: boolean, large: SiteOffer | null): string {
  const best = rows[0]!;
  const parts = best.split.hasRewards || best.split.hasGrowth ? ` (${partsText(best.split)})` : '';
  const room =
    best.roomUsd === null ? 'with no deposit limit' : best.roomUsd < 1 ? 'but its pool is full' : `with ${upToUsd(best.roomUsd)} of room left`;
  const less =
    large === null
      ? ''
      : large.totalApr < SMALLEST_SHOWN_APR
        ? ` A ${LARGE_DEPOSIT_TEXT} deposit in one place gets next to nothing.`
        : ` A ${LARGE_DEPOSIT_TEXT} deposit in one place gets less: ${percent(large.totalApr)}% at most, on ${protocolOf(large).name}.`;
  if (rows.length === 1) {
    return `the only deposit rate for ${name} on Sui is ${best.aprText}% a year, on ${best.name}${parts}, ${room}.${less} ${
      unpaid.length === 0 ? (closed ? 'Its other markets take no new deposits now.' : 'No other lending app takes it.') : `As collateral, with nothing paid on it, it is also taken by ${unpaid.join(' and ')}.`
    }`;
  }
  const low = rows[rows.length - 1]!;
  const range = `from ${low.aprText}% to ${best.aprText}% a year`;
  const spread =
    appCount === 1
      ? `Only ${onlyApp} takes ${coin.symbol}, in ${rows.length} markets that pay ${range}.`
      : appCount === rows.length
        ? `${appCount} lending apps take ${coin.symbol}; they pay ${range}.`
        : `${appCount} lending apps take ${coin.symbol} in ${rows.length} markets; they pay ${range}.`;
  return `the best deposit rate for ${name} on Sui is ${best.aprText}% a year, on ${best.name}${parts}, ${room}.${less} ${spread}`;
}

/**
 * For a staking token: its own yield is not in the table, which holds what the apps pay, but it is
 * in the history chart and in the loops. Nothing for other coins, or while it is not measured.
 */
function stakingNotes(rates: SiteRates, coin: SiteCoin): string[] {
  const own = coin.kind === 'staked-sui' ? rates.legs.find((leg) => leg.coinType === coin.coinType)?.tokenApr : undefined;
  if (own === undefined || own < SMALLEST_SHOWN_APR) return [];
  return [
    `The table shows what the apps pay. ${coin.symbol} also grows against SUI by about ${percent(own)}% a year from staking, wherever you hold it: the chart of past rates and the loops include that.`,
  ];
}

/** The table of `coin` over `rates`; null when no app offers it. */
export function coinTableView(rates: SiteRates, coin: SiteCoin): CoinTableView | null {
  if (coin.offers.length === 0) return null;
  const largeOffers = offersAtSize(rates, coin, LARGE_DEPOSIT_USD);
  const largeBest = largeDepositOffer(rates, coin);
  const rows: CoinOfferRowView[] = coin.offers.map((offer, place) => {
    const split = offerSplit(offer);
    const large = largeOffers.find((candidate) => candidate.protocol === offer.protocol)!;
    return {
      protocol: offer.protocol,
      name: protocolOf(offer).name,
      marketText: marketNote(offer.protocol),
      href: appHrefOf(offer.protocol),
      rank: place + 1,
      best: place === 0,
      apr: offer.totalApr,
      aprText: percent(offer.totalApr),
      split,
      roomUsd: offer.roomUsd,
      roomText: offer.roomUsd === null ? OFFER_TABLE_TEXT.noLimit : upToUsd(offer.roomUsd),
      largeText: hasRoom(offer, LARGE_DEPOSIT_USD) ? `${percent(large.totalApr)}%` : OFFER_TABLE_TEXT.noRoom,
      largeBest: large.protocol === largeBest?.protocol,
      endsText: rewardEndsText(rates, offer, coin.coinType),
      open: marketLinkOf(offer.protocol, coin, 'deposit', coinNameOf(coin, rates)),
    };
  });
  const apps = [...new Set(coin.offers.map((offer) => homeOf(offer.protocol)))];
  const slug = coinSlugOf(coin, rates);
  const name = coinNameOf(coin, rates);
  // Markets of the coin without an offer: some take it as collateral and pay nothing on it (eEARN on NAVI Prime), others are full or closed.
  const others = rates.legs.filter((leg) => leg.coinType === coin.coinType && !coin.offers.some((offer) => offer.protocol === leg.protocol));
  const unpaid = others.filter((leg) => leg.openLtv > 0 && (leg.depositRoomUsd === null || leg.depositRoomUsd >= MIN_ROOM_USD) && leg.supplyApr + leg.supplyRewardApr < SMALLEST_SHOWN_APR);
  const answer = answerOf(coin, name, rows, apps.length, appOf(apps[0]!).name, unpaid.map((leg) => appOf(leg.protocol).name), others.length > unpaid.length, lowerLargeOffer(rates, coin));
  return {
    slug,
    symbol: coin.symbol,
    name,
    coinType: coin.coinType,
    kindText: kindLabel(coin),
    rows,
    growth: rows.some((row) => row.split.hasGrowth),
    rewards: rows.some((row) => row.split.hasRewards),
    today: rows.some((row) => row.split.todayText !== null),
    offerCount: rows.length,
    appCount: apps.length,
    coinNotes: [...coinNotes(coin), ...stakingNotes(rates, coin)],
    pageHref: coinHrefOf(coin.coinType, rates),
    answer,
    summary: answer.charAt(0).toUpperCase() + answer.slice(1),
  };
}

/** Every coin's table on /earn (`earnCoinsOf`), largest coin first. */
export function coinTablesView(rates: SiteRates): CoinTableView[] {
  return earnCoinsOf(rates)
    .map((coin) => coinTableView(rates, coin))
    .filter((table): table is CoinTableView => table !== null);
}

/** The coin of `slug` among the coins with a page; undefined when there is none. */
export function coinOfSlug(rates: SiteRates, slug: string): SiteCoin | undefined {
  return rates.coins.find((coin) => coin.offers.length >= COIN_PAGE_OFFERS && coinSlugOf(coin, rates) === slug);
}

/** A link to a loop that starts from the coin. */
export interface CoinLoopLink {
  /** The loop's page. */
  href: string;
  /** The loop named by its coins: "USDC / USDT". */
  title: string;
  /** "on NAVI and Scallop". */
  appsText: string;
  /** Its net rate a year at the highest leverage, in percent without the % sign. */
  aprText: string;
  /** "×7.1". */
  leverageText: string;
  /** "31.71% a year at ×7.1 leverage". */
  text: string;
}

/**
 * The best `COIN_PAGE_LOOPS` loops that start from the coin `coinType` and pay, best first, at
 * their highest leverage: each has a page of its own (`allLoops`).
 */
export function coinLoopsOf(rates: SiteRates, coinType: string): CoinLoopLink[] {
  const groups = GROUPS.filter((group) => rates.legs.some((leg) => leg.coinType === coinType && group.has(leg)));
  const found = new Map<string, Strategy>();
  for (const group of groups) {
    for (const loop of loopsOf(group, rates)) if (loop.holdings[0]?.coinType === coinType && loop.netApr > 0) found.set(loop.id, loop);
  }
  return [...found.values()]
    .sort((a, b) => b.netApr - a.netApr)
    .slice(0, COIN_PAGE_LOOPS)
    .map((loop) => loopLinkOf(loop, rates));
}

/** The link to a loop's page, with its rate at its own leverage. */
export function loopLinkOf(loop: Strategy, rates: SiteRates): CoinLoopLink {
  const aprText = percent(loop.netApr);
  const leverageText = `×${loop.leverage.toFixed(1)}`;
  return {
    href: hrefOfLoop(loop, rates),
    title: titleOf(loop, rates),
    appsText: `on ${loopAppsText(loop)}`,
    aprText,
    leverageText,
    text: `${aprText}% a year at ${leverageText} leverage`,
  };
}

/** An app's profile linked from a coin's page. */
export interface CoinAppLink {
  /** The app's id: "navi". */
  id: string;
  name: string;
  /** "/apps/navi". */
  href: string;
}

/** A coin's page: its table, its dated answer, the loops from it and the apps behind its rates. */
export interface CoinPageView {
  table: CoinTableView;
  /** The H1: "USDC lending rates on Sui". */
  heading: string;
  /** The rates' time. */
  asOf: AsOfView;
  /** The answer, dated: "As of ", the rates' time, ", the best deposit rate for USDC on Sui is …". */
  lead: DatedText;
  /** The same as plain text: "As of 10 Dec 2026, 20:02 UTC, the best deposit rate for USDC on Sui is …". */
  leadText: string;
  /** The apps whose offers the table lists, best offer first, each once. */
  apps: CoinAppLink[];
  /** The finder with the coin picked: "/earn?coin=USDC#finder"; null when the finder does not list the coin. */
  finderHref: string | null;
  /** Back to the coin's table among all coins: "/earn#usdc". */
  backHref: string;
}

/** The H1 of a coin's page after the coin's name. */
export const COIN_HEADING_AFTER = ' lending rates on Sui';

/** The H1 of a coin's page: "USDC lending rates on Sui". */
export function coinPageHeading(name: string): string {
  return `${name}${COIN_HEADING_AFTER}`;
}

/** Titles longer than this drop their topic (see `coinPageTitle`). */
export const COIN_TITLE_MOST = 70;

/**
 * The <title> of a coin's page, without figures (they would be stale between builds): "USDC
 * lending rates on Sui, compared | Sui APR Compass"; a long coin name drops the topic.
 */
export function coinPageTitle(name: string): string {
  const full = `${coinPageHeading(name)}, compared | ${SITE_NAME}`;
  return full.length <= COIN_TITLE_MOST ? full : `${coinPageHeading(name)} | ${SITE_NAME}`;
}

/** The meta description of a coin's page, without figures, in the longest wording that fits 155 characters. */
export function coinPageDescription(name: string): string {
  const wordings = [
    `Where ${name} earns the most on Sui: interest, bonus rewards and room left on every lending app, read from the blockchain every few minutes.`,
    `Where ${name} earns the most on Sui: interest, bonus rewards and room left on every lending app.`,
    `Where ${name} earns the most on Sui, app by app.`,
  ];
  return wordings.find((wording) => wording.length <= DESCRIPTION_MAX) ?? wordings[wordings.length - 1]!;
}

/** The page of the coin `slug` over `rates` at `atMs`; null when the coin no longer has a page. */
export function coinPageView(rates: SiteRates, slug: string, atMs: number = rates.updatedAtMs): CoinPageView | null {
  const coin = coinOfSlug(rates, slug);
  const table = coin && coinTableView(rates, coin);
  if (!table) return null;
  const asOf = asOfView(atMs);
  const seen = new Set<string>();
  const apps: CoinAppLink[] = [];
  for (const row of table.rows) {
    const id = homeOf(row.protocol);
    if (row.href === null || seen.has(id)) continue;
    seen.add(id);
    apps.push({ id, name: appOf(id).name, href: row.href });
  }
  return {
    table,
    heading: coinPageHeading(table.name),
    asOf,
    lead: { before: 'As of ', atMs, after: `, ${table.answer}` },
    leadText: `As of ${asOf.stampText}, ${table.answer}`,
    apps,
    // The finder picks by symbol: of two coins that share one, its first.
    finderHref: comparable(rates).find((choice) => choice.symbol === coin.symbol) === coin ? `/earn?coin=${encodeURIComponent(coin.symbol)}#${FINDER_ANCHOR}` : null,
    backHref: `/earn#${table.slug}`,
  };
}

/** The breadcrumb steps of a coin's page, for the crumbs and their JSON-LD: Deposit rates, the coin. */
export function coinPageCrumbs(name: string, slug: string): Array<{ label: string; href: string | null; path: string }> {
  return [
    { label: COIN_PAGE_TEXT.crumbsHome, href: COIN_PAGE_TEXT.crumbsHomeHref, path: COIN_PAGE_TEXT.crumbsHomeHref },
    { label: name, href: null, path: hrefOfCoinPage(slug) },
  ];
}
