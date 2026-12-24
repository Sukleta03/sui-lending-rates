import { legRatesAtSize } from './pool-rates.ts';
import { type ExitLimit, exitLimitOf, NO_SWAPS, roundTripCost, type SwapBook, swapBookOf, swapCostAt, swapLimitOf } from './swap-costs.ts';
import { LISTED_LOOP_USD, MIN_ROOM_USD, SHARE_OF_OPEN_LTV } from './thresholds.ts';
import type { SiteLeg, SiteProtocol, SitePair, SiteRates, SiteSwap } from './types.ts';

/**
 * Ways to put one coin to work across the lending apps, from a plain deposit to loops, and
 * what each pays. Pure arithmetic on the site's rates file: it runs in the browser, so the
 * visitor can change the amount and the leverage without a server.
 *
 * Rates are today's. With an amount, they are the rates the position itself would leave behind:
 * its deposits lower what the pools pay lenders, its loans raise what borrowers pay, and bonus
 * programs are shared by more money. Without one (amount 0) they are the rates on the page.
 */

/** How far from liquidation a position is opened. */
export type Caution = 'careful' | 'balanced' | 'bold';

/**
 * Share of the collateral's value that can be lost against the debt before liquidation.
 * These three levels are the site's own choice, not a protocol parameter.
 */
const BUFFER: Record<Caution, number> = { careful: 0.25, balanced: 0.12, bold: 0.05 };

/**
 * How far a position is opened: a named caution, or a share from 0 to 1 of the most the app
 * lets one borrow. 1 is the highest leverage the strategy can reach.
 */
export type Level = Caution | number;

/**
 * Categories whose coins follow one price, so a debt in one against another is not a bet on
 * price. Staking tokens are worth a rising amount of SUI, and dollar tokens that earn by price a
 * rising amount of dollars: against their base the bet is only that they keep that value.
 */
const PRICE_FAMILY: Readonly<Record<string, string>> = { stablecoin: 'usd', 'yield-dollar': 'usd', bitcoin: 'btc', sui: 'sui', 'staked-sui': 'sui' };

/** Size searches stop at this many dollars when no pool limits a strategy. */
const NO_ROOM_LIMIT_USD = 1e10;

export type StrategyKind = 'deposit' | 'loop' | 'relay' | 'cross-loop';

/** The part of the rates file strategies are worked out from. */
export type StrategyRates = Pick<SiteRates, 'legs' | 'pairs' | 'swaps'>;

/** One swap a strategy makes once, when it is opened. */
export interface StrategySwap {
  fromCoinType: string;
  toCoinType: string;
  fromSymbol: string;
  toSymbol: string;
  /** Dollars swapped, as a multiple of own money. */
  multiple: number;
  /** Cost as a fraction of the dollars swapped, at the strategy's amount. `null`: no quote. */
  cost: number | null;
  /**
   * Most dollars the swap is known to go through for: below the first size without a route, or
   * the largest size quoted when every size found one. `null`: no quote.
   */
  limitUsd: number | null;
  /** True when a larger size found no route; false when the quotes simply stop at `limitUsd`. */
  routeEnds: boolean;
  /** As in `SiteSwap`: the swap is the Ember vault's own way, not a DEX's. */
  via?: SiteSwap['via'];
}

/** One pile of coins in one app, per 1 of the visitor's own money. */
export interface Holding {
  side: 'deposit' | 'debt';
  protocol: SiteProtocol;
  coinType: string;
  symbol: string;
  /** Size as a multiple of the visitor's own money. */
  multiple: number;
  /**
   * Interest earned on a deposit or paid on a debt, a fraction of the holding per year. Includes
   * `tokenApr`: everything is counted in the base coin (SUI for staking tokens).
   */
  interestApr: number;
  /** The part of `interestApr` that is the coin's own staking yield. */
  tokenApr: number;
  /** Bonus rewards on the holding, a fraction of it per year. */
  rewardApr: number;
}

