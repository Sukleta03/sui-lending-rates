import { upToUsd, type SiteRates } from '../../backend.ts';
import { appHrefOf, appOf } from '../../data/apps.ts';
import { coinHrefOf } from '../../data/coins.ts';
import { percent, type DatedText } from '../../data/format.ts';
import {
  groupOfLoop,
  leverageWords,
  LISTED_LOOP_TEXT,
  healthOf,
  plainOf,
  shownHealth,
  stepsOf,
  tagOf,
  titleOf,
  yearlyText,
  type Strategy,
  coinLinkOf,
  loopAppsText,
} from '../../data/strategy.ts';
import { appIconSrc, coinIconSrc } from '../../icons.ts';
import { nearestByPrice, oneFeedText } from '../../data/liquidation.ts';
import { LOOP_COPY } from './copy.ts';
import { type PastAverage, pastText } from './history.ts';

/**
 * The top of a loop's page: its head, the four figures at the highest leverage, the dated answer and
 * the diagram of where the money goes. Words and rules only, no markup.
 */

/** An app the loop uses, as a link to its profile page. */
export interface LoopAppLink {
  /** The protocol id in the rates (`navi`, `navi-prime-7`, `suilend-ember`, ...). */
  protocol: string;
  /** The app's or side market's name. */
  name: string;
  /** The app's profile page: `/apps/<home app>`; null for an app without one. */
  href: string | null;
  /** The app's logo file, or `null` when it has none. */
  iconSrc: string | null;
}

/** A coin shown in the head's row of logos. */
export interface LoopCoin {
  /** The coin's symbol. */
  symbol: string;
  /** The coin's logo file, or `null` when it has none. */
  iconSrc: string | null;
  /** The coin's own page ("/earn/usdc"); null when it has none. */
  href: string | null;
}

/** The head of the page: coins, title, kind and apps. */
export interface LoopHeadView {
  /** The loop's coins without repeats, in the order of its holdings. */
  coins: LoopCoin[];
  /** The coins whose logos the head's row shows: the first `HEAD_ICONS_MOST` of `coins`. */
  shownCoins: LoopCoin[];
  /** "+2" after the row of logos when it leaves coins out, else `null`. */
  moreCoinsText: string | null;
  /** The loop named by its coins: "USDC / USDT", "USDC / USDT ⇄ USDsui / USDC". */
  title: string;
  /** The second, smaller line of the headline, so headlines differ between apps: "on NAVI and Suilend". */
  appsText: string;
  /** What kind of loop it is: "Loop in one app", "Borrow here, lend there", "Loop across two apps". */
  tag: string;
  /** The apps, in the order money reaches them. */
  apps: LoopAppLink[];
}

/** The head's row of coin logos shows at most this many; "+N" stands for the rest. */
export const HEAD_ICONS_MOST = 6;

/** The head of the page for the loop at its highest leverage. */
export function loopHead(top: Strategy, rates: SiteRates): LoopHeadView {
  // The coins without repeats, in the order of the holdings (one symbol is one coin within a loop).
  const held = new Map(top.holdings.map((holding) => [holding.symbol, holding.coinType]));
  const group = groupOfLoop(top, rates);
  const coinList = [...held].map(([symbol, coinType]) => ({ symbol, iconSrc: coinIconSrc(symbol), href: coinLinkOf(coinType, group, rates) }));
  const shown = coinList.slice(0, HEAD_ICONS_MOST);
  const hidden = coinList.length - shown.length;
  return {
    coins: coinList,
    shownCoins: shown,
    moreCoinsText: hidden > 0 ? `+${hidden}` : null,
    title: titleOf(top, rates),
    appsText: `on ${loopAppsText(top)}`,
    tag: tagOf(top),
    apps: top.protocols.map((protocol) => ({
      protocol,
      name: appOf(protocol).name,
      href: appHrefOf(protocol),
      iconSrc: appIconSrc(protocol),
    })),
  };
}

/** One of the four figures under the head. */
export interface LoopTile {
  /** The figure's label. */
  label: string;
  /** The figure as shown: "48.94%", "×8.5", "$10K", "No limit". */
  text: string;
  /** The raw figure: a fraction per year, a leverage, dollars, or `null` for "No limit". */
  value: number | null;
  /** A small line under the figure: "for $1,000", "9.79% at $130K"; `null` for none. */
  note: string | null;
  /** The loop's average of the last 90 days, under the max APR; `below`: a plain deposit paid more over the same days. */
  past?: { text: string; below: boolean };
  /** True for the figure set apart (the max APR). */
  accent: boolean;
}

