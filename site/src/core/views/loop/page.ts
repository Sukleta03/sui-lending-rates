import { amountOf, LISTED_LOOP_USD, upToUsd, type SiteHistory, type SiteRates } from '../../backend.ts';
import { appHrefOf, appOf } from '../../data/apps.ts';
import { startingAmount } from '../../data/coins.ts';
import { emberExitNote, emberExitOf } from '../../data/ember-exit.ts';
import { endText } from '../../data/ends.ts';
import { percent, type DatedText } from '../../data/format.ts';
import { partsAddingUp } from '../../data/parts.ts';
import { fitsAmount, groupOfLoop, hrefOfGroup, listedLoop, notesOf, priceOf, strategyAt, summaryOf, type HistoryPoint, type Note, type Strategy } from '../../data/strategy.ts';
import { appIconSrc } from '../../icons.ts';
import { familyBest, isLoopId, type Crumb, loopCrumbs, type RelatedLoop } from './address.ts';
import { LOOP_COPY } from './copy.ts';
import { type BuiltHistory, DEFAULT_HISTORY_RANGE, type HistorySectionView, historyCaveat, historySection, joinNotes, readySection, type PastAverage } from './history.ts';
import { type LoopHeadView, loopHead, type LoopTile, loopTiles, loopAsOf, sizeLimitKind, type DiagramView, loopDiagram } from './overview.ts';
import { type PositionView, levelForSlider, openingLevel, paybackCaution, positionView } from './position.ts';

/**
 * The page of one loop as a whole: where the result comes from, its bonus programs, the facts to read
 * before opening it, and everything put together from the strategies worked out for the controls.
 * Words and rules only, no markup.
 */

/** One part of the yearly result. */
export interface ResultPart {
  /** "Interest earned", "Bonus rewards", "Interest paid". */
  label: string;
  /** The part, a fraction of own money per year: positive for earned, negative for paid. */
  value: number;
  /** 'plus' for what is earned, 'minus' for what is paid. */
  tone: 'plus' | 'minus';
  /** How the ledger prints it: what is earned, the bonus rewards among it, or what is paid. */
  kind: 'earned' | 'bonus' | 'paid';
  /** The part as shown with its sign: "+92.30%", "−44.70%". */
  text: string;
  /** Its bar's length on the shared scale, from 0 to 1. */
  share: number;
}

/** The yearly result split into what is earned and what is paid, on one scale. */
export interface ResultPartsView {
  /** The heading: "Where the 47.59% at ×3.12 comes from"; no leverage for the plain deposit. */
  heading: string;
  /** The parts larger than 0.005%, earned first. */
  parts: ResultPart[];
  /** What is kept: the net APR. */
  net: {
    /** "You keep". */
    label: string;
    /** The net APR, a fraction per year. */
    value: number;
    /** The net APR as shown, without a sign: "47.40%". */
    text: string;
    /** Its bar's length on the shared scale, from 0 to 1 (0 when the net is negative). */
    share: number;
  };
}

/**
 * The parts of the position's yearly result. A coin's own growth (a vault share's price, a staking
 * token's worth in SUI) is its own row, apart from interest, as on the deposit rates page. The
 * parts' texts are rounded so that they add up to the net as printed (`partsAddingUp`).
 */
export function resultParts(loop: Strategy): ResultPartsView {
  const all = [
    { label: 'Interest earned', value: loop.interestEarned - loop.growthEarned, tone: 'plus' as const, kind: 'earned' as const },
    { label: 'Price growth', value: loop.growthEarned, tone: 'plus' as const, kind: 'earned' as const },
    { label: 'Bonus rewards', value: loop.rewards, tone: 'plus' as const, kind: 'bonus' as const },
    { label: 'Interest paid', value: -(loop.interestPaid - loop.growthPaid), tone: 'minus' as const, kind: 'paid' as const },
    { label: 'Debt price growth', value: -loop.growthPaid, tone: 'minus' as const, kind: 'paid' as const },
  ];
  const rounded = partsAddingUp(
    all.map((row) => row.value),
    loop.netApr,
  );
  const rows = all.map((row, i) => ({ ...row, shown: rounded[i]! })).filter((row) => Math.abs(row.shown) >= 0.00005);
  const scale = Math.max(loop.interestEarned + Math.max(0, loop.rewards), loop.interestPaid, 0.0001);
  return {
    heading: `Where the ${percent(loop.netApr)}%${loop.leverage > 1.005 ? ` at ×${loop.leverage.toFixed(2)}` : ''} comes from`,
    parts: rows.map(({ shown, ...row }) => ({
      ...row,
      text: `${shown < 0 ? '−' : '+'}${percent(Math.abs(shown))}%`,
      share: Math.abs(row.value) / scale,
    })),
    net: { label: LOOP_COPY.keep, value: loop.netApr, text: `${percent(loop.netApr)}%`, share: Math.max(0, loop.netApr) / scale },
  };
}

