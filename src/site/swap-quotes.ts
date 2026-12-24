import { readFileSync } from 'node:fs';
import { describeError } from '../chain/errors.ts';
import type { TokenRate } from '../model.ts';
import type { ShareWay } from '../swaps/ember.ts';
import { type QuotedCoin, quoteSwap, short, SWAP_MAX_AGE_MS, SWAP_REFRESH_MS, SWAP_SIZES_USD, type SwapQuoter } from '../swaps/quotes.ts';
import { strategiesFor } from './loops.ts';
import { fairPrices } from './prices.ts';
import { swapCostAt, swapLimitOf } from './swap-costs.ts';
import { LISTED_LOOP_USD } from './thresholds.ts';
import type { SiteRates, SiteSwap } from './types.ts';

/**
 * What the swaps the loops need cost: which swaps the site's strategies make and their quotes.
 * Quotes are kept for a while and refreshed in the background of the passes, so the load on the
 * aggregator stays at a few requests a minute whatever the site's traffic.
 */

/** Requests in flight at once. */
const CONCURRENCY = 2;
/** A share's own way that takes less than this, in dollars paid at once, leaves the DEX quote alone. */
const MIN_WAY_USD = 1_000;

/**
 * The swaps the strategies on the site make, from one coin type into another, and the swaps
 * back that closing them makes.
 */
export function swapsNeeded(rates: Pick<SiteRates, 'legs' | 'pairs'>): Array<[string, string]> {
  const found = new Map<string, [string, string]>();
  for (const coinType of new Set(rates.legs.map((leg) => leg.coinType))) {
    for (const strategy of strategiesFor(coinType, rates, 1, { everyPair: true, amountUsd: LISTED_LOOP_USD })) {
      for (const swap of strategy.swaps) {
        found.set(`${swap.fromCoinType}>${swap.toCoinType}`, [swap.fromCoinType, swap.toCoinType]);
        found.set(`${swap.toCoinType}>${swap.fromCoinType}`, [swap.toCoinType, swap.fromCoinType]);
      }
    }
  }
  return [...found.values()];
}

/** Quotes kept between passes, by `from>to`. */
const kept = new Map<string, SiteSwap>();
/** When each swap was last tried, quoted or not: a swap that keeps failing waits its turn too. */
const tried = new Map<string, number>();

/** Forgets every kept quote. For tests. */
export function forgetSwapQuotes(): void {
  kept.clear();
  tried.clear();
}

/**
 * After a start, before anything is quoted: takes the quotes of the rates file at `path`, written by
 * the previous run. They keep their time, so they are refreshed and dropped as if the process had
 * never stopped. Without them the size limits stay too high until every swap is quoted anew.
 */
export function restoreSwapQuotes(path: string, nowMs: number): void {
  if (tried.size > 0) return;
  let swaps: unknown;
  try {
    swaps = (JSON.parse(readFileSync(path, 'utf8')) as Partial<SiteRates> | null)?.swaps;
  } catch {
    return; // No file yet, or not a whole one: everything is quoted anew.
  }
  if (!Array.isArray(swaps)) return;
  for (const written of swaps as SiteSwap[]) {
    // A swap a share's own way replaced is not a DEX quote: the one it carries is taken back, if any.
    const swap: SiteSwap | undefined = written?.via === undefined
      ? written
      : written.dex && { fromCoinType: written.fromCoinType, toCoinType: written.toCoinType, costs: written.dex.costs, noRouteUsd: written.dex.noRouteUsd, quotedAtMs: written.quotedAtMs };
    if (!Array.isArray(swap?.costs) || !(swap.quotedAtMs <= nowMs)) continue;
    const key = `${swap.fromCoinType}>${swap.toCoinType}`;
    kept.set(key, swap);
    tried.set(key, swap.quotedAtMs);
  }
}

