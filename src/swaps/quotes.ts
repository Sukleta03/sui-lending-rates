import { describeError } from '../chain/errors.ts';
import type { SiteSwap } from '../site/types.ts';

/**
 * Quotes from the public Cetus aggregator. A swap is quoted at a few sizes and compared with the
 * coins' oracle prices, so the cost of any amount can be read off those sizes. Which swaps the
 * site needs is worked out in `site/swap-quotes.ts`.
 */

const CETUS_ROUTER_URL = 'https://api-sui.cetus.zone/router_v3/find_routes';
/** The aggregator refuses requests from clients older than this SDK version. */
const CETUS_SDK_VERSION = 1010408;
/** Sizes each swap is quoted at, in dollars: close enough to find where a route runs out. */
export const SWAP_SIZES_USD = [1_000, 3_000, 10_000, 30_000, 100_000, 300_000, 1_000_000, 3_000_000, 10_000_000];
/**
 * A quote that loses more than this against oracle prices counts as no route: nobody opens a loop
 * through it, and the aggregator itself refuses most such amounts.
 */
const MAX_SWAP_COST = 0.03;
/** A swap's quotes are refreshed after this long. */
export const SWAP_REFRESH_MS = 15 * 60_000;
/** Quotes older than this are dropped rather than shown. */
export const SWAP_MAX_AGE_MS = 6 * 60 * 60_000;