/** One bonus program behind a holding of the loop. */
export interface RewardRow {
  /** A key unique on the page. */
  key: string;
  /** The protocol id of the app that pays it. */
  protocol: string;
  /** The app's logo file, or `null` when it has none. */
  appIconSrc: string | null;
  /** The app's profile page ("/apps/current"); null for an app without one. */
  appHref: string | null;
  /** The app's name: "Current". */
  appName: string;
  /** The holding it pays on: "USDC deposit", "USDT loan". */
  what: string;
  /** Where and in what: "on NAVI, paid in NAVX" (`detailBefore`, `appName`, `detailAfter`). */
  detail: string;
  /** The words of `detail` before the app's name: "on ". */
  detailBefore: string;
  /** The words of `detail` after the app's name: ", paid in NAVX". */
  detailAfter: string;
  /** What it pays today as if all year, a fraction; `null` when the reward coin has no price. */
  todayApr: number | null;
  /** `todayApr` as shown: "12.34%" or "no price". */
  todayText: string;
  /** The part the numbers count, a fraction per year; `null` when unknown. */
  countedApr: number | null;
  /** `countedApr` as shown: "3.21%" or "—". */
  countedText: string;
  /** The counted part over today's rate, 0 to 1; `null` when either is missing or today's is not above zero. */
  share: number | null;
  /** True when less than 99.5% of today's rate is counted (the page marks it). */
  cut: boolean;
  /** "26% of it" when `cut`, else `null`. */
  cutText: string | null;
  /** When it ends, ms since 1970; `null` when it states no end. */
  endsAtMs: number | null;
  /** The end as shown: the day on the server, "12 Dec, in 2 days" in the browser, "No set end". */
  endText: string;
}

/** The bonus rewards section; `null` when the loop has no bonus program. */
export interface RewardsView {
  /** The heading. */
  heading: string;
  /** The hint by the heading (hidden on narrow screens). */
  hint: string;
  /** The column headings. */
  columns: readonly string[];
  /** The programs, in the order of the loop's holdings. */
  rows: RewardRow[];
  /** The paragraph under the table. */
  explainer: string;
}

/**
 * The bonus programs behind the loop's rewards: what each pays today, the part the numbers count
 * and when it ends. `nowMs` is null on the server: the end day alone then. `null` without programs.
 */
export function rewardsView(loop: Strategy, rates: SiteRates, nowMs: number | null): RewardsView | null {
  const rows = loop.holdings.flatMap((held) => {
    const leg = rates.legs.find((candidate) => candidate.protocol === held.protocol && candidate.coinType === held.coinType);
    // Collateral that is not lent out (Scallop) earns no supply rewards.
    if (!leg || (held.side === 'deposit' && !leg.collateralEarns && held.rewardApr === 0)) return [];
    const side = held.side === 'deposit' ? 'supply' : 'borrow';
    return (leg.rewards ?? []).filter((reward) => reward.side === side).map((reward) => ({ held, reward }));
  });
  if (rows.length === 0) return null;
  return {
    heading: LOOP_COPY.rewardsHeading,
    hint: LOOP_COPY.rewardsHint,
    columns: LOOP_COPY.rewardsColumns,
    rows: rows.map(({ held, reward }, i) => {
      const share =
        reward.todayApr !== null && reward.todayApr > 0 && reward.countedApr !== null ? reward.countedApr / reward.todayApr : null;
      const cutText = share !== null && share < 0.995 ? `${Math.round(share * 100)}% of it` : null;
      return {
        // The position in the list is added: one holding can have two programs paid in the same coin.
        key: `${held.protocol}${held.symbol}${reward.side}${reward.symbol}|${i}`,
        protocol: held.protocol,
        appIconSrc: appIconSrc(held.protocol),
        appHref: appHrefOf(held.protocol),
        appName: appOf(held.protocol).name,
        what: `${held.symbol} ${held.side === 'deposit' ? 'deposit' : 'loan'}`,
        detail: `on ${appOf(held.protocol).name}, paid in ${reward.symbol}`,
        detailBefore: 'on ',
        detailAfter: `, paid in ${reward.symbol}`,
        todayApr: reward.todayApr,
        todayText: reward.todayApr === null ? 'no price' : `${percent(reward.todayApr)}%`,
        countedApr: reward.countedApr,
        countedText: reward.countedApr === null ? '—' : `${percent(reward.countedApr)}%`,
        share,
        cut: cutText !== null,
        cutText,
        endsAtMs: reward.endsAtMs,
        endText: endText(reward.endsAtMs, nowMs),
      };
    }),
    explainer: LOOP_COPY.rewardsExplainer,
  };
}