/** What the loop pays with half the money it takes: "9.79% at $130K"; `null` without a size limit. */
export function halfSizeText(loop: Strategy): string | null {
  if (loop.maxSizeUsd === null || loop.maxSizeUsd < 1 || loop.halfSizeApr === null) return null;
  return `${percent(loop.halfSizeApr)}% at ${upToUsd(loop.maxSizeUsd / 2)}`;
}

/**
 * The four figures of the loop at its highest leverage: max APR (with its `past` average, when
 * known), max leverage, plain deposit, size limit.
 */
export function loopTiles(top: Strategy, rates: SiteRates, past: PastAverage | null = null): LoopTile[] {
  const plain = plainOf(top, rates);
  return [
    { label: 'Max APR', text: `${percent(top.netApr)}%`, value: top.netApr, note: `for ${LISTED_LOOP_TEXT}`, accent: true, ...(past === null ? {} : { past: pastText(past) }) },
    { label: 'Max leverage', text: `×${top.leverage.toFixed(1)}`, value: top.leverage, note: null, accent: false },
    { label: 'Plain deposit pays', text: `${percent(plain)}%`, value: plain, note: null, accent: false },
    {
      label: sizeLimitKind(top) === 'deposit' ? 'Beats a deposit up to' : 'Fits up to',
      text: top.maxSizeUsd === null ? 'No limit' : upToUsd(top.maxSizeUsd),
      value: top.maxSizeUsd,
      note: halfSizeText(top),
      accent: false,
    },
  ];
}

/**
 * The page's answer-first sentence under its headline, dated, from the figures the page shows at the
 * highest leverage (the head's tiles and the liquidation facts): "As of 10 Dec 2026, 20:02 UTC, the
 * USDC / USDT loop on NAVI and Scallop pays 31.71% a year on $1,000 at up to ×7.1 leverage, before swap costs,
 * against 11.01% for a plain USDC deposit on NAVI. It is liquidated if USDC falls 4.13% against
 * USDT, and it fits up to $22K of your own money."
 */
export function loopAsOf(top: Strategy, rates: SiteRates): DatedText {
  const first = top.holdings[0]!;
  const plain = plainOf(top, rates);
  const swaps = top.swaps.length > 0 ? ', before swap costs' : '';
  const pays = `the ${titleOf(top, rates)} loop on ${loopAppsText(top)} ${yearlyText(top.netApr)} on ${LISTED_LOOP_TEXT} at ${leverageWords(top.leverage)}${swaps}`;
  const against = `against ${percent(plain)}% for a plain ${first.symbol} deposit on ${appOf(first.protocol).name}`;
  return { before: 'As of ', atMs: rates.updatedAtMs, after: `, ${pays}, ${against}. ${liquidationWords(top, rates)}, ${sizeWords(top)}.` };
}

/** The nearest liquidation in words, as the position's facts give it: "It is liquidated if USDC falls 4.13% against USDT". */
function liquidationWords(top: Strategy, rates: SiteRates): string {
  if (!Number.isFinite(shownHealth(healthOf(top)))) return 'No price move can liquidate it';
  const nearest = nearestByPrice(top, rates);
  if (nearest === null) return `Only debt growth can liquidate it, as ${oneFeedText(top.risks[0]!)}`;
  return `It is liquidated if ${nearest.collateralSymbol} falls ${percent(Math.max(0, nearest.buffer))}% against ${nearest.debtSymbol}`;
}

/** The size limit in words, as the head's last tile gives it: "it fits up to $22K of your own money". */
function sizeWords(top: Strategy): string {
  const kind = sizeLimitKind(top);
  if (kind === null) return 'and no app limits its size';
  if (top.maxSizeUsd! < 1) {
    if (kind === 'room') return 'but a pool it needs has no room left';
    if (kind === 'swap') return 'but a swap it needs finds no route';
    if (kind === 'exit') return 'but a swap that closes it finds no route';
    return 'but a plain deposit pays more at any size';
  }
  const upTo = `up to ${upToUsd(top.maxSizeUsd!)} of your own money`;
  if (kind === 'deposit') return top.costsCounted ? `and its first year, costs paid, beats a plain deposit ${upTo}` : `and it beats a plain deposit ${upTo}, costs aside`;
  return kind === 'exit' ? `and it can be closed again with ${upTo}` : `and it fits ${upTo}`;
}

