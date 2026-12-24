import { LISTED_LOOP_USD, type SiteCoin, type SiteRates } from '../backend.ts';

/** Which coins the pages compare, what a coin is called and addressed by, and how much of it a field starts with. */

/**
 * Coins paying something that are offered by at least two apps (the ones worth comparing), and
 * coins that earn by their price (staking tokens, dollar tokens) even where one app takes them:
 * whoever holds SUI or dollars picks between these coins, not only between apps.
 */
export function comparable(all: SiteRates): SiteCoin[] {
  return all.coins.filter(
    (coin) =>
      (coin.offers.length >= 2 || coin.offers.some((offer) => (offer.tokenApr ?? 0) > 0)) &&
      (coin.offers[0]?.totalApr ?? 0) >= 0.0005,
  );
}

/** A coin gets a page of its own (/earn/<slug>) when at least this many apps or markets offer it. */
export const COIN_PAGE_OFFERS = 2;

/** The start of a coin type's address, as twins' slugs and names carry it: "aafb". */
export function addressStart(coinType: string): string {
  return coinType.replace(/^0x0*/, '').slice(0, 4).toLowerCase();
}

function slugBase(symbol: string): string {
  return symbol
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * True when another coin the site lists (a deposit offer's or any app's leg, as loop slugs look)
 * would get the same slug: Suilend's WBTC and wBTC.
 */
function hasTwin(coin: Pick<SiteCoin, 'symbol' | 'coinType'>, rates: Pick<SiteRates, 'coins' | 'legs'>): boolean {
  const base = slugBase(coin.symbol);
  const differs = (other: { symbol: string; coinType: string }) => other.coinType !== coin.coinType && slugBase(other.symbol) === base;
  return rates.coins.some(differs) || rates.legs.some(differs);
}

/**
 * A coin's part of its address and its anchor on /earn: the symbol in lower case ("usdc", "vsui").
 * A coin whose slug another listed coin would share (Suilend's WBTC and wBTC, even where only one
 * of them has deposit offers) gets the first hex digits of its address after it, "wbtc-aafb", as
 * loop slugs do, so the address stays the same whichever of the two is offered.
 */
export function coinSlugOf(coin: Pick<SiteCoin, 'symbol' | 'coinType'>, rates: Pick<SiteRates, 'coins' | 'legs'>): string {
  const base = slugBase(coin.symbol);
  if (!hasTwin(coin, rates) && base !== '') return base;
  return [base || 'coin', addressStart(coin.coinType)].filter(Boolean).join('-');
}

/** The coin's name where a twin needs telling apart: "wBTC (0xaafb…)", as loop titles name it; the symbol otherwise. */
export function coinNameOf(coin: Pick<SiteCoin, 'symbol' | 'coinType'>, rates: Pick<SiteRates, 'coins' | 'legs'>): string {
  return hasTwin(coin, rates) ? `${coin.symbol} (0x${addressStart(coin.coinType)}…)` : coin.symbol;
}

/** The address of a coin's page: "/earn/usdc". */
export function hrefOfCoinPage(slug: string): string {
  return `/earn/${slug}`;
}

/**
 * The address of the page of the coin of `coinType` ("/earn/usdc", "/earn/wbtc-aafb"); null when
 * the coin has no page of its own (fewer than `COIN_PAGE_OFFERS` offers). By type, not symbol: two
 * coins can share a symbol.
 */
export function coinHrefOf(coinType: string, rates: Pick<SiteRates, 'coins' | 'legs'>): string | null {
  const coin = rates.coins.find((candidate) => candidate.coinType === coinType);
  return coin !== undefined && coin.offers.length >= COIN_PAGE_OFFERS ? hrefOfCoinPage(coinSlugOf(coin, rates)) : null;
}

/** The amount field starts at about this many dollars of the loop's first coin: what the loops are listed at. */
export const STARTING_USD = LISTED_LOOP_USD;

/**
 * About $1,000 of a coin (or `usd`), in two significant digits (or `digits`): 1000 USDC, 1600 SUI,
 * 0.01 BTC. Rounded down, so that it fits where `usd` does; a price a hair above a dollar still gives 1000.
 */
export function startingAmount(priceUsd: number, usd: number = STARTING_USD, digits = 2): string {
  if (!(priceUsd > 0)) return String(usd);
  const coins = usd / priceUsd;
  const near = coins * (1 + 10 ** -(digits + 1));
  const step = 10 ** (Math.floor(Math.log10(near)) - digits + 1);
  return String(Number((Math.floor(near / step) * step).toPrecision(digits)));
}