/** Raw amount out for a raw amount in, or `null` when no route takes that amount. */
export interface SwapQuoter {
  quote(fromCoinType: string, toCoinType: string, amountIn: bigint): Promise<bigint | null>;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export class CetusQuoter implements SwapQuoter {
  readonly #url: string;
  readonly #fetch: Fetch;

  constructor(url: string = CETUS_ROUTER_URL, fetchImpl: Fetch = fetch) {
    this.#url = url;
    this.#fetch = fetchImpl;
  }

  async quote(fromCoinType: string, toCoinType: string, amountIn: bigint): Promise<bigint | null> {
    const query = new URLSearchParams({
      from: fromCoinType,
      target: toCoinType,
      amount: amountIn.toString(),
      by_amount_in: 'true',
      v: String(CETUS_SDK_VERSION),
    });
    const response = await this.#fetch(`${this.#url}?${query}`, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`cetus quote: HTTP ${response.status}`);
    const body = (await response.json()) as { code?: number; msg?: string; data?: { amount_out?: number | string } };
    if (body.code === 200 && body.data?.amount_out !== undefined) return BigInt(body.data.amount_out);
    // 5000: no route, or every route moves the price too far for this amount; 5010: not enough liquidity.
    if (body.code === 5000 || body.code === 5010) return null;
    throw new Error(`cetus quote: code ${body.code} ${body.msg ?? ''}`.trim());
  }
}

/** Extra quotes between the last size with a route and the first without, to place the limit closer. */
const LIMIT_STEPS = 2;

export type QuotedCoin = { coinType: string; priceUsd: number; decimals: number };

/** What swapping `usd` dollars of `from` into `to` loses against oracle prices; `null`: no route. */
async function rawCostAt(quoter: SwapQuoter, from: QuotedCoin, to: QuotedCoin, usd: number): Promise<number | null> {
  const amountIn = BigInt(Math.round((usd / from.priceUsd) * 10 ** from.decimals));
  if (amountIn <= 0n) return 0;
  const amountOut = await quoter.quote(from.coinType, to.coinType, amountIn);
  if (amountOut === null) return null;
  const inUsd = (Number(amountIn) / 10 ** from.decimals) * from.priceUsd;
  return 1 - ((Number(amountOut) / 10 ** to.decimals) * to.priceUsd) / inUsd;
}

/**
 * Cost of one swap at each size. Sizes stop at the first that finds no route: a larger one would
 * not find one either. The limit is then narrowed by quoting halfway (on a log scale) between the
 * last size with a route and the first without.
 *
 * The oracle prices of two coins can sit a little apart from where the market trades them, which
 * makes one direction look cheaper than free and the other dearer by as much. Unless `exact`, the
 * smallest size is also quoted the other way, at the same moment, and that gap is taken out: it is
 * the part of the two quotes that does not cancel going there and back, so each direction keeps
 * half of the round trip's cost. `exact`: a staking token priced by its contract's exchange rate,
 * at which staking really is free and only the way back costs. The no-route cut applies to the
 * cost after the gap is out; a cost below 0 counts as 0.
 */
export async function quoteSwap(quoter: SwapQuoter, from: QuotedCoin, to: QuotedCoin, nowMs: number, exact = false): Promise<SiteSwap> {
  const smallest = SWAP_SIZES_USD[0]!;
  let first: number | null | undefined;
  let skew = 1;
  if (!exact) {
    first = await rawCostAt(quoter, from, to, smallest);
    const back = first === null ? null : await rawCostAt(quoter, to, from, smallest);
    if (first !== null && back !== null) skew = Math.sqrt((1 - first) / (1 - back));
  }
  /** Cost of swapping `usd` dollars, `null` when no route takes it at a bearable cost. */
  const costAt = async (usd: number): Promise<number | null> => {
    const raw = usd === smallest && first !== undefined ? first : await rawCostAt(quoter, from, to, usd);
    if (raw === null) return null;
    const cost = Math.max(0, 1 - (1 - raw) / skew);
    return cost > MAX_SWAP_COST ? null : cost;
  };

  const costs: [number, number][] = [];
  let noRouteUsd: number | null = null;
  for (const usd of SWAP_SIZES_USD) {
    const cost = await costAt(usd);
    if (cost === null) {
      noRouteUsd = usd;
      break;
    }
    costs.push([usd, cost]);
  }
  for (let step = 0; step < LIMIT_STEPS && noRouteUsd !== null && costs.length > 0; step++) {
    const lastUsd = costs[costs.length - 1]![0];
    const middle = Math.round(Math.sqrt(lastUsd * noRouteUsd) / 100) * 100;
    if (middle <= lastUsd || middle >= noRouteUsd) break;
    const cost = await costAt(middle);
    if (cost === null) noRouteUsd = middle;
    else costs.push([middle, cost]);
  }
  return { fromCoinType: from.coinType, toCoinType: to.coinType, costs, noRouteUsd, quotedAtMs: nowMs };
}

/** Prices read from quotes, by coin type, with when they were got and last tried; no price is `null`. */
const quoted = new Map<string, { priceUsd: number | null; pricedAtMs: number; triedAtMs: number }>();

/** Forgets every price read from quotes. For tests. */
export function forgetQuotedPrices(): void {
  quoted.clear();
}

/**
 * Dollar prices of coins no app's oracle prices (a vault's deposit coin), from swapping $1,000 of
 * `reference`, a coin with a trusted price, into each and the coins got back at the same moment:
 * the middle of the buying and the selling price. Kept for `SWAP_REFRESH_MS`; a coin with no
 * route has no price (its vaults stay off the site, as without an oracle price); a failed quote is
 * reported.
 */
export async function quotedPrices(
  quoter: SwapQuoter,
  coins: Array<{ coinType: string; decimals: number }>,
  reference: QuotedCoin,
  nowMs: number,
): Promise<{ prices: Map<string, number>; problems: string[] }> {
  const problems: string[] = [];
  for (const coin of coins) {
    const last = quoted.get(coin.coinType);
    if (last !== undefined && nowMs - last.triedAtMs < SWAP_REFRESH_MS) continue;
    let priceUsd: number | null = null;
    try {
      const paidUsd = SWAP_SIZES_USD[0]!;
      const paid = BigInt(Math.round((paidUsd / reference.priceUsd) * 10 ** reference.decimals));
      const got = await quoter.quote(reference.coinType, coin.coinType, paid);
      const back = got === null || got <= 0n ? null : await quoter.quote(coin.coinType, reference.coinType, got);
      if (got !== null && back !== null && back > 0n) {
        const coinsGot = Number(got) / 10 ** coin.decimals;
        const backUsd = (Number(back) / 10 ** reference.decimals) * reference.priceUsd;
        priceUsd = Math.sqrt((paidUsd / coinsGot) * (backUsd / coinsGot));
      }
    } catch (error) {
      problems.push(`price of ${short(coin.coinType)}: ${describeError(error)}`);
    }
    // A failed try keeps the last price while it is fresh enough to show, and waits its turn like
    // a good one: the time of the try is kept apart from the time of the price.
    const keep = priceUsd === null && last !== undefined && last.priceUsd !== null && nowMs - last.pricedAtMs < SWAP_MAX_AGE_MS;
    quoted.set(coin.coinType, keep ? { ...last, triedAtMs: nowMs } : { priceUsd, pricedAtMs: nowMs, triedAtMs: nowMs });
  }
  const prices = new Map<string, number>();
  for (const coin of coins) {
    const price = quoted.get(coin.coinType)?.priceUsd;
    if (price !== null && price !== undefined && Number.isFinite(price) && price > 0) prices.set(coin.coinType, price);
  }
  return { prices, problems };
}

/** A coin type's last segment, to name it in a problem line. */
export function short(coinType: string): string {
  return coinType.split('::').pop() ?? coinType;
}
