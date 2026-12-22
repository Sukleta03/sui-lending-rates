import type { ReserveSnapshot, Snapshot } from '../model.ts';
import { PROTOCOLS } from '../protocols/index.ts';
import type { SiteMarket, SiteProtocol } from './types.ts';

/**
 * Where the site shows a reserve: under its app for the app's main market, and as an app of its
 * own for a side market, so loops stay inside one market: `navi-prime-<n>` for a NAVI Prime
 * isolated market, `<app>-<market>` for another app's (`suilend-ember`, `current-market01`).
 * `null` for a NAVI market that is neither main nor Prime.
 */
export function siteProtocolOf(reserve: Pick<ReserveSnapshot, 'protocol' | 'marketLabel'>): SiteProtocol | null {
  if (reserve.marketLabel === PROTOCOLS[reserve.protocol].mainMarket) return reserve.protocol;
  if (reserve.protocol === 'navi') {
    const prime = /^PRIME_(\d+)$/.exec(reserve.marketLabel);
    return prime === null ? null : `navi-prime-${Number(prime[1])}`;
  }
  const words = marketWords(reserve.marketLabel);
  return words.length === 0 ? null : `${reserve.protocol}-${words.join('-').toLowerCase()}`;
}

/**
 * A side market's name in words, from the tail of its type: `EmberMarket` and `EMBER_MARKET` are
 * "Ember", `MatrixGoldMarket` "Matrix Gold". Words that only say it is a market are dropped, unless
 * nothing but a number would be left (`Market01` stays).
 */
function marketWords(label: string): string[] {
  const words = label
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== '')
    .map((word) => (word === word.toUpperCase() ? word.charAt(0) + word.slice(1).toLowerCase() : word));
  const named = words.filter((word) => !/^(market|pool|lending)$/i.test(word));
  return named.some((word) => /[A-Za-z]/.test(word)) ? named : words.length === 0 ? [] : [words.join('')];
}

/** Side markets whose app calls them otherwise than their type does, by the site's id. */
const APP_NAMES: Readonly<Record<string, string>> = {
  'current-market01': 'sUSN',
  // By its address in the app (`&market=rwa`): it takes several coins as collateral.
  'navi-prime-2': 'RWA',
};

/** Whether the site's app is one of NAVI Prime's isolated markets. */
export function isNaviPrime(protocol: SiteProtocol): boolean {
  return protocol.startsWith('navi-prime-');
}

/** Collateral coins named in an isolated market's name, the largest first; more are counted. */
const NAMED_COLLATERAL = 2;

/** A coin is said to back a market when it is at least this part of the market's collateral. */
const BACKING_SHARE = 0.05;

/** The coins a market lends against and nobody borrows, with a trusted price, the largest first. */
function pureCollateral(reserves: Snapshot['reserves'], marketId: string): ReserveSnapshot[] {
  return reserves
    .filter((reserve) => reserve.marketId === marketId && reserve.openLtv > 0 && reserve.borrowed === 0 && reserve.priceTrusted)
    .sort((a, b) => b.supplied * b.priceUsd - a.supplied * a.priceUsd);
}

/**
 * The coins that back a market's loans, the largest first: every coin it lends against, by itself or
 * in a pair mode (Current takes sUSN and eEARN only so), but those of under `BACKING_SHARE`. Only
 * names are given, so a price that is not trusted serves to order them.
 */
function backingOf({ reserves, pairModes = [] }: Pick<Snapshot, 'reserves' | 'pairModes'>, marketId: string, symbolOf: (coinType: string) => string): string[] {
  const inPairs = new Set(pairModes.filter((mode) => mode.marketId === marketId && mode.active && mode.openLtv > 0).map((mode) => mode.collateralCoinType));
  const usdOf = (reserve: ReserveSnapshot) => reserve.supplied * reserve.priceUsd;
  const taken = reserves.filter((reserve) => reserve.marketId === marketId && (reserve.openLtv > 0 || inPairs.has(reserve.coinType)) && usdOf(reserve) > 0);
  const total = taken.reduce((sum, reserve) => sum + usdOf(reserve), 0);
  return taken
    .filter((reserve) => usdOf(reserve) >= total * BACKING_SHARE)
    .sort((a, b) => usdOf(b) - usdOf(a))
    .map((reserve) => symbolOf(reserve.coinType));
}

/**
 * What the site calls a NAVI Prime market. On chain it has only a number; NAVI's app names an
 * isolated market by its pair, collateral first: the one lending USDC against WBTC is
 * "NAVI · WBTC/USDC" (`name`), and "WBTC/USDC" in a vault's name (`short`). One of several
 * collaterals or loans has no such pair and is named by its collateral, the largest first:
 * "NAVI · Isolated NS / HAEDAL +2"; or as the app calls it (`APP_NAMES`).
 */
export function primeNames(
  reserves: Snapshot['reserves'],
  marketId: string,
  symbolOf: (coinType: string) => string,
  protocol: SiteProtocol,
): { name: string; short: string } {
  const collateral = pureCollateral(reserves, marketId).map((reserve) => symbolOf(reserve.coinType));
  const lent = reserves.filter((reserve) => reserve.marketId === marketId && reserve.borrowed > 0).map((reserve) => symbolOf(reserve.coinType));
  const more = collateral.length > NAMED_COLLATERAL ? ` +${collateral.length - NAMED_COLLATERAL}` : '';
  const named = collateral.slice(0, NAMED_COLLATERAL).join(' / ') + more;
  const short = APP_NAMES[protocol] ?? (collateral.length === 1 && lent.length === 1 ? `${collateral[0]}/${lent[0]}` : `Isolated ${named || 'market'}`);
  return { name: `NAVI · ${short}`, short };
}

/**
 * The side markets the site lists as apps of their own, each named by its app and the market: a
 * NAVI Prime market by its pair (`primeNames`), another app's by its type ("Suilend · Ember")
 * or as its app calls it (`APP_NAMES`), with the coins that back its loans.
 */
export function sideMarkets(
  snapshot: Snapshot,
  siteProtocolOfMarket: ReadonlyMap<string, SiteProtocol>,
  symbolOf: (coinType: string) => string,
): Record<string, SiteMarket> {
  const markets: Record<string, SiteMarket> = {};
  for (const [marketId, protocol] of siteProtocolOfMarket) {
    const market = snapshot.reserves.find((reserve) => reserve.marketId === marketId);
    if (market === undefined || protocol === market.protocol) continue;
    const app = market.protocol.charAt(0).toUpperCase() + market.protocol.slice(1);
    const name = isNaviPrime(protocol)
      ? primeNames(snapshot.reserves, marketId, symbolOf, protocol).name
      : `${app} · ${APP_NAMES[protocol] ?? marketWords(market.marketLabel).join(' ')}`;
    markets[protocol] = { name, app: market.protocol, backing: backingOf(snapshot, marketId, symbolOf) };
  }
  return markets;
}