/** One borrowing position and how close it sits to liquidation. */
export interface PositionRisk {
  protocol: SiteProtocol;
  collateralSymbol: string;
  debtSymbol: string;
  /** Debt per dollar of collateral, in the app's dollars. */
  borrowShare: number;
  /**
   * Debt per dollar of collateral at market value: the borrow share, unless the app values one of
   * the coins apart from the market (a staking token counted as SUI). This sets how far a loop goes.
   */
  marketShare: number;
  liquidationThreshold: number;
  /** Liquidation threshold over the borrow share: liquidation starts when it falls to 1. */
  healthFactor: number;
  /** True when the terms come from the app's special mode for this pair, which the account must opt into. */
  pairMode: boolean;
  /** That mode is one only the app's own leverage tool opens (Current). */
  loopOnly?: true;
  /** How much the collateral can lose against the debt coin before liquidation, a fraction. */
  buffer: number;
  /** What can still be borrowed at these terms, in the app's dollars. */
  borrowRoomUsd: number;
}

export interface Strategy {
  id: string;
  kind: StrategyKind;
  /** Apps involved, in the order money reaches them. */
  protocols: SiteProtocol[];
  holdings: Holding[];
  risks: PositionRisk[];
  /**
   * Yearly result as a fraction of the visitor's own money, and its three parts: what deposits
   * earn, bonus rewards, and what debts cost.
   */
  netApr: number;
  /** What the deposits earn, bonus rewards aside: interest plus `growthEarned`. */
  interestEarned: number;
  rewards: number;
  /** What the debts cost: interest plus `growthPaid`. */
  interestPaid: number;
  /** The part of `interestEarned` that is the deposited coins' own growth (`tokenApr`), not interest. */
  growthEarned: number;
  /** The part of `interestPaid` that is the borrowed coins' own growth (`tokenApr`), not interest. */
  growthPaid: number;
  /** All deposits as a multiple of own money. */
  leverage: number;
  /** One-time cost of opening, as a fraction of own money: borrow fees and the swaps that have a quote. */
  openCost: number;
  /** The borrow fee part of `openCost`. */
  borrowFeeCost: number;
  /** The swap part of `openCost`. */
  swapCost: number;
  /** Own money, in dollars, the rates were worked out for. 0: today's rates as they are. */
  amountUsd: number;
  /**
   * Own money, in dollars, above which the strategy stops paying more than a plain deposit of the
   * coin it starts from (its own size has moved the rates too far; see `costsCounted`), some pool involved runs out of
   * room, or a swap that opens or closes it cannot be made in one go at a fair cost, whichever comes
   * first. `null`: none of it happens.
   */
  maxSizeUsd: number | null;
  /**
   * True when `maxSizeUsd` counts what opening and closing cost against the first year. False for a
   * strategy that does not earn them back in a year even with `LISTED_LOOP_USD`: it is then held to
   * the yearly rates alone.
   */
  costsCounted: boolean;
  /** What it pays a year at half of `maxSizeUsd`, a fraction. `null` for a deposit, and without a limit. */
  halfSizeApr: number | null;
  /** Own money above which some pool involved runs out of room. `null`: no limit. */
  roomLimitUsd: number | null;
  /** Own money above which a swap it needs finds no route. `null`: no limit found. */
  swapLimitUsd: number | null;
  /** The most own money it can be closed with again. `null`: no limit found. */
  exit: ExitLimit | null;
  /** The swaps between coins the strategy makes when it is opened. */
  swaps: StrategySwap[];
}

/**
 * Every strategy that starts with depositing `coinType`, best first: the best plain deposit
 * per app, the best loop per app, and the best two-app strategies per ordered pair of apps.
 * Left out: strategies that lose money, and those that borrow yet pay no more than a plain
 * deposit of the coin in the app they start in. With `everyPair`, one-app loops are kept for
 * every coin that can be borrowed, not only the best one.
 */