/** Why the size is limited, after "Works for up to about $10K of your own money at ×8.5.". */
export function sizeLimitText(loop: Strategy): string {
  const kind = sizeLimitKind(loop);
  if (kind === 'room') return 'Above that a pool involved runs out of room.';
  if (kind === 'swap') {
    const tightest = loop.swaps
      .filter((swap) => swap.limitUsd !== null)
      .sort((a, b) => a.limitUsd! / a.multiple - b.limitUsd! / b.multiple)[0];
    if (tightest?.via === 'mint') return `Above that the Ember vault has no room to mint more ${tightest.toSymbol}.`;
    const which = tightest === undefined ? 'a swap it needs' : `the ${tightest.fromSymbol} → ${tightest.toSymbol} swap`;
    if (tightest !== undefined && !tightest.routeEnds) {
      return `Above that ${which} is larger than any size we price (${upToUsd(tightest.limitUsd!)}): it may go through, at a cost we do not know.`;
    }
    return `Above that ${which} finds no route that keeps the price: the DEXes on Sui do not hold enough of the coins.`;
  }
  if (kind === 'exit') {
    const { reason, swap } = loop.exit!;
    if (swap === null) return 'The way out sets this limit: with more, the swaps that close it cost over 1% of your money more than they do for a small position.';
    if (swap.via === 'atomic') return `The way out sets this limit: Ember Atomic's reserve, shared with everyone, buys no more ${swap.fromSymbol} than that at once.`;
    const back = `the ${swap.fromSymbol} → ${swap.toSymbol} swap that closes it`;
    return reason === 'route'
      ? `The way out sets this limit: above it ${back} finds no route that keeps the price, so you could not leave in one go.`
      : `The way out sets this limit: above it ${back} is larger than any size we price (${upToUsd(swap.limitUsd)}), so we do not know what leaving costs.`;
  }
  return loop.costsCounted
    ? 'Above that your own deposits and loans move the rates so far that, with opening and closing paid, a plain deposit brings more in the first year.'
    : 'Above that your own deposits and loans move the rates so far that a plain deposit pays more. Opening and closing are left out here: they cost more than this loop gains on the deposit in its first year.';
}

/** The size note at the end of the notes; `null` when the loop has no size limit at this leverage. */
export function sizeNote(base: Strategy | null): string | null {
  if (base === null || base.maxSizeUsd === null) return null;
  if (base.maxSizeUsd < 1) {
    const kind = sizeLimitKind(base);
    if (kind === 'room') return 'A pool it needs has no room left right now.';
    if (kind === 'swap') return 'A swap it needs finds no route right now.';
    if (kind === 'exit') return 'A swap that closes it finds no route right now.';
    return 'At this leverage a plain deposit pays more right now.';
  }
  const upTo = `up to about ${upToUsd(base.maxSizeUsd)} of your own money at ×${base.leverage.toFixed(1)}`;
  const beats = sizeLimitKind(base) === 'deposit';
  const half = `half of that, ${upToUsd(base.maxSizeUsd / 2)}`;
  const pays =
    base.halfSizeApr === null
      ? ''
      : beats
        ? ` With that much ${base.costsCounted ? 'the first year brings the same as the deposit, opening and closing paid' : 'it pays the same as the deposit'}; with ${half}, it pays ${percent(base.halfSizeApr)}% a year.`
        : ` With ${half}, it pays ${percent(base.halfSizeApr)}%.`;
  return `${beats ? `Beats a plain deposit for ${upTo}` : `Works for ${upTo}`}.${pays} ${sizeLimitText(base)}`;
}

/** The notes section: plain-words facts to read before opening the position. */
export interface NotesView {
  /** The heading. */
  heading: string;
  /** The facts, in order: positions and liquidation, pair modes, rewards share, swaps, borrow fee, rates time, size limit. */
  items: Note[];
  /** The time of the rates the notes name (ms since 1970); `notesAt` puts a later one in. */
  ratesAtMs: number;
}

