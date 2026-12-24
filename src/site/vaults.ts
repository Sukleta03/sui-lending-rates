import { coinTypeTail } from '../chain/coin-type.ts';
import type { Snapshot, VaultSnapshot } from '../model.ts';
import { NAVI_STORAGE_ID } from '../protocols/navi/constants.ts';
import { NAVI_PRIME_PLACE } from '../tokens/navi-vault.ts';
import { managedVaults } from './managed.ts';
import { isNaviPrime, primeNames, siteProtocolOf } from './markets.ts';
import { medianByCoin } from './prices.ts';
import { MIN_LISTED_SHARE, MIN_SUPPLIED_USD } from './thresholds.ts';
import type { SiteVault } from './types.ts';

/**
 * The vaults the site shows: those holding at least as much as a listed lending pool, at a price
 * the apps' oracles agree on or, for a coin no oracle prices, one of `quotedPrices` (a swap
 * quote), the largest first. The yield is the share's measured growth; of Current's managed vaults,
 * the interest it pays.
 */
export function toSiteVaults(snapshot: Snapshot, quotedPrices: ReadonlyMap<string, number> = new Map()): SiteVault[] {
  const priceOf = trustedPrices(snapshot);
  for (const [coinType, price] of quotedPrices) if (!priceOf.has(coinType)) priceOf.set(coinType, price);
  const symbolOf = (coinType: string) => snapshot.coins[coinType]?.symbol ?? coinTypeTail(coinType);
  const places = naviPlaces(snapshot, symbolOf);
  const naviNames = naviVaultNames(snapshot.vaults ?? [], places, symbolOf);
  const cashOf = naviCash(snapshot);
  const shown: SiteVault[] = [];
  for (const vault of snapshot.vaults ?? []) {
    const priceUsd = priceOf.get(vault.depositCoinType);
    if (priceUsd === undefined) continue;
    const assetsUsd = vault.assets * priceUsd;
    if (!(assetsUsd >= MIN_SUPPLIED_USD)) continue;
    const yearly = snapshot.tokenRates.find((token) => token.coinType === vault.shareCoinType);
    shown.push({
      provider: vault.provider,
      id: vault.vaultId,
      name: naviNames.get(vault.vaultId) ?? vault.name,
      coinType: vault.depositCoinType,
      symbol: symbolOf(vault.depositCoinType),
      apr: yearly?.apr ?? null,
      aprFromMs: yearly?.aprFromMs ?? null,
      aprToMs: yearly?.aprToMs ?? null,
      priceUsd,
      assetsUsd: Math.round(assetsUsd),
      roomUsd: vault.depositRoom === null ? null : Math.round(vault.depositRoom * priceUsd),
      paused: vault.paused,
      priceUpdatedAtMs: vault.priceUpdatedAtMs,
      queue: vault.queue === null ? null : { requests: vault.queue.requests, usd: vault.queue.coins === null ? null : Math.round(vault.queue.coins * priceUsd) },
      performanceFee: vault.performanceFee,
      exit: vault.exit === undefined ? null : { freeUsd: Math.round((vault.exit.freeCoins + freeFromMarket(vault, cashOf)) * priceUsd), fee: vault.exit.fee },
      availableUsd: availableUsd(vault, cashOf, priceUsd),
      allocations:
        vault.allocations === null || vault.assets <= 0
          ? null
          : siteAllocations(vault, places).filter((allocation) => allocation.share >= MIN_LISTED_SHARE || allocation.target > 0),
    });
  }
  shown.push(...managedVaults(snapshot, priceOf, symbolOf).filter((vault) => vault.assetsUsd >= MIN_SUPPLIED_USD));
  return shown.sort((a, b) => b.assetsUsd - a.assetsUsd);
}

/** Coins of one kind a NAVI market has not lent out, by the vaults' name of the market; `undefined` for one not read. */
type CashOf = (place: string, coinType: string) => number | undefined;

function naviCash(snapshot: Snapshot): CashOf {
  const cash = new Map<string, number>();
  for (const reserve of snapshot.reserves) {
    if (reserve.protocol !== 'navi') continue;
    const place = reserve.marketId === NAVI_STORAGE_ID ? 'navi' : `${NAVI_PRIME_PLACE}${reserve.marketId}`;
    cash.set(`${place}|${reserve.coinType}`, reserve.available);
  }
  return (place, coinType) => cash.get(`${place}|${coinType}`);
}

/** What the vault's fee-free market can pay out now, in coins. */
function freeFromMarket(vault: VaultSnapshot, cashOf: CashOf): number {
  const market = vault.exit?.freeMarket;
  return market === undefined ? 0 : Math.min(market.coins, cashOf(market.app, vault.depositCoinType) ?? market.coins);
}

/** Dollars that can leave a NAVI vault now; `null` for other vaults, or when a market it uses was not read. */
function availableUsd(vault: VaultSnapshot, cashOf: CashOf, priceUsd: number): number | null {
  if (vault.provider !== 'navi' || vault.allocations === null) return null;
  let coins = 0;
  for (const place of vault.allocations) {
    const cash = place.app === 'idle' || place.coins === 0 ? Infinity : cashOf(place.app, vault.depositCoinType);
    if (cash === undefined) return null;
    coins += Math.min(place.coins, cash);
  }
  return Math.round(coins * priceUsd);
}

/** What the site calls a NAVI Prime market a vault lends to: its site id and name. */
interface Place {
  app: string;
  /** "NAVI · eEARN/USDC", as the site names the market. */
  name: string;
  /** "eEARN/USDC", in a vault's name. */
  short: string;
}