export function strategiesFor(
  coinType: string,
  rates: StrategyRates,
  level: Level,
  options: { everyPair?: boolean; amountUsd?: number } = {},
): Strategy[] {
  // A file on disk or in a cache may lack either list.
  const legs = rates.legs ?? [];
  const pairs = rates.pairs ?? [];
  const forLoans = loanPairs(pairs);
  const book = swapBookOf(rates);
  const amountUsd = Math.max(0, options.amountUsd ?? 0);
  const best = new Map<string, { strategy: Strategy; build: Build; start: SiteLeg }>();
  const offer = (slot: string, build: Build, start: SiteLeg, floor = 0) => {
    if (!(build.netApr(amountUsd) > floor)) return;
    const strategy = build(amountUsd);
    // A swap it needs cannot be made even for a small amount.
    if (strategy.swapLimitUsd !== null && strategy.swapLimitUsd < MIN_ROOM_USD) return;
    const current = best.get(slot);
    if (current !== undefined && !(strategy.netApr > current.strategy.netApr)) return;
    // Nor one that cannot be left again: a swap back finds no route even for a small amount.
    const exit = exitLimitOf(strategy.swaps, book);
    if (exit !== null && exit.reason === 'route' && exit.usd < MIN_ROOM_USD) return;
    best.set(slot, { strategy, build, start });
  };
  const inApp = (protocol: SiteProtocol) => legs.filter((leg) => leg.protocol === protocol);
  // The second app's side of a cross-loop does not depend on the first's: worked out once per pair of legs.
  const backs = new Map<SiteLeg, Array<{ back: SiteLeg; position: PositionRisk }>>();
  const backsOf = (second: SiteLeg) => {
    let found = backs.get(second);
    if (found === undefined) {
      found = inApp(second.protocol).flatMap((back) => {
        const position = positionFor(second, back, forLoans, level);
        return position === null ? [] : [{ back, position }];
      });
      backs.set(second, found);
    }
    return found;
  };

  for (const start of legs.filter((leg) => leg.coinType === coinType)) {
    const home = start.protocol;
    const plain = deposit(start);
    if (hasRoom(start)) offer(`deposit|${home}`, plain, start);
    // Borrowing adds risk: it has to beat simply leaving the coin where it starts.
    const floor = Math.max(0, plain.netApr(amountUsd));

    for (const debt of inApp(home)) {
      const looped = positionFor(start, debt, pairs, level);
      if (looped !== null) offer(options.everyPair ? `loop|${home}|${debt.coinType}` : `loop|${home}`, loop(start, debt, looped, book), start, floor);
      const position = positionFor(start, debt, forLoans, level);
      if (position === null) continue;

      for (const second of legs) {
        if (second.protocol === home || !samePrice(debt, second) || !hasRoom(second)) continue;
        offer(`relay|${home}|${second.protocol}`, relay(start, debt, position, second, book), start, floor);

        for (const { back, position: backPosition } of backsOf(second)) {
          if (!samePrice(back, start)) continue;
          offer(
            `cross-loop|${home}|${second.protocol}`,
            crossLoop(start, debt, position, second, back, backPosition, book),
            start,
            floor,
          );
        }
      }
    }
  }
  return [...best.values()]
    .map(({ strategy, build, start }) => withSizeLimit(strategy, build, deposit(start), book))
    .sort((a, b) => b.netApr - a.netApr);
}

/**
 * One strategy rebuilt from its id at another level, for a leverage slider. At level 0 nothing is
 * borrowed, so it is the plain deposit of the coin it starts from: an app that holds collateral
 * apart from lending (Scallop) pays nothing on it, but nobody without a loan leaves it there. `null` when a coin
 * it needs is no longer listed or a position it needs cannot be opened now.
 */
export function strategyAt(
  id: string,
  rates: StrategyRates,
  level: Level,
  amountUsd = 0,
): Strategy | null {
  const build = builderAt(id, rates, level);
  if (build === null) return null;
  const start = build.start;
  return withSizeLimit(build(Math.max(0, amountUsd)), build, deposit(start), build.book);
}

/**
 * Net APR of a strategy rebuilt from its id, for `amountUsd` of own money (0: at the rates as they
 * are), without its size limit: quick enough to run once per day of a history or once per row of a
 * list. `null` when it cannot be built.
 */
export function netAprOf(id: string, rates: StrategyRates, level: Level, amountUsd = 0): number | null {
  const build = builderAt(id, rates, level);
  return build === null ? null : build.netApr(Math.max(0, amountUsd));
}