/**
 * Quotes of every swap the site's strategies need: kept ones while they are fresh, new ones for
 * the rest. With `maxRefresh` at most that many swaps are quoted, never quoted ones and then the
 * oldest first, so a pass of the collector stays short. A swap that fails to quote keeps its last
 * quotes for a few hours and is reported.
 *
 * A swap into or out of an Ember share with a way of its own in `ways` (`vaultSwap`) is given as that
 * way, over the DEX quote; a leg it needs to or from another coin is quoted like any other swap.
 */
export async function swapQuotes(
  rates: Pick<SiteRates, 'legs' | 'pairs'>,
  decimalsOf: (coinType: string) => number | null,
  tokenRates: TokenRate[],
  quoter: SwapQuoter,
  nowMs: number,
  maxRefresh = Infinity,
  ways: readonly ShareWay[] = [],
): Promise<{ swaps: SiteSwap[]; problems: string[] }> {
  const priceOf = fairPrices(rates.legs, tokenRates);
  const wayOf = new Map(ways.map((way) => [way.shareCoinType, way]));
  const needed = withBridges(swapsNeeded(rates), wayOf);
  const ageOf = ([from, to]: [string, string]) => {
    const last = tried.get(`${from}>${to}`);
    return last === undefined ? Infinity : nowMs - last;
  };
  const stale = needed
    .filter((pair) => ageOf(pair) >= SWAP_REFRESH_MS)
    .sort((a, b) => ageOf(b) - ageOf(a))
    .slice(0, maxRefresh);

  const exact = new Set(tokenRates.map((token) => token.coinType));
  const failed: string[] = [];
  let next = 0;
  const work = async () => {
    while (next < stale.length) {
      const [fromType, toType] = stale[next++]!;
      tried.set(`${fromType}>${toType}`, nowMs);
      const from = coinOf(fromType, priceOf, decimalsOf);
      const to = coinOf(toType, priceOf, decimalsOf);
      if (from === null || to === null) {
        failed.push(`${short(fromType)}>${short(toType)} (no price or decimals)`);
        continue;
      }
      try {
        kept.set(`${fromType}>${toType}`, await quoteSwap(quoter, from, to, nowMs, exact.has(fromType) || exact.has(toType)));
      } catch (error) {
        failed.push(`${short(fromType)}>${short(toType)} (${describeError(error)})`);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, work));

  const swaps: SiteSwap[] = [];
  const fresh = (from: string, to: string) => {
    const swap = kept.get(`${from}>${to}`);
    return swap !== undefined && nowMs - swap.quotedAtMs < SWAP_MAX_AGE_MS ? swap : undefined;
  };
  for (const [from, to] of needed) {
    const swap = vaultSwap(from, to, wayOf, priceOf, fresh, nowMs) ?? fresh(from, to);
    if (swap !== undefined) swaps.push(swap);
  }
  const problems =
    failed.length === 0
      ? []
      : [`swap quotes: ${failed.length} of ${stale.length} swaps not quoted, last quotes kept where fresh: ${failed.slice(0, 3).join('; ')}`];
  return { swaps, problems };
}

/** `needed` with the swaps that carry a share's own way on to or from a coin that is not its deposit coin. */
function withBridges(needed: Array<[string, string]>, ways: Map<string, ShareWay>): Array<[string, string]> {
  const found = new Map(needed.map((pair) => [pair.join('>'), pair]));
  for (const [from, to] of needed) {
    const into = ways.get(to);
    const out = ways.get(from);
    let bridge: [string, string] | null = null;
    if (into !== undefined && out === undefined && into.mintRoom > 0 && from !== into.depositCoinType) bridge = [from, into.depositCoinType];
    if (out !== undefined && into === undefined && out.atomic !== null && to !== out.depositCoinType) bridge = [out.depositCoinType, to];
    if (bridge !== null) found.set(bridge.join('>'), bridge);
  }
  return [...found.values()];
}

/**
 * The swap `from` into `to` by an Ember share's own way, where one of them is such a share: minting
 * it, at no cost up to the vault's room, or selling it to Ember Atomic, in dollars paid at once, at
 * the fee of the step the sale reaches. A coin other than the share's deposit coin goes through the
 * kept DEX quote of that leg, its cost added. `undefined` where the way is closed or takes less than
 * `MIN_WAY_USD` or less than a DEX does, or the leg has no quote: the DEX quote then stands alone.
 */
function vaultSwap(
  from: string,
  to: string,
  ways: Map<string, ShareWay>,
  priceOf: Map<string, number>,
  quoteOf: (from: string, to: string) => SiteSwap | undefined,
  nowMs: number,
): SiteSwap | undefined {
  const into = ways.get(to);
  const out = ways.get(from);
  const way = into ?? out;
  // Share for share is left to the DEX.
  if (way === undefined || (into !== undefined && out !== undefined)) return undefined;
  const price = priceOf.get(way.depositCoinType);
  if (price === undefined) return undefined;

  let limit: number;
  let costAt = (_usd: number) => 0;
  let steps: number[] = [];
  let sale: Pick<SiteSwap, 'paidAtOnce' | 'minUsd' | 'reserveUsd'> = {};
  if (into !== undefined) {
    limit = Math.floor(into.mintRoom * price);
  } else {
    const atomic = way.atomic;
    if (atomic === null) return undefined;
    const paid = atomic.tiers.map((tier) => 1 - atomic.holdback - tier.fee);
    /** The most dollars paid at once at each step's fee. */
    const ends = paid.map((share, i) => Math.floor(Math.min(atomic.tiers[i + 1]?.from ?? atomic.max, atomic.max) * price * share));
    limit = ends[ends.length - 1]!;
    // A sum two steps can pay is taken at the lower one's fee.
    costAt = (usd) => {
      const i = ends.findIndex((end) => usd < end);
      const step = i < 0 ? ends.length - 1 : i;
      return atomic.tiers[step]!.fee / paid[step]!;
    };
    steps = ends.slice(0, -1).flatMap((end) => [end - 1, end + 1]);
    sale = { paidAtOnce: paid[0]!, minUsd: atomic.min * price, reserveUsd: Math.floor(atomic.cash * price) };
  }
  if (!(limit >= MIN_WAY_USD)) return undefined;

  const other = into !== undefined ? from : to;
  const bridge = other === way.depositCoinType ? null : into !== undefined ? quoteOf(from, way.depositCoinType) : quoteOf(way.depositCoinType, to);
  if (bridge === undefined) return undefined;
  const bridgeLimit = bridge === null ? Infinity : (swapLimitOf(bridge) ?? 0);
  const top = Math.min(limit, bridgeLimit);
  if (!(top >= MIN_WAY_USD)) return undefined;

  const sizes = [...new Set([...SWAP_SIZES_USD, ...(bridge?.costs.map(([usd]) => usd) ?? []), ...steps, top])].filter((usd) => usd <= top).sort((a, b) => a - b);
  const dex = quoteOf(from, to);
  // A way all but used up does not hide a DEX that takes more.
  if (dex !== undefined && (swapLimitOf(dex) ?? 0) > top) return undefined;
  return {
    fromCoinType: from,
    toCoinType: to,
    costs: sizes.map((usd) => [usd, costAt(usd) + (bridge === null ? 0 : swapCostAt(bridge, usd)!)]),
    noRouteUsd: limit <= bridgeLimit ? limit + 1 : bridge!.noRouteUsd,
    // The DEX quote's time where there is one: a restart takes it back with it.
    quotedAtMs: dex?.quotedAtMs ?? nowMs,
    via: into !== undefined ? 'mint' : 'atomic',
    ...sale,
    ...(dex === undefined ? {} : { dex: { costs: dex.costs, noRouteUsd: dex.noRouteUsd } }),
  };
}

function coinOf(
  coinType: string,
  priceOf: Map<string, number>,
  decimalsOf: (coinType: string) => number | null,
): QuotedCoin | null {
  const priceUsd = priceOf.get(coinType);
  const decimals = decimalsOf(coinType);
  if (priceUsd === undefined || !(priceUsd > 0) || decimals === null) return null;
  return { coinType, priceUsd, decimals };
}