/** The notes of the position at the amount typed, and the size limit at today's rates. */
export function notesView(loop: Strategy, base: Strategy | null, rates: SiteRates): NotesView {
  const size = sizeNote(base);
  const exit = emberExitOf(loop, rates);
  const last = [exit === null ? null : emberExitNote(exit, loop), size].filter((note) => note !== null);
  return { heading: LOOP_COPY.notesHeading, items: [...notesOf(loop, rates), ...last], ratesAtMs: rates.updatedAtMs };
}

/**
 * The notes naming the rates of `atMs`: a refresh that brings nothing but a new time changes only
 * the time the notes give, without working the page out again.
 */
export function notesAt(notes: NotesView, atMs: number): NotesView {
  if (atMs === notes.ratesAtMs) return notes;
  return { ...notes, items: notes.items.map((item) => (typeof item === 'string' ? item : { ...item, atMs })), ratesAtMs: atMs };
}

/** Everything the page of a loop shows once the loop is known. */
export interface LoopReadyView {
  /** The loop can be shown. */
  status: 'ready';
  /** The loop's id (`loop:navi.USDC:navi.USDT`). */
  id: string;
  /** The breadcrumb trail. */
  crumbs: Crumb[];
  /** The loop's family of coins and its page; `null` when it has none. */
  group: { name: string; href: string } | null;
  /** The head: coins, title, kind, apps. */
  head: LoopHeadView;
  /** The dated answer-first sentence under the headline (`loopAsOf`). */
  asOf: DatedText;
  /** Under it, when the bonus may end before the loop has earned its opening cost back (`paybackCaution`); else `null`. */
  caution: string | null;
  /** The four figures at the highest leverage. */
  tiles: LoopTile[];
  /** "How this loop works" and its sentence. */
  howItWorks: {
    /** "How this loop works". */
    heading: string;
    /** The loop in one or two sentences, from `summaryOf`. */
    summary: string;
  };
  /** The diagram. */
  diagram: DiagramView;
  /** The history section. */
  history: HistorySectionView;
  /** Where the result comes from. */
  parts: ResultPartsView;
  /** The bonus programs; `null` when there are none. */
  rewards: RewardsView | null;
  /** The notes. */
  notes: NotesView;
  /** The position panel. */
  position: PositionView;
}

/** What the page shows: nothing yet, a "not available" line, or the loop. */
export type LoopPageView =
  | {
      /** The fallback page has not found its loop yet: show an empty busy box. */
      status: 'waiting';
    }
  | {
      /**
       * 'missing': the address names no loop (empty, mistyped or cut short). 'unavailable': it
       * names a loop that cannot be built now (a pool it needs is full, or it no longer pays).
       */
      status: 'missing' | 'unavailable';
      /** The sentence. */
      text: string;
      /** The link after it. */
      linkText: string;
      /** Where the link leads. */
      href: string;
      /** For 'missing': the best loop of each family, under a heading. */
      instead: { heading: string; loops: RelatedLoop[] } | null;
    }
  | LoopReadyView;

/** The strategies a page works with, worked out from the state of its controls. */
export interface LoopModels {
  /** The loop as the lists show it (`listedLoop`); `null` when it cannot be built. */
  top: Strategy | null;
  /** The text in the amount field. */
  amountText: string;
  /** The amount in coins. */
  amount: number;
  /** The amount in dollars at market value. */
  ownUsd: number;
  /** The position at the chosen level and amount: its own money moves the rates it gets. */
  loop: Strategy | null;
  /** The same position with `LISTED_LOOP_USD`, what the headline is worked out for. */
  base: Strategy | null;
  /** The amounts the field has just refused in a row, 0 for none. */
  refusals: number;
  /** The leverage a link asked for when the loop takes less now; absent or `null` otherwise. */
  askedLeverage?: number | null;
}

/**
 * The strategies of a page: `level` 1 is the highest leverage the apps allow, `null` the one the
 * calculator opens at (`openingLevel`); `typed` is `null`
 * until the visitor types, then the field holds about $1,000 in the loop's first coin.
 */
export function loopModels(id: string | null, rates: SiteRates, picked: number | null, typed: string | null, refusals = 0): LoopModels {
  const top = id ? listedLoop(id, rates) : null;
  const level = picked ?? (top ? openingLevel(top) : 1);
  const amountText = typed ?? (top ? startingAmount(priceOf(top.holdings[0]!, rates)) : '1000');
  const amount = amountOf(amountText);
  const ownUsd = top ? amount * priceOf(top.holdings[0]!, rates) : 0;
  return {
    top,
    amountText,
    amount,
    ownUsd,
    loop: id ? strategyAt(id, rates, level, ownUsd) : null,
    base: id ? strategyAt(id, rates, level, LISTED_LOOP_USD) : null,
    refusals,
  };
}