/** A strategy as a function of the amount, rebuilt from its id; `start` is the coin it begins with. */
function builderAt(id: string, rates: StrategyRates, level: Level): (Build & { start: SiteLeg; book: SwapBook }) | null {
  const legs = rates.legs ?? [];
  const pairs = rates.pairs ?? [];
  const book = swapBookOf(rates);
  const [kind, ...names] = id.split(':');
  const found: SiteLeg[] = [];
  for (const name of names) {
    const dot = name.indexOf('.');
    const leg = legs.find((candidate) => candidate.protocol === name.slice(0, dot) && candidate.symbol === name.slice(dot + 1));
    if (leg === undefined) return null;
    found.push(leg);
  }
  const [a, b, c, d] = found;
  const starting = (build: Build) => Object.assign(build, { start: a!, book });
  if (kind === 'deposit' && a && found.length === 1) return starting(deposit(a));
  if (!a || !b) return null;
  if (level === 0) return starting(deposit(a));
  const position = positionFor(a, b, kind === 'loop' ? pairs : loanPairs(pairs), level);
  if (position === null) return null;
  if (kind === 'loop' && found.length === 2) return starting(loop(a, b, position, book));
  if (!c || c.protocol === a.protocol || !samePrice(b, c)) return null;
  if (kind === 'relay' && found.length === 3) return starting(relay(a, b, position, c, book));
  if (kind === 'cross-loop' && d && found.length === 4) {
    const backPosition = positionFor(c, d, loanPairs(pairs), level);
    if (backPosition === null || !samePrice(d, a)) return null;
    return starting(crossLoop(a, b, position, c, d, backPosition, book));
  }
  return null;
}

/** The first size the walk to a strategy's size limit tries. */
const SIZE_STEP_FROM_USD = 100;

/**
 * The strategy with its size limit filled in: the most own money at which its first year, opening
 * and closing paid, still brings more than the plain deposit it starts from, capped by the room left in its pools and by the sizes its
 * swaps, there and back, go through at (`exitLimitOf`). A plain deposit is limited by room only. The gap need not narrow
 * steadily (a pool past the kink of its curve can lose and then win again), so sizes are walked
 * up in steps of half again to the first that loses, and the edge is found by bisection below it.
 */
function withSizeLimit(strategy: Strategy, build: Build, plain: Build, book: SwapBook): Strategy {
  const exit = exitLimitOf(strategy.swaps, book);
  const room = lowest(lowest(strategy.roomLimitUsd, strategy.swapLimitUsd), exit?.usd ?? null);
  const lead = (amountUsd: number) => build.netApr(amountUsd) - Math.max(0, plain.netApr(amountUsd));
  const firstYear = (amountUsd: number) => lead(amountUsd) - strategy.borrowFeeCost - roundTripCost(strategy.swaps, book, amountUsd);
  const costsCounted = strategy.kind !== 'deposit' && firstYear(Math.min(LISTED_LOOP_USD, room ?? LISTED_LOOP_USD)) > 0;
  const walked = strategy.kind === 'deposit' ? room : sizeLimitOf(room, costsCounted ? firstYear : lead);
  // It is ahead with `LISTED_LOOP_USD`: the bisection's last dollar does not take it under that.
  const maxSizeUsd = costsCounted && walked !== null ? Math.max(walked, Math.min(LISTED_LOOP_USD, room ?? LISTED_LOOP_USD)) : walked;
  const halfSizeApr = strategy.kind === 'deposit' || maxSizeUsd === null ? null : build.netApr(maxSizeUsd / 2);
  return { ...strategy, exit, maxSizeUsd, costsCounted, halfSizeApr };
}

/** The size limit alone: where `ahead` stops being above zero, within `room`, what the pools and the swaps take. */
function sizeLimitOf(room: number | null, ahead: (amountUsd: number) => number): number | null {
  const top = room ?? NO_ROOM_LIMIT_USD;
  if (!(ahead(0) > 0)) return 0;
  let low = 0;
  let high = top;
  for (let size = SIZE_STEP_FROM_USD; ; size = Math.min(size * 1.5, top)) {
    if (!(ahead(size) > 0)) {
      high = size;
      break;
    }
    low = size;
    if (size >= top) return room;
  }
  // Down to a dollar, or a thousandth of the answer.
  while (high - low > Math.max(1, low * 1e-3)) {
    const middle = (low + high) / 2;
    if (ahead(middle) > 0) low = middle;
    else high = middle;
  }
  return low;
}

/**
 * A borrowing position at the given level, or `null` when the pair cannot be opened: the
 * coin is not accepted as collateral, nothing is left to borrow, the coins do not follow one
 * price, or both are the same coin. Suilend, Scallop and Current refuse one coin on both sides;
 * NAVI takes it but pays bonuses on the deposit less the loan only (`get_effective_balance` in its
 * `incentive_v3`), so such a loop always pays less than the plain deposit.
 */