/** Each NAVI Prime market by storage id, named as the site names it (`primeNames`). */
function naviPlaces(snapshot: Snapshot, symbolOf: (coinType: string) => string): Map<string, Place> {
  const places = new Map<string, Place>();
  for (const reserve of snapshot.reserves) {
    if (reserve.protocol !== 'navi' || places.has(reserve.marketId)) continue;
    const app = siteProtocolOf(reserve);
    if (app === null || !isNaviPrime(app)) continue;
    places.set(reserve.marketId, { app, ...primeNames(snapshot.reserves, reserve.marketId, symbolOf, app) });
  }
  return places;
}

/**
 * A vault's places as the site shows them: a NAVI Prime market by its site id and name, one the
 * site does not know as `navi-prime`; places that end up the same are added together.
 */
function siteAllocations(vault: VaultSnapshot, places: ReadonlyMap<string, Place>): NonNullable<SiteVault['allocations']> {
  const merged = new Map<string, { app: string; share: number; target: number; name?: string }>();
  for (const allocation of vault.allocations ?? []) {
    const storage = allocation.app.startsWith(NAVI_PRIME_PLACE) ? allocation.app.slice(NAVI_PRIME_PLACE.length) : null;
    const place = storage === null ? undefined : places.get(storage);
    const app = storage === null ? allocation.app : (place?.app ?? 'navi-prime');
    const entry = merged.get(app) ?? { app, share: 0, target: 0, ...(place === undefined ? {} : { name: place.name }) };
    entry.share += allocation.coins / vault.assets;
    entry.target += allocation.target;
    merged.set(app, entry);
  }
  return [...merged.values()].sort((a, b) => b.share - a.share);
}

/** What NAVI's app calls its vaults, by id: they have no name on chain. */
const NAVI_APP_NAMES: Readonly<Record<string, string>> = {
  '0x54359eb5d0e4364bd26989899fdb472f5594d1885e1f0d816ef4a066cab2ae4c': 'NAVI USDC High Yield',
  '0x908c978d1a007aec4bcdc8233a0273de27ab059b9e6611bdad083457abb7f062': 'NAVI USDC Prime',
  '0x864527a8ed2435aed828b46c6d9d0244506b418761cca25b7dd47a83c7797a29': 'NAVI SUI High Yield',
};

/**
 * NAVI vaults have no name on chain: one the app does not name (`NAVI_APP_NAMES`) is named by its
 * coin and where its money is, the market holding the most first ("NAVI USDC vault · eEARN/USDC").
 * Vaults of one coin that would share a name get their next market added, then the end of their id.
 */
function naviVaultNames(vaults: VaultSnapshot[], places: ReadonlyMap<string, Place>, symbolOf: (coinType: string) => string): Map<string, string> {
  const naviVaults = vaults.filter((vault) => vault.provider === 'navi' && NAVI_APP_NAMES[vault.vaultId] === undefined);
  const placesOf = new Map(
    naviVaults.map((vault) => [
      vault.vaultId,
      [...(vault.allocations ?? [])]
        .filter((allocation) => allocation.app !== 'idle' && allocation.coins > 0)
        .sort((a, b) => b.coins - a.coins)
        .map((allocation) =>
          allocation.app === 'navi' ? 'Main market' : (places.get(allocation.app.slice(NAVI_PRIME_PLACE.length))?.short ?? 'Isolated market'),
        ),
    ]),
  );
  const used = new Map(naviVaults.map((vault) => [vault.vaultId, 1]));
  const nameOf = (vault: VaultSnapshot) => {
    const where = [...new Set(placesOf.get(vault.vaultId)!.slice(0, used.get(vault.vaultId)))].join(', ');
    return `NAVI ${symbolOf(vault.depositCoinType)} vault${where === '' ? '' : ` · ${where}`}`;
  };
  const names = new Map<string, string>();
  for (const vault of naviVaults) names.set(vault.vaultId, nameOf(vault));
  for (const vault of vaults) if (NAVI_APP_NAMES[vault.vaultId] !== undefined) names.set(vault.vaultId, NAVI_APP_NAMES[vault.vaultId]!);
  for (;;) {
    const clashing = naviVaults.filter((vault) => naviVaults.some((other) => other !== vault && names.get(other.vaultId) === names.get(vault.vaultId)));
    if (clashing.length === 0) break;
    const growing = clashing.filter((vault) => used.get(vault.vaultId)! < placesOf.get(vault.vaultId)!.length);
    if (growing.length === 0) {
      for (const vault of clashing) names.set(vault.vaultId, `${names.get(vault.vaultId)} · ${vault.vaultId.slice(0, 6)}…${vault.vaultId.slice(-4)}`);
      break;
    }
    for (const vault of growing) {
      used.set(vault.vaultId, used.get(vault.vaultId)! + 1);
      names.set(vault.vaultId, nameOf(vault));
    }
  }
  return names;
}

/** Deposit coins of vaults that no app's oracle prices well. */
export function unpricedVaultCoins(snapshot: Snapshot): string[] {
  const priceOf = trustedPrices(snapshot);
  return [...new Set((snapshot.vaults ?? []).map((vault) => vault.depositCoinType))].filter((coinType) => !priceOf.has(coinType));
}

/** One price per coin from every market's trusted oracle price, the median where they differ. */
function trustedPrices(snapshot: Snapshot): Map<string, number> {
  const trusted = snapshot.reserves.filter((reserve) => reserve.priceTrusted && reserve.priceUsd > 0);
  return medianByCoin(trusted.map((reserve) => [reserve.coinType, reserve.priceUsd] as const));
}
