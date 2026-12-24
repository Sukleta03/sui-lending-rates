import type { Strategy, StrategyRates, StrategySwap } from './loops.ts';
import { MAX_EXIT_COST, UNQUOTED_SWAP_COST } from './thresholds.ts';
import type { SiteSwap } from './types.ts';

/**
 * What the swaps of a strategy cost, read off the quotes in the rates file. It runs in the
 * browser, like the loop arithmetic (`loops.ts`).
 */

/** The cost of closing a strategy: its swaps made back. */
export interface CloseCost {
  /** As a fraction of own money. 0 when it makes no swap; `null` when a swap back has no quote. */
  cost: number | null;
  /** True when a swap back is larger than any route found for it, or the sales to Ember Atomic are together more than its reserve pays. */
  overLimit: boolean;
}

/** How much own money can leave a strategy again, and what stops more. */
export interface ExitLimit {
  /** Own money in dollars. */
  usd: number;
  /**
   * 'route': a swap back finds no route above it. 'unpriced': a swap back is larger than any size
   * quoted. 'cost': the swaps back cost `MAX_EXIT_COST` of own money more than for a small position.
   */
  reason: 'route' | 'unpriced' | 'cost';
  /** The swap back that sets it; `null` for 'cost', which all of them make up. */
  swap: { fromSymbol: string; toSymbol: string; limitUsd: number; via?: SiteSwap['via'] } | null;
}

/** Quotes of swaps, looked up by the coins swapped. */
export type SwapBook = (fromCoinType: string, toCoinType: string) => SiteSwap | undefined;

export const NO_SWAPS: SwapBook = () => undefined;

/**
 * Quotes by the coins swapped. A coin with no route in any quoted swap, into it or out of it,
 * while a coin it was quoted against has a route elsewhere (PPLUS, which no DEX trades, against
 * USDC), has none from an unquoted one either: the aggregator would go through the coins that
 * were quoted. Its unquoted swaps count as no route; without this they would pass as unquoted, at
 * a typical cost and with no limit. A coin quoted only against such a coin is not judged by it.
 */
export function swapBookOf(rates: StrategyRates): SwapBook {
  if (rates.swaps === undefined) return NO_SWAPS;
  let book = books.get(rates.swaps);
  if (book === undefined) books.set(rates.swaps, (book = bookOf(rates.swaps)));
  return book;
}

/** The book of each list of quotes: a list is read once, however many loops ask. */
const books = new WeakMap<SiteSwap[], SwapBook>();

function bookOf(swaps: SiteSwap[]): SwapBook {
  const byPair = new Map(swaps.map((swap) => [`${swap.fromCoinType}>${swap.toCoinType}`, swap]));
  // An Ember share's own way in or out is no route for its other swaps.
  const onDex = (swap: SiteSwap) => (swap.via === undefined ? swap.costs : (swap.dex?.costs ?? [])).length > 0;
  const routed = new Set(swaps.filter(onDex).flatMap((swap) => [swap.fromCoinType, swap.toCoinType]));
  const unroutable = new Set<string>();
  for (const swap of swaps) {
    // Not asked of a DEX yet: that says nothing of a route.
    if (swap.via !== undefined && swap.dex === undefined) continue;
    if (!routed.has(swap.fromCoinType) && routed.has(swap.toCoinType)) unroutable.add(swap.fromCoinType);
    if (!routed.has(swap.toCoinType) && routed.has(swap.fromCoinType)) unroutable.add(swap.toCoinType);
  }
  return (fromCoinType, toCoinType) =>
    byPair.get(`${fromCoinType}>${toCoinType}`) ??
    (unroutable.has(fromCoinType) || unroutable.has(toCoinType)
      ? { fromCoinType, toCoinType, costs: [], noRouteUsd: 0, quotedAtMs: 0 }
      : undefined);
}

/**
 * Cost of a swap of `usd` dollars, as a fraction of them: read off the quoted sizes, straight
 * between two sizes on a log scale of dollars. Below the smallest size it costs what that size
 * costs; above the largest that found a route, what the largest costs. `null`: no size quoted.
 */
export function swapCostAt(swap: SiteSwap, usd: number): number | null {
  const costs = swap.costs;
  const first = costs[0];
  if (first === undefined) return null;
  if (usd <= first[0]) return first[1];
  for (let i = 1; i < costs.length; i++) {
    const [leftUsd, leftCost] = costs[i - 1]!;
    const [rightUsd, rightCost] = costs[i]!;
    if (usd <= rightUsd) {
      const at = Math.log(usd / leftUsd) / Math.log(rightUsd / leftUsd);
      return leftCost + at * (rightCost - leftCost);
    }
  }
  return costs[costs.length - 1]![1];
}

/**
 * One-time cost of closing a strategy: its swaps made back, at the strategy's amount, and whether
 * one of them is larger than any route found back. With `dexOnly`, an Ember share is sold on a DEX
 * rather than to Ember Atomic; one no DEX was asked for has no quote then.
 */
export function closeSwapCostOf(strategy: Strategy, rates: StrategyRates, dexOnly = false): CloseCost {
  const book = swapBookOf(rates);
  let total: number | null = 0;
  const reserve = dexOnly ? null : sharedReserveOf(strategy.swaps, book);
  let overLimit = reserve !== null && strategy.amountUsd > reserve.usd;
  for (const swap of strategy.swaps) {
    const quote = book(swap.toCoinType, swap.fromCoinType);
    const back = dexOnly && quote?.via !== undefined ? quote.dex && { ...quote, ...quote.dex } : quote;
    const usd = swap.multiple * strategy.amountUsd;
    const limit = back === undefined ? null : swapLimitOf(back);
    if (limit !== null && (usd > limit || limit === 0)) overLimit = true;
    const cost = back === undefined ? null : swapCostAt(back, usd);
    total = cost === null || total === null ? null : total + swap.multiple * cost;
  }
  return { cost: total, overLimit };
}

