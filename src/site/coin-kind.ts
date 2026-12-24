/** What kind of coin a symbol stands for, and the growth of one that earns by its own price. */

import { type Snapshot, USD } from '../model.ts';
import type { SiteCoinKind } from './types.ts';

/** Dollar tokens that pay their yield through a rising price. A new one must be added here by hand. */
const YIELD_DOLLARS = new Set(['USDY', 'RCUSDP', 'SUSDE', 'SSUIUSDE', 'SDEUSD', 'SUSDS', 'SBUCK', 'SUSN']);

/** A plain-words category from the symbol. Loops pair coins of one category, so it must not be wrong for stablecoins. */
export function kindOf(symbol: string): SiteCoinKind {
  const upper = symbol.toUpperCase();
  if (YIELD_DOLLARS.has(upper)) return 'yield-dollar';
  if (upper === 'SUI') return 'sui';
  if (upper.endsWith('SUI') && !upper.includes('USD')) return 'staked-sui';
  if (upper.includes('USD') || upper === 'BUCK') return 'stablecoin';
  if (upper.includes('BTC')) return 'bitcoin';
  if (upper.includes('ETH')) return 'ether';
  return 'token';
}

/**
 * The yearly growth of a staking token, a dollar token that earns by price or a vault's share
 * against its base coin, where it is measured; `undefined` for such a token whose growth is not
 * measured (counting it as 0 would show a share as earning nothing of its own). Other coins grow
 * by nothing of their own.
 */
export function tokenAprOf(snapshot: Snapshot, coinType: string, kind: SiteCoinKind, shares: ReadonlySet<string>): number | undefined {
  const apr = snapshot.tokenRates.find((rate) => rate.coinType === coinType)?.apr;
  if (typeof apr === 'number' && Number.isFinite(apr)) return apr;
  return kind === 'staked-sui' || kind === 'yield-dollar' || shares.has(coinType) ? undefined : 0;
}

/**
 * The kind of each coin: by its symbol, except that a tracked token or a vault's share worth a
 * rising number of dollars or of a stablecoin (USDY; eEARN, an Ember vault's share in USDC) is a
 * dollar that earns by its price, whatever its symbol says. The vaults and the token rates are
 * read apart, so a share stays a dollar when its rate could not be read. `shares`: coins that
 * are a vault's share.
 */
export function coinKinds(
  snapshot: Snapshot,
  symbolOf: (coinType: string) => string,
): { kindOf: (coinType: string) => SiteCoinKind; shares: ReadonlySet<string> } {
  const bases = new Map<string, string>();
  for (const vault of snapshot.vaults ?? []) bases.set(vault.shareCoinType, vault.depositCoinType);
  const shares = new Set(bases.keys());
  for (const token of snapshot.tokenRates) bases.set(token.coinType, token.baseCoinType);
  const dollars = new Set([...bases].filter(([, base]) => base === USD || kindOf(symbolOf(base)) === 'stablecoin').map(([coinType]) => coinType));
  return { kindOf: (coinType) => (dollars.has(coinType) ? 'yield-dollar' : kindOf(symbolOf(coinType))), shares };
}