export function positionFor(collateral: SiteLeg, debt: SiteLeg, pairs: SitePair[], level: Level): PositionRisk | null {
  if (collateral.protocol !== debt.protocol || !samePrice(collateral, debt)) return null;
  if (collateral.coinType === debt.coinType) return null;

  const pair = pairs.find(
    (candidate) =>
      candidate.protocol === collateral.protocol &&
      candidate.collateralCoinType === collateral.coinType &&
      candidate.debtCoinType === debt.coinType,
  );
  const borrowRoomUsd = pair?.borrowRoomUsd ?? debt.borrowRoomUsd;
  if (!hasCollateralRoom(collateral) || !(borrowRoomUsd >= MIN_ROOM_USD)) return null;
  const { openLtv, liquidationThreshold } = pair ?? collateral;
  if (!(openLtv > 0) || !(liquidationThreshold > 0)) return null;
  // The app counts a weighted debt against the collateral, both when lending and when liquidating.
  const weight = pair === undefined && (debt.borrowWeight ?? 1) > 0 ? (debt.borrowWeight ?? 1) : 1;

  const most = (openLtv * SHARE_OF_OPEN_LTV) / weight;
  const borrowShare =
    typeof level === 'number'
      ? most * Math.min(1, Math.max(0, level))
      : Math.min((liquidationThreshold * (1 - BUFFER[level])) / weight, most);
  return {
    protocol: collateral.protocol,
    collateralSymbol: collateral.symbol,
    debtSymbol: debt.symbol,
    borrowShare,
    marketShare: (borrowShare * valueOf(debt)) / valueOf(collateral),
    liquidationThreshold,
    healthFactor: liquidationThreshold / (borrowShare * weight),
    pairMode: pair !== undefined,
    ...(pair?.loopOnly ? { loopOnly: true as const } : {}),
    buffer: 1 - (borrowShare * weight) / liquidationThreshold,
    borrowRoomUsd,
  };
}

/** The pair modes a plain loan gets: a strategy across two apps borrows, it does not loop. */
function loanPairs(pairs: SitePair[]): SitePair[] {
  return pairs.filter((pair) => !pair.loopOnly);
}

/** Market value of a dollar the app counts the leg's coin at. */
function valueOf(leg: SiteLeg): number {
  return leg.valueRatio ?? 1;
}

/**
 * Whether the lending apps have another coin that follows the price of `coinType`, so that a loop
 * between the two can exist at all, whatever it pays now.
 */
export function hasLoopPartner(coinType: string, rates: Pick<SiteRates, 'legs'>): boolean {
  const kind = rates.legs.find((leg) => leg.coinType === coinType)?.kind;
  const family = kind === undefined ? undefined : PRICE_FAMILY[kind];
  return family !== undefined && rates.legs.some((leg) => leg.coinType !== coinType && PRICE_FAMILY[leg.kind] === family);
}

function samePrice(a: SiteLeg, b: SiteLeg): boolean {
  if (a.coinType === b.coinType) return true;
  const family = PRICE_FAMILY[a.kind];
  return family !== undefined && family === PRICE_FAMILY[b.kind] && yieldKnown(a) && yieldKnown(b);
}

/**
 * A staking token is set against SUI, and a dollar token that earns by price against dollars, only
 * when its own yield is measured: without it a debt in the token would look free of the growth it
 * really carries.
 */
function yieldKnown(leg: SiteLeg): boolean {
  return (leg.kind !== 'staked-sui' && leg.kind !== 'yield-dollar') || typeof leg.tokenApr === 'number';
}

function hasRoom(leg: SiteLeg): boolean {
  return leg.depositRoomUsd === null || leg.depositRoomUsd >= MIN_ROOM_USD;
}

/** Room for the leg's coin as collateral: its own cap where the app holds collateral apart. */
function hasCollateralRoom(leg: SiteLeg): boolean {
  return leg.collateralRoomUsd === undefined ? hasRoom(leg) : leg.collateralRoomUsd >= MIN_ROOM_USD;
}

/** A strategy as a function of the visitor's own money, in dollars. */
interface Build {
  (amountUsd: number): Strategy;
  /** Its `netApr` alone: a search for sizes asks for it many times and needs nothing else. */
  netApr(amountUsd: number): number;
}

/** One pile of the strategy before rates are applied: which leg, which side, how big. */
interface Part {
  side: Holding['side'];
  leg: SiteLeg;
  multiple: number;
  /** For a deposit: whether it is lent out (earns the supply rate and joins the pool). */
  lent: boolean;
  /** For a debt: what can still be borrowed at the position's terms, in the app's dollars. */
  borrowRoomUsd: number;
}

