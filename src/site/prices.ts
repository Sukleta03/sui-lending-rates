import type { TokenRate } from '../model.ts';
import type { SiteLeg } from './types.ts';

/**
 * One price per coin to measure swaps against: the median of what the apps' oracles say, and
 * for a staking token its base coin's price times the exchange rate read from its contract. The
 * apps price staking tokens close to SUI itself, which would make every swap into one look dear.
 */
export function fairPrices(legs: SiteLeg[], tokenRates: TokenRate[]): Map<string, number> {
  const prices = medianByCoin(legs.filter((leg) => leg.priceUsd > 0).map((leg) => [leg.coinType, leg.priceUsd] as const));
  for (const token of tokenRates) {
    const base = prices.get(token.baseCoinType);
    if (base !== undefined && token.rate > 0) prices.set(token.coinType, base * token.rate);
  }
  return prices;
}

/** One price per coin from `[coinType, price]` entries: the median where they differ. */
export function medianByCoin(entries: Iterable<readonly [string, number]>): Map<string, number> {
  const all = new Map<string, number[]>();
  for (const [coinType, price] of entries) all.set(coinType, [...(all.get(coinType) ?? []), price]);
  const prices = new Map<string, number>();
  for (const [coinType, list] of all) {
    const sorted = [...list].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    prices.set(coinType, sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2);
  }
  return prices;
}