/** Inputs of the page's view that are not strategies. */
export interface LoopPageInputs {
  /** The loop's id; `null` while the fallback page looks for it; `''` when there is none. */
  id: string | null;
  /**
   * True when the id was read from the address (the fallback page): an id that names no loop is
   * then not found. A built page's id always names a loop, even once its coins leave the rates.
   */
  fromAddress?: boolean;
  /** The rates. */
  rates: SiteRates;
  /** The daily history: `undefined` while loading, `null` when it failed. */
  history: SiteHistory | null | undefined;
  /** The loop's history at the settled leverage. */
  past: HistoryPoint[];
  /** The chart's range in days. */
  range: number;
  /** Milliseconds now; `null` on the server and before the page is live. */
  nowMs: number | null;
  /** The loop's average of the last 90 days at the highest leverage; absent or `null` when not known. */
  average?: PastAverage | null;
}

/** The whole page from its strategies and inputs. */
export function loopPageView(models: LoopModels, inputs: LoopPageInputs): LoopPageView {
  const { top, loop, base } = models;
  const { id, rates } = inputs;
  if (id === null) return { status: 'waiting' };
  if (id === '' || (inputs.fromAddress && !isLoopId(id, rates))) {
    return { status: 'missing', text: LOOP_COPY.notFound, linkText: LOOP_COPY.notFoundLink, href: LOOP_COPY.unavailableHref, instead: { heading: LOOP_COPY.notFoundInstead, loops: familyBest(rates) } };
  }
  if (!top || !loop || top.kind === 'deposit') {
    return { status: 'unavailable', text: LOOP_COPY.unavailable, linkText: LOOP_COPY.unavailableLink, href: LOOP_COPY.unavailableHref, instead: null };
  }
  const group = groupOfLoop(top, rates);
  return {
    status: 'ready',
    id,
    crumbs: loopCrumbs(top, rates),
    group: group ? { name: group.name, href: hrefOfGroup(group) } : null,
    head: loopHead(top, rates),
    asOf: loopAsOf(top, rates),
    caution: paybackCaution(top, rates),
    tiles: loopTiles(top, rates, inputs.average ?? null),
    howItWorks: { heading: LOOP_COPY.howItWorks, summary: summaryOf(top) },
    diagram: loopDiagram(top, rates),
    history: historySection(loop, inputs.history, inputs.past, inputs.range, historyCaveat(loop, rates)),
    // No yield is given for an amount that does not fit: the parts are then those of the listed amount.
    parts: resultParts(base !== null && !fitsAmount(loop, models.ownUsd) ? base : loop),
    rewards: rewardsView(loop, rates, inputs.nowMs),
    notes: notesView(loop, base, rates),
    position: positionView(top, loop, base, rates, models.amountText, models.amount, models.ownUsd, models.refusals, models.askedLeverage ?? null),
  };
}

/**
 * The page's view of the same loop at the same leverage, at the amount the page starts with (about
 * $1,000) instead of the one typed: what anyone opening a link without an amount sees. `view` itself
 * when the loop cannot be worked out.
 */
export function startingPositionView(view: LoopReadyView, rates: SiteRates): LoopReadyView {
  const top = listedLoop(view.id, rates);
  if (!top) return view;
  const level = levelForSlider(view.id, rates, top, view.position.leverage.value);
  const standard = loopPageView(loopModels(view.id, rates, level, null), { id: view.id, rates, history: undefined, past: [], range: DEFAULT_HISTORY_RANGE, nowMs: null });
  return standard.status === 'ready' ? standard : view;
}

/**
 * The history section shown: the view's own, or, until the browser's history arrives (and when it
 * could not be loaded), the one of `built` (worked out at build time at the leverage the page opens at)
 * while the leverage is that.
 */
export function builtHistoryView(view: LoopReadyView, built: BuiltHistory | null, range: number): HistorySectionView {
  const live = view.history;
  const { leverage } = view.position;
  if (live.state === 'ready' || !built || built.points.length < 2 || Math.abs(leverage.value - leverage.opening) > 0.005) return live;
  const points: HistoryPoint[] = built.points.map(([atMs, netApr]) => ({ atMs, netApr }));
  return readySection(live.heading, live.hint, points, range, joinNotes(built.stopped, live.caveat));
}