function buildOf(kind: StrategyKind, parts: Part[], risks: PositionRisk[], needs: SwapNeed[], book: SwapBook): Build {
  return Object.assign((amountUsd: number) => assemble(kind, parts, risks, needs, book, amountUsd), {
    netApr: (amountUsd: number) => netAprAt(parts, amountUsd),
  });
}

function deposit(leg: SiteLeg): Build {
  return buildOf('deposit', [lent(leg, 1)], [], [], NO_SWAPS);
}

/** Deposit, borrow against it, swap the loan back into the deposited coin, deposit again, to the limit. */
function loop(collateral: SiteLeg, debt: SiteLeg, position: PositionRisk, book: SwapBook): Build {
  const share = position.marketShare;
  const deposits = 1 / (1 - share);
  const parts = [pledged(collateral, deposits), owed(debt, deposits * share, position)];
  const swaps = swapsOf([debt, collateral, deposits * share]);
  return buildOf('loop', parts, [position], swaps, book);
}

/** Deposit, borrow against it, and lend the loan in another app that pays more for it. */
function relay(collateral: SiteLeg, debt: SiteLeg, position: PositionRisk, second: SiteLeg, book: SwapBook): Build {
  const share = position.marketShare;
  const parts = [pledged(collateral, 1), owed(debt, share, position), lent(second, share)];
  const swaps = swapsOf([debt, second, share]);
  return buildOf('relay', parts, [position], swaps, book);
}

/** A loop through two apps: what is borrowed in the first backs a loan in the second, which returns to the first. */
function crossLoop(
  collateral: SiteLeg,
  debt: SiteLeg,
  position: PositionRisk,
  second: SiteLeg,
  back: SiteLeg,
  backPosition: PositionRisk,
  book: SwapBook,
): Build {
  const share = position.marketShare;
  const backShare = backPosition.marketShare;
  const first = 1 / (1 - share * backShare);
  const parts = [
    pledged(collateral, first),
    owed(debt, first * share, position),
    pledged(second, first * share),
    owed(back, first * share * backShare, backPosition),
  ];
  const swaps = swapsOf([debt, second, first * share], [back, collateral, first * share * backShare]);
  return buildOf('cross-loop', parts, [position, backPosition], swaps, book);
}

/** A swap of one leg's coin into another's, as a multiple of own money. */
interface SwapNeed {
  from: SiteLeg;
  to: SiteLeg;
  multiple: number;
}

/** The swaps among `[from, to, multiple]` that change the coin. */
function swapsOf(...swaps: [SiteLeg, SiteLeg, number][]): SwapNeed[] {
  return swaps.filter(([from, to]) => from.coinType !== to.coinType).map(([from, to, multiple]) => ({ from, to, multiple }));
}

function lowest(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.min(a, b);
}

/** A deposit that is lent out and earns the lending rate. */
function lent(leg: SiteLeg, multiple: number): Part {
  return { side: 'deposit', leg, multiple, lent: true, borrowRoomUsd: 0 };
}

/** A deposit that backs a loan. In some apps it is held apart from lending and earns no interest. */
function pledged(leg: SiteLeg, multiple: number): Part {
  return { side: 'deposit', leg, multiple, lent: leg.collateralEarns, borrowRoomUsd: 0 };
}

function owed(leg: SiteLeg, multiple: number, position: PositionRisk): Part {
  return { side: 'debt', leg, multiple, lent: false, borrowRoomUsd: position.borrowRoomUsd };
}

/**
 * What one pile earns or costs a year, a fraction of it, once the whole strategy's money is in the
 * pools. Multiples are dollars at market value; pools count in the app's dollars.
 */
function partRates(parts: Part[], part: Part, amountUsd: number): Pick<Holding, 'interestApr' | 'rewardApr' | 'tokenApr'> {
  const { leg } = part;
  let supplied = 0;
  let borrowed = 0;
  for (const other of parts) {
    if (other.leg !== leg) continue;
    const appUsd = (other.multiple * amountUsd) / valueOf(leg);
    if (other.side === 'debt') borrowed += appUsd;
    else if (other.lent) supplied += appUsd;
  }
  const at = legRatesAtSize(leg, supplied, borrowed);
  // A staking token grows against its base coin wherever it is held, and a debt in it grows too.
  const tokenApr = leg.tokenApr ?? 0;
  if (part.side === 'debt') return { interestApr: at.borrowApr + tokenApr, rewardApr: at.borrowRewardApr, tokenApr };
  return { interestApr: (part.lent ? at.supplyApr : 0) + tokenApr, rewardApr: part.lent ? at.supplyRewardApr : 0, tokenApr };
}

