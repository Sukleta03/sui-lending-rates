/** The loops as the pages tell about them: coin families, addresses, names, steps and notes over the arithmetic of src/site/loops.ts. */

import { closeSwapCostOf, LISTED_LOOP_USD, netAprOf, strategiesFor, strategyAt, type Holding, type SiteLeg, type Strategy, type SiteRates } from '../backend.ts';
export { averageOf, historyOf, type HistoryPoint } from '../backend.ts';
import { appOf, homeOf, protocolOf } from './apps.ts';
import { addressStart, coinHrefOf } from './coins.ts';
import { percent, type DatedText } from './format.ts';
import { liquidationNote, liquidationsOf } from './liquidation.ts';
import { partsAddingUp } from './parts.ts';
import { dataOf } from './same-data.ts';
import { BITCOIN_WRAPPERS_NOTE, operatorNotes, SCALLOP_BOOST_NOTE } from './words.ts';

export { closeSwapCostOf, strategyAt };
export type { Holding, Strategy };

/** A family of coins a visitor may hold, shown as one block on the home page. */
export interface Group {
  id: 'sui' | 'stable' | 'wal' | 'btc' | 'eth';
  name: string;
  /** The name in a block too narrow for `name`. */
  short: string;
  /** The heading of the group's page. */
  title: string;
  /** The coin drawn large behind the block. */
  mark: string;
  /** The family inside a sentence: "the best stablecoin loop", "all 12 SUI loops". */
  word: string;
  blurb: string;
  /** What can go wrong in this family alone; said on its page. */
  risk?: string;
  has(leg: SiteLeg): boolean;
}

export const GROUPS: Group[] = [
  {
    id: 'stable',
    name: 'Stablecoins',
    short: 'Stables',
    title: 'Stablecoin loops',
    mark: 'USDC',
    word: 'stablecoin',
    blurb: 'Dollar coins against each other: the price barely moves, the rates do the work.',
    has: (leg) => leg.kind === 'stablecoin' || leg.kind === 'yield-dollar',
  },
  {
    id: 'sui',
    name: 'SUI',
    short: 'SUI',
    title: 'SUI loops',
    mark: 'SUI',
    word: 'SUI',
    blurb: 'SUI and staked SUI.',
    has: (leg) => leg.kind === 'sui' || leg.kind === 'staked-sui',
  },
  {
    id: 'wal',
    name: 'WAL',
    short: 'WAL',
    title: 'WAL loops',
    mark: 'WAL',
    word: 'WAL',
    blurb: 'The coin of Walrus, the storage network on Sui.',
    has: (leg) => leg.symbol.toUpperCase().endsWith('WAL'),
  },
  {
    id: 'btc',
    name: 'Bitcoin',
    short: 'BTC',
    title: 'Bitcoin loops',
    mark: 'WBTC',
    word: 'bitcoin',
    blurb: 'Bitcoin wrappers against each other.',
    risk: BITCOIN_WRAPPERS_NOTE,
    has: (leg) => leg.kind === 'bitcoin',
  },
  {
    id: 'eth',
    name: 'Ether',
    short: 'ETH',
    title: 'Ether loops',
    mark: 'ETH',
    word: 'ether',
    blurb: 'Ether on Sui.',
    has: (leg) => leg.kind === 'ether',
  },
];

/** A group whose best loop pays less than this a year is not worth a block on the home page. */
export const MIN_GROUP_APR = 0.01;

export interface GroupSummary {
  group: Group;
  /** Every loop of the group at its highest leverage, best first. */
  loops: Strategy[];
  best: Strategy | undefined;
  maxLeverage: number;
  /** Coins that appear in the group's loops, most used first. */
  symbols: string[];
  /** Apps that appear in the group's loops, most used first: a side market counts as its app (NAVI Prime as NAVI). */
  apps: string[];
}

/**
 * The work on one rates file's figures, shared by every island of the page and kept while the file
 * is in use: keyed by `dataOf(rates)`, so a refresh that changes only the time reuses it.
 */
const loopsByData = new WeakMap<SiteRates, Map<Group, Strategy[]>>();
const shownByData = new WeakMap<SiteRates, GroupSummary[]>();

/**
 * Every loop that starts from a coin of the group, at the highest leverage, best first, at the rates
 * `LISTED_LOOP_USD` of own money gets. Worked out once per rates file: the array is shared, so
 * callers copy it before sorting or changing it.
 */