/**
 * What sets a loop's size limit: 'room' when a pool runs out of room, 'swap' when a swap finds no
 * route, 'exit' when a swap that closes it finds none or gets dear, 'deposit' when its own money moves the rates until a plain deposit pays more (in the
 * first year, opening and closing counted, unless `costsCounted` is false). `null`
 * without a limit.
 */
export function sizeLimitKind(loop: Strategy): 'room' | 'swap' | 'exit' | 'deposit' | null {
  if (loop.maxSizeUsd === null) return null;
  if (loop.maxSizeUsd === loop.roomLimitUsd) return 'room';
  if (loop.maxSizeUsd === loop.swapLimitUsd) return 'swap';
  if (loop.exit !== null && loop.maxSizeUsd === loop.exit.usd) return 'exit';
  return 'deposit';
}

/** A pile of coins in an app on the diagram. */
export interface DiagramCoin {
  /** Marks a pile of coins. */
  kind: 'coin';
  /** The coin's symbol. */
  label: string;
  /** What it is there and in which app: "Deposited on NAVI", "Borrowed on Suilend". */
  caption: string;
  /** True for a loan, false for a deposit. */
  borrowed: boolean;
  /** The protocol id of the app the pile sits in. */
  protocol: string;
  /** The app's name. */
  appName: string;
  /** The app's profile page ("/apps/navi"); null for an app without one. */
  appHref: string | null;
  /** The app's colour in diagrams (a CSS colour). */
  appColor: string;
  /** The coin's logo file, or `null` when it has none. */
  iconSrc: string | null;
  /** The coin's own page ("/earn/usdc"); null when it has none. */
  coinHref: string | null;
}

/** A move between two piles on the diagram: "Borrow", "Swap", "Deposit". */
export interface DiagramAction {
  /** Marks a move. */
  kind: 'action';
  /** The move's word. */
  label: string;
}

/** One stop on the diagram, in the order money passes it. */
export type DiagramStop = DiagramCoin | DiagramAction;

/** A coin on an open path, with the moves written on the arrow that leads to it. */
export interface DiagramLink {
  /** The moves between the previous coin and this one, joined with ", "; `null` for the first coin. */
  arrowLabel: string | null;
  /** The coin. */
  coin: DiagramCoin;
}

/** The loop as a diagram: stops around a ring when the money comes back, along a line when it does not. */
export interface DiagramView {
  /** True when the last stop leads back to the first (draw a ring); false for a line. */
  closed: boolean;
  /** Every stop, coins and moves, in the order money passes them. */
  stops: DiagramStop[];
  /** For a line: the coins in order, each with the moves on the arrow before it. Empty for a ring. */
  chain: DiagramLink[];
  /** The word by the ring's turning arrow ("repeats"); `null` for a line. */
  repeatsLabel: string | null;
}

/** The diagram of the loop at its highest leverage. */
export function loopDiagram(top: Strategy, rates: Pick<SiteRates, 'legs' | 'coins'>): DiagramView {
  const { steps, closed } = stepsOf(top);
  const stops: DiagramStop[] = steps.map((step) => {
    if (step.kind === 'action') return { kind: 'action', label: step.label };
    const app = appOf(step.protocol);
    return {
      kind: 'coin',
      label: step.label,
      caption: step.caption,
      borrowed: step.borrowed,
      protocol: step.protocol,
      appName: app.name,
      appHref: appHrefOf(step.protocol),
      appColor: app.color,
      iconSrc: coinIconSrc(step.label),
      coinHref: coinHrefOf(step.coinType, rates),
    };
  });
  const chain: DiagramLink[] = [];
  if (!closed) {
    // Coins in a row, each action written on the arrow between them.
    let actions: string[] = [];
    for (const stop of stops) {
      if (stop.kind === 'action') {
        actions.push(stop.label);
        continue;
      }
      chain.push({ arrowLabel: chain.length > 0 ? actions.join(', ') : null, coin: stop });
      actions = [];
    }
  }
  return { closed, stops, chain, repeatsLabel: closed ? LOOP_COPY.repeats : null };
}