/**
 * The most own money with which every sale to Ember Atomic a strategy closes by still goes through:
 * all of them are paid out of one reserve, and the sales of one share are together one sale to the
 * limits of that share. `null` with fewer than two such sales (one alone is held by its own quotes).
 */
function sharedReserveOf(swaps: StrategySwap[], book: SwapBook): ExitLimit | null {
  const sales = swaps.flatMap((swap) => {
    const quote = book(swap.toCoinType, swap.fromCoinType);
    return quote?.via === 'atomic' && quote.reserveUsd !== undefined && swap.multiple > 0 ? [{ swap, quote, reserveUsd: quote.reserveUsd }] : [];
  });
  if (sales.length < 2) return null;
  const limitOf = (together: typeof sales, limitUsd: number): ExitLimit => ({
    usd: limitUsd / together.reduce((sum, { swap }) => sum + swap.multiple, 0),
    reason: 'route',
    swap: { fromSymbol: [...new Set(together.map(({ swap }) => swap.toSymbol))].join(' and '), toSymbol: together[0]!.swap.fromSymbol, limitUsd, via: 'atomic' },
  });
  const limits = [limitOf(sales, Math.min(...sales.map((sale) => sale.reserveUsd)))];
  for (const share of new Set(sales.map(({ swap }) => swap.toCoinType))) {
    const ofShare = sales.filter(({ swap }) => swap.toCoinType === share);
    const own = Math.min(...ofShare.map(({ quote }) => swapLimitOf(quote) ?? Infinity));
    if (ofShare.length > 1 && Number.isFinite(own)) limits.push(limitOf(ofShare, own));
  }
  return limits.reduce((least, limit) => (limit.usd < least.usd ? limit : least));
}

/**
 * What opening and closing a strategy's swaps costs with `usd` dollars of own money, as a fraction of
 * it; a swap without a quote is counted at `UNQUOTED_SWAP_COST`.
 */
export function roundTripCost(swaps: StrategySwap[], book: SwapBook, usd: number): number {
  const costOf = (from: string, to: string, swapped: number) => {
    const quote = book(from, to);
    return (quote === undefined ? null : swapCostAt(quote, swapped)) ?? UNQUOTED_SWAP_COST;
  };
  return swaps.reduce((sum, { fromCoinType, toCoinType, multiple }) => sum + multiple * (costOf(fromCoinType, toCoinType, multiple * usd) + costOf(toCoinType, fromCoinType, multiple * usd)), 0);
}

/**
 * The most own money a strategy that makes `swaps` can be closed with, its swaps made back in one go
 * each: the smallest size at which one finds no route (or is larger than any size quoted), at which
 * the sales to Ember Atomic are together more than it takes (`sharedReserveOf`), or at which together
 * they cost `MAX_EXIT_COST` of own money more than for a small position. That is
 * measured from the small position's cost: a coin that is dear to sell at any size (eEARN on a DEX)
 * is no matter of size. `null`: no swap back is quoted, or there is none.
 */
export function exitLimitOf(swaps: StrategySwap[], book: SwapBook): ExitLimit | null {
  const backs = swaps.flatMap((swap) => {
    const quote = book(swap.toCoinType, swap.fromCoinType);
    return quote === undefined || !(swap.multiple > 0) ? [] : [{ swap, quote }];
  });
  let limit = sharedReserveOf(swaps, book);
  for (const { swap, quote } of backs) {
    const limitUsd = swapLimitOf(quote);
    if (limitUsd === null || (limit !== null && limitUsd / swap.multiple >= limit.usd)) continue;
    limit = {
      usd: limitUsd / swap.multiple,
      reason: quote.noRouteUsd === null ? 'unpriced' : 'route',
      swap: { fromSymbol: swap.toSymbol, toSymbol: swap.fromSymbol, limitUsd, ...(quote.via === undefined ? {} : { via: quote.via }) },
    };
  }
  if (limit === null) return null;
  const costAt = (usd: number) => backs.reduce((sum, { swap, quote }) => sum + swap.multiple * (swapCostAt(quote, swap.multiple * usd) ?? 0), 0);
  const most = costAt(0) + MAX_EXIT_COST;
  // Between two quoted sizes the cost runs straight on a log scale of dollars (`swapCostAt`).
  const sizes = backs.flatMap(({ swap, quote }) => quote.costs.map(([usd]) => usd / swap.multiple)).sort((a, b) => a - b);
  let below = sizes[0] ?? 0;
  for (const size of sizes) {
    const cost = costAt(size);
    if (cost > most) {
      const before = costAt(below);
      const usd = below * (size / below) ** ((most - before) / (cost - before));
      return usd < limit.usd ? { usd, reason: 'cost', swap: null } : limit;
    }
    below = size;
  }
  return limit;
}

/**
 * Most dollars a swap is known to go through for: the largest size that found a route below the
 * first that found none, or the largest size quoted when every one found a route (beyond it
 * nothing is known). 0: none did. `null`: nothing was quoted.
 */
export function swapLimitOf(swap: SiteSwap): number | null {
  const below = swap.noRouteUsd === null ? swap.costs : swap.costs.filter(([usd]) => usd < swap.noRouteUsd!);
  if (below.length === 0) return swap.noRouteUsd === null ? null : 0;
  return below[below.length - 1]![0];
}