export function loopsOf(group: Group, rates: SiteRates): Strategy[] {
  const data = dataOf(rates);
  let byGroup = loopsByData.get(data);
  if (byGroup === undefined) loopsByData.set(data, (byGroup = new Map()));
  let loops = byGroup.get(group);
  if (loops === undefined) byGroup.set(group, (loops = workOutLoops(group, data)));
  return loops;
}

function workOutLoops(group: Group, rates: SiteRates): Strategy[] {
  const starts = new Set((rates.legs ?? []).filter((leg) => group.has(leg)).map((leg) => leg.coinType));
  const found = new Map<string, Strategy>();
  for (const coinType of starts) {
    for (const strategy of strategiesFor(coinType, rates, 1, { everyPair: true, amountUsd: LISTED_LOOP_USD })) {
      // One that does not take the amount its rate is for is not listed.
      const takes = strategy.maxSizeUsd === null || strategy.maxSizeUsd >= LISTED_LOOP_USD;
      if (strategy.kind !== 'deposit' && takes) found.set(strategy.id, strategy);
    }
  }
  return [...found.values()].sort((a, b) => b.netApr - a.netApr);
}

export function summarize(group: Group, rates: SiteRates): GroupSummary {
  const loops = loopsOf(group, rates);
  return {
    group,
    loops,
    best: loops[0],
    maxLeverage: loops.reduce((most, loop) => Math.max(most, loop.leverage), 1),
    symbols: byUse(loops.flatMap((loop) => loop.holdings.map((held) => held.symbol))),
    apps: byUse(loops.flatMap((loop) => loop.protocols.map(homeOf))),
  };
}

/** The best plain deposit of a family with one coin: what its holder has instead of a loop. */
export interface SoloCoin {
  symbol: string;
  /** Its best rate a year, a fraction. */
  apr: number;
  aprText: string;
  /** The app or market that pays it: its id, then its name. */
  protocol: string;
  appName: string;
  /** Every app that takes the deposit, best rate first: a side market counts as its app. */
  apps: string[];
  /** The coin's page; the finder of /earn when it has none. */
  href: string;
}

/**
 * The only coin of `group` on the lending apps, with its best plain deposit; null for a family of
 * several. Such a family can have no loop: a loop needs two coins of one price, and one coin on both
 * sides earns less than its deposit (`positionFor`).
 */
export function soloCoinOf(group: Group, rates: SiteRates): SoloCoin | null {
  const types = new Set(rates.legs.filter((leg) => group.has(leg)).map((leg) => leg.coinType));
  const coin = types.size === 1 ? rates.coins.find((candidate) => types.has(candidate.coinType)) : undefined;
  const best = coin?.offers[0];
  if (coin === undefined || best === undefined) return null;
  return { symbol: coin.symbol, apr: best.totalApr, aprText: percent(best.totalApr), protocol: best.protocol, appName: protocolOf(best).name, apps: [...new Set(coin.offers.map((offer) => homeOf(offer.protocol)))], href: coinHrefOf(coin.coinType, rates) ?? '/earn' };
}

/** Why a coin without a partner (`hasLoopPartner`) has no loop: "A loop needs two coins of one price, and WAL is …". */
export function soloReason(symbol: string): string {
  return `A loop needs two coins of one price, and ${symbol} is the only one of its kind on Sui’s lending apps.`;
}

/** The groups worth a block: those with a loop that pays, best first. Shared per rates file, as `loopsOf`. */
export function shownGroups(rates: SiteRates): GroupSummary[] {
  const data = dataOf(rates);
  let shown = shownByData.get(data);
  if (shown === undefined) {
    shown = GROUPS.map((group) => summarize(group, data))
      .filter((summary) => (summary.best?.netApr ?? 0) >= MIN_GROUP_APR)
      .sort((a, b) => b.best!.netApr - a.best!.netApr);
    shownByData.set(data, shown);
  }
  return shown;
}