/** `netApr` of the strategy `parts` make up, summed as `assemble` does. */
function netAprAt(parts: Part[], amountUsd: number): number {
  let interestEarned = 0;
  let interestPaid = 0;
  let rewards = 0;
  for (const part of parts) {
    const { interestApr, rewardApr } = partRates(parts, part, amountUsd);
    if (part.side === 'debt') interestPaid += part.multiple * interestApr;
    else interestEarned += part.multiple * interestApr;
    rewards += part.multiple * rewardApr;
  }
  return interestEarned + rewards - interestPaid;
}

function assemble(
  kind: StrategyKind,
  parts: Part[],
  risks: PositionRisk[],
  needs: SwapNeed[],
  book: SwapBook,
  amountUsd: number,
): Strategy {
  let interestEarned = 0;
  let interestPaid = 0;
  let growthEarned = 0;
  let growthPaid = 0;
  let rewards = 0;
  let leverage = 0;
  let openCost = 0;
  let roomLimitUsd = Infinity;
  const holdings: Holding[] = [];
  for (const part of parts) {
    const { leg, multiple } = part;
    const { interestApr, rewardApr, tokenApr } = partRates(parts, part, amountUsd);
    if (part.side === 'debt') {
      interestPaid += multiple * interestApr;
      growthPaid += multiple * tokenApr;
      openCost += multiple * leg.borrowFee;
      roomLimitUsd = Math.min(roomLimitUsd, (part.borrowRoomUsd * valueOf(leg)) / multiple);
    } else {
      interestEarned += multiple * interestApr;
      growthEarned += multiple * tokenApr;
      leverage += multiple;
      // Collateral held apart counts against its own cap, a lent deposit against the pool's.
      const room = !part.lent && leg.collateralRoomUsd !== undefined ? leg.collateralRoomUsd : leg.depositRoomUsd;
      if (room !== null) roomLimitUsd = Math.min(roomLimitUsd, (room * valueOf(leg)) / multiple);
    }
    rewards += multiple * rewardApr;
    holdings.push({ side: part.side, protocol: leg.protocol, coinType: leg.coinType, symbol: leg.symbol, multiple, interestApr, rewardApr, tokenApr });
  }
  const roomLimit = Number.isFinite(roomLimitUsd) ? roomLimitUsd : null;

  let swapCost = 0;
  let swapLimit = Infinity;
  const swaps = needs.map((need): StrategySwap => {
    const quoted = book(need.from.coinType, need.to.coinType);
    const cost = quoted === undefined ? null : swapCostAt(quoted, need.multiple * amountUsd);
    const limitUsd = quoted === undefined ? null : swapLimitOf(quoted);
    if (cost !== null) swapCost += need.multiple * cost;
    if (limitUsd !== null) swapLimit = Math.min(swapLimit, limitUsd / need.multiple);
    return {
      fromCoinType: need.from.coinType,
      toCoinType: need.to.coinType,
      fromSymbol: need.from.symbol,
      toSymbol: need.to.symbol,
      multiple: need.multiple,
      cost,
      limitUsd,
      routeEnds: quoted !== undefined && quoted.noRouteUsd !== null,
      ...(quoted?.via === undefined ? {} : { via: quoted.via }),
    };
  });
  const swapLimitUsd = Number.isFinite(swapLimit) ? swapLimit : null;
  return {
    id: [kind, ...holdings.map((held) => `${held.protocol}.${held.symbol}`)].join(':'),
    kind,
    protocols: [...new Set(holdings.map((held) => held.protocol))],
    holdings,
    risks,
    netApr: interestEarned + rewards - interestPaid,
    interestEarned,
    rewards,
    interestPaid,
    growthEarned,
    growthPaid,
    leverage,
    openCost: openCost + swapCost,
    borrowFeeCost: openCost,
    swapCost,
    amountUsd,
    maxSizeUsd: lowest(roomLimit, swapLimitUsd),
    costsCounted: false,
    halfSizeApr: null,
    roomLimitUsd: roomLimit,
    swapLimitUsd,
    exit: null,
    swaps,
  };
}