function byUse(values: string[]): string[] {
  const count = new Map<string, number>();
  for (const value of values) count.set(value, (count.get(value) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([value]) => value);
}

export function groupOfLoop(strategy: Strategy, rates: SiteRates): Group | undefined {
  const first = strategy.holdings[0]!;
  const leg = rates.legs.find((candidate) => candidate.protocol === first.protocol && candidate.coinType === first.coinType);
  return leg && GROUPS.find((group) => group.has(leg));
}

export function hrefOfGroup(group: Group): string {
  return `/loops/${group.id}`;
}

/**
 * The loop's part of its address, from its id: `loop:navi.USDC:navi.USDT` is `navi-usdc-navi-usdt`,
 * other kinds keep their name in front (`relay-...`, `cross-loop-...`). Two coins whose symbols
 * differ only in case (Suilend's WBTC and wBTC) get the first hex digits of their coin's
 * address after the symbol, so every loop keeps an address of its own.
 */
export function slugOfLoop(strategy: Pick<Strategy, 'id'>, rates: Pick<SiteRates, 'legs'>): string {
  const [kind, ...legs] = strategy.id.split(':');
  const parts = legs.map((leg) => {
    const [protocol, symbol] = [leg.slice(0, leg.indexOf('.')), leg.slice(leg.indexOf('.') + 1)];
    const twins = rates.legs.filter((other) => other.symbol !== symbol && other.symbol.toLowerCase() === symbol.toLowerCase());
    if (twins.length === 0) return `${protocol}-${symbol}`;
    const own = rates.legs.find((other) => other.protocol === protocol && other.symbol === symbol);
    return `${protocol}-${symbol}-${addressStart(own?.coinType ?? '')}`;
  });
  return `${kind === 'loop' ? '' : `${kind}-`}${parts.join('-')}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function hrefOfLoop(strategy: Pick<Strategy, 'id'>, rates: Pick<SiteRates, 'legs'>): string {
  return `/loop/${slugOfLoop(strategy, rates)}`;
}

/** The family page's table of loops, where a link to it with a start coin lands. */
export const FAMILY_TABLE_ANCHOR = 'market-title';

/**
 * Where a coin's logo in a family's row of loops leads: its own page, or else the family's table
 * of loops filtered to those that start from it ("/loops/stable?start=USDY#market-title": a coin
 * one app offers has no page); null when it has neither, as a coin only borrowed in those loops.
 * The filter is the symbol of the loop's first holding, which is what the table matches.
 */
export function coinLinkOf(coinType: string, group: Group | undefined, rates: SiteRates): string | null {
  const page = coinHrefOf(coinType, rates);
  if (page !== null || group === undefined) return page;
  const first = loopsOf(group, rates).find((loop) => loop.holdings[0]?.coinType === coinType)?.holdings[0];
  return first ? `${hrefOfGroup(group)}?start=${encodeURIComponent(first.symbol)}#${FAMILY_TABLE_ANCHOR}` : null;
}

/** Kinds slugOfLoop writes in front of a loop's coins. */
const KIND_PREFIXES = ['relay-', 'cross-loop-'];

/**
 * The page the address of a loop that is gone leads to: the family (/loops/<group>) of the first
 * of its coins that `rates` still list; `null` when they list none of them. Where several coins'
 * parts of an address begin at one place, the longest wins (`navi-prime-11-…` is NAVI Prime's, not NAVI's).
 */
export function pageOfGoneLoop(slug: string, rates: Pick<SiteRates, 'legs'>): string | null {
  const prefix = KIND_PREFIXES.find((kind) => slug.startsWith(kind));
  const parts = (prefix === undefined ? slug : slug.slice(prefix.length)).split('-');
  const keyOf = (leg: SiteLeg) =>
    `${leg.protocol}-${leg.symbol}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  const legs = rates.legs.map((leg) => ({ leg, key: keyOf(leg) })).sort((a, b) => b.key.length - a.key.length);
  for (let i = 0; i < parts.length; i++) {
    const rest = `${parts.slice(i).join('-')}-`;
    const leg = legs.find(({ key }) => rest.startsWith(`${key}-`))?.leg;
    const group = leg && GROUPS.find((candidate) => candidate.has(leg));
    if (group) return hrefOfGroup(group);
  }
  return null;
}

/** Every loop of every group, at the highest leverage: the loops that get a page. */
export function allLoops(rates: SiteRates): Strategy[] {
  const found = new Map<string, Strategy>();
  for (const group of GROUPS) for (const loop of loopsOf(group, rates)) found.set(loop.id, loop);
  return [...found.values()];
}

/** `LISTED_LOOP_USD` as the sentences write it. */
export const LISTED_LOOP_TEXT = '$1,000';

/** The loop as the lists and its page's headline show it: the highest leverage, `LISTED_LOOP_USD` of own money. */
export function listedLoop(id: string, rates: SiteRates): Strategy | null {
  return strategyAt(id, rates, 1, LISTED_LOOP_USD);
}

/**
 * What the start coin pays when it is simply deposited in the app the loop starts in, for the
 * strategy's own amount unless another is given.
 */
export function plainOf(strategy: Strategy, rates: SiteRates, amountUsd: number = strategy.amountUsd): number {
  const first = strategy.holdings[0]!;
  return netAprOf(`deposit:${first.protocol}.${first.symbol}`, rates, 1, amountUsd) ?? 0;
}

/** The most own money, in dollars, the loop's pools and its swaps, there and back, take; `null` without a limit. */
export function mostThatFits(strategy: Strategy): number | null {
  const limits = [strategy.roomLimitUsd, strategy.swapLimitUsd, strategy.exit?.usd ?? null].filter((limit) => limit !== null);
  return limits.length === 0 ? null : Math.min(...limits);
}

/** False when a pool's room or a swap, there or back, stops the loop below `amountUsd`; paying less than a deposit does not. */
export function fitsAmount(strategy: Strategy, amountUsd: number): boolean {
  const most = mostThatFits(strategy);
  return most === null || amountUsd <= most;
}

/** The lowest health factor among the loop's positions: liquidation starts at 1. */
export function healthOf(strategy: Strategy): number {
  return strategy.risks.reduce((least, risk) => Math.min(least, risk.healthFactor), Infinity);
}

export type HealthTone = 'calm' | 'watch' | 'tight';

/** The health factors from which a loop is calm and, below that, to watch; under both it is tight. */
export const CALM_FROM = 1.25;
export const WATCH_FROM = 1.1;

export function toneOf(health: number): HealthTone {
  if (health >= CALM_FROM) return 'calm';
  if (health >= WATCH_FROM) return 'watch';
  return 'tight';
}

export function healthText(health: number): string {
  return Number.isFinite(health) ? health.toFixed(2) : '∞';
}

/** Above this a health factor means a loan of almost nothing: it is shown as ∞ (no debt), tone calm. */
export const HEALTH_SHOWN_UP_TO = 100;

/** A health factor as the page shows it: beyond `HEALTH_SHOWN_UP_TO` it is ∞ (Infinity). */
export function shownHealth(health: number): number {
  return health > HEALTH_SHOWN_UP_TO ? Infinity : health;
}

/** A yearly result in words: "pays 31.71% a year", or "loses 1.20% a year" below zero. */
export function yearlyText(netApr: number): string {
  return netApr < 0 ? `loses ${percent(-netApr)}% a year` : `pays ${percent(netApr)}% a year`;
}

/** A leverage in words: "up to ×7.1 leverage", or "×1.0 leverage" when it borrows next to nothing. */
export function leverageWords(leverage: number): string {
  const text = `×${leverage.toFixed(1)}`;
  return text === '×1.0' ? `${text} leverage` : `up to ${text} leverage`;
}

/** The level at which the loop's deposits reach `leverage` times the visitor's own money. */
export function levelForLeverage(id: string, rates: SiteRates, leverage: number): number {
  let low = 0;
  let high = 1;
  for (let i = 0; i < 30; i++) {
    const middle = (low + high) / 2;
    const at = strategyAt(id, rates, middle);
    if (at === null) return 1;
    if (at.leverage < leverage) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

const KIND_TAG: Record<Strategy['kind'], string> = {
  deposit: 'Simple deposit',
  loop: 'Loop in one app',
  relay: 'Borrow here, lend there',
  'cross-loop': 'Loop across two apps',
};

/** True when the strategy's markets belong to two apps; NAVI and NAVI Prime are one app (`homeOf`). */
export function spansTwoApps(strategy: Strategy): boolean {
  return new Set(strategy.protocols.map(homeOf)).size > 1;
}

export function tagOf(strategy: Strategy): string {
  if (strategy.kind === 'cross-loop' && !spansTwoApps(strategy)) return `Loop across two markets of ${appOf(homeOf(strategy.protocols[0]!)).name}`;
  return KIND_TAG[strategy.kind];
}

/** A one-off cost as a share of own money: "0.05%", or "under 0.01%" when it rounds to 0.00. */
export function costText(cost: number): string {
  return cost < 0.00005 ? 'under 0.01%' : `${percent(cost)}%`;
}

/**
 * The loop named by its coins, the way lending apps name pairs: deposited / borrowed. With `rates`,
 * a coin whose symbol differs from another's only in case (Suilend's WBTC and wBTC) is told apart
 * by the start of its address, as its page's address is: "hBTC / WBTC (0x41f9…)".
 */
export function titleOf(strategy: Strategy, rates?: Pick<SiteRates, 'legs'>): string {
  const [a, b, c, d] = strategy.holdings.map((held) => {
    const twin = rates?.legs.some((other) => other.symbol !== held.symbol && other.symbol.toLowerCase() === held.symbol.toLowerCase());
    return twin ? `${held.symbol} (0x${addressStart(held.coinType)}…)` : held.symbol;
  });
  switch (strategy.kind) {
    case 'deposit':
      return a!;
    case 'loop':
      return `${a} / ${b}`;
    case 'relay':
      return `${a} / ${b} → ${c}`;
    case 'cross-loop':
      return `${a} / ${b} ⇄ ${c} / ${d}`;
  }
}

/** The apps of a loop as words: "NAVI and Suilend". */
export function loopAppsText(loop: Strategy): string {
  return loop.protocols.map((protocol) => appOf(protocol).name).join(' and ');
}

/** One sentence on how the strategy is built. */
export function summaryOf(strategy: Strategy): string {
  const [a, b, c, d] = strategy.holdings;
  const home = appOf(strategy.protocols[0]!).name;
  const away = strategy.protocols[1] ? appOf(strategy.protocols[1]).name : home;
  switch (strategy.kind) {
    case 'deposit':
      return 'No borrowing and nothing to watch.';
    case 'loop':
      return a!.symbol === b!.symbol
        ? `Deposit ${a!.symbol} on ${home}, borrow ${b!.symbol} against it and deposit that too, again and again. It pays because of bonus rewards.`
        : `Deposit ${a!.symbol} on ${home}, borrow ${b!.symbol} against it, swap that back to ${a!.symbol} and deposit again. Each round adds to what earns.`;
    case 'relay':
      return `Deposit ${a!.symbol} on ${home}, borrow ${b!.symbol} against it and lend ${
        b!.symbol === c!.symbol ? 'it' : `it as ${c!.symbol}`
      } on ${away}, where it earns more than the loan costs.`;
    case 'cross-loop':
      return `Your ${a!.symbol} backs a ${b!.symbol} loan on ${home}. That is deposited on ${away}${
        b!.symbol === c!.symbol ? '' : ` as ${c!.symbol}`
      } and backs a ${d!.symbol} loan, which returns to ${home} and starts the circle again.`;
  }
}

/** One stop on the loop's diagram: a pile of coins in an app, or what is done to move on. */
export type Step =
  | {
      kind: 'coin';
      /** The coin's symbol. */
      label: string;
      /** What it is there and in which app. */
      caption: string;
      /** True for a loan, false for a deposit. */
      borrowed: boolean;
      protocol: string;
      coinType: string;
    }
  | { kind: 'action'; label: string };

/** The loop as stops in the order money passes them. `closed` when the last leads back to the first. */
export function stepsOf(strategy: Strategy): { steps: Step[]; closed: boolean } {
  const [a, b, c, d] = strategy.holdings;
  const coin = (held: Holding): Step => ({
    kind: 'coin',
    label: held.symbol,
    caption: `${held.side === 'debt' ? 'Borrowed on' : 'Deposited on'} ${appOf(held.protocol).name}`,
    borrowed: held.side === 'debt',
    protocol: held.protocol,
    coinType: held.coinType,
  });
  const action = (label: string): Step => ({ kind: 'action', label });
  const minted = (from: Holding, to: Holding) => strategy.swaps.some((swap) => swap.via === 'mint' && swap.fromCoinType === from.coinType && swap.toCoinType === to.coinType);
  const move = (from: Holding, to: Holding) => action(from.symbol === to.symbol ? 'Deposit' : minted(from, to) ? 'Mint' : 'Swap');
  switch (strategy.kind) {
    case 'deposit':
      return { steps: [coin(a!)], closed: false };
    case 'loop':
      return { steps: [coin(a!), action('Borrow'), coin(b!), move(b!, a!)], closed: true };
    case 'relay':
      return { steps: [coin(a!), action('Borrow'), coin(b!), move(b!, c!), coin(c!)], closed: false };
    case 'cross-loop':
      return {
        steps: [coin(a!), action('Borrow'), coin(b!), move(b!, c!), coin(c!), action('Borrow'), coin(d!), move(d!, a!)],
        closed: true,
      };
  }
}

/** What a loop at ×1 is: "At ×1 there is no loan: this is a plain USDC deposit on Scallop." */
export function plainDepositText(strategy: Strategy): string {
  const first = strategy.holdings[0]!;
  return `At ×1 there is no loan: this is a plain ${first.symbol} deposit on ${appOf(first.protocol).name}.`;
}

/** A fact to read; the one that names the rates' time keeps the time apart, so that a later one can go in. */
export type Note = string | DatedText;

/** Plain-words facts a visitor should read before opening the strategy. */
export function notesOf(strategy: Strategy, rates: SiteRates): Note[] {
  const notes: Note[] = [];
  const alone = strategy.kind === 'deposit';
  if (alone) notes.push(`${plainDepositText(strategy)} Nothing is borrowed, so nothing can be liquidated.`);
  for (const liquidation of liquidationsOf(strategy, rates)) {
    const position = liquidation.risk;
    const app = appOf(position.protocol).name;
    notes.push(liquidationNote(liquidation));
    if (position.loopOnly) {
      notes.push(`${app} gives these terms for ${position.collateralSymbol} / ${position.debtSymbol} only to positions opened with its own leverage tool (Multiply). A loop built by hand on its lending page gets the coin's own, lower limits.`);
    } else if (position.pairMode) {
      notes.push(`This uses ${app}'s special mode for the ${position.collateralSymbol} / ${position.debtSymbol} pair, which you switch on in the app.`);
    }
  }
  notes.push(...operatorNotes(strategy, rates.legs));
  if (!alone && strategy.rewards > 0 && strategy.netApr > 0) {
    const share = Math.min(1, strategy.rewards / (strategy.interestEarned + strategy.rewards));
    if (share >= 0.1) notes.push(`${Math.round(share * 100)}% of what it earns is bonus rewards, which can end at any time.`);
  }
  const wrappers = new Set(strategy.holdings.map((held) => held.coinType).filter((coinType) => rates.legs.some((leg) => leg.coinType === coinType && leg.kind === 'bitcoin')));
  if (wrappers.size > 1) notes.push(BITCOIN_WRAPPERS_NOTE);
  if (strategy.holdings.some((held) => held.protocol === 'scallop' && held.side === 'debt' && held.rewardApr > 0)) notes.push(SCALLOP_BOOST_NOTE);
  const unquoted = strategy.swaps.some((swap) => swap.cost === null);
  // The swap and the borrow fee add up to the opening cost as printed.
  const [borrowFee, swapCost] = partsAddingUp([strategy.borrowFeeCost, strategy.swapCost], strategy.openCost) as [number, number];
  if (strategy.swaps.length > 0 && !unquoted) {
    const named = (minted: boolean) => strategy.swaps.filter((swap) => (swap.via === 'mint') === minted).map((swap) => `${swap.fromSymbol} → ${swap.toSymbol}`).join(' and ');
    const mints = named(true);
    if (mints !== '') notes.push(`${mints} goes through the Ember vault itself: it mints the share at its own price and charges nothing to enter.`);
    if (named(false) !== '' || swapCost > 0) {
      notes.push(
        `Opening it swaps ${named(false) || 'into the coin that vault takes'}. At the amount shown that costs ${costText(swapCost)} of your money once, from DEX quotes of a few minutes ago; larger amounts cost more.`,
      );
    }
  } else if (unquoted) {
    notes.push('Opening it needs swaps between coins. There is no quote for them right now; they usually cost a few hundredths of a percent.');
  }
  if (strategy.borrowFeeCost > 0) {
    notes.push(`The borrow fee costs ${costText(unquoted ? strategy.borrowFeeCost : borrowFee)} of your money once.`);
  }
  notes.push({ before: `${alone ? 'The rate changes' : 'Both the earning and the borrowing rates change'} every few minutes. These are the rates of `, atMs: rates.updatedAtMs, after: '.' });
  return notes;
}

/** Price of the coin a holding is in, from the same app's leg. */
export function priceOf(holding: Holding, rates: SiteRates): number {
  const leg = rates.legs.find((candidate) => candidate.protocol === holding.protocol && candidate.coinType === holding.coinType);
  // At market value: a staking token is worth more than the SUI price its app counts it at.
  return leg === undefined ? 1 : leg.priceUsd * (leg.valueRatio ?? 1);
}
