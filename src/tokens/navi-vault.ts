import { canonicalCoinType } from '../chain/coin-type.ts';
import { asArray, asBigInt, asBoolean, asObject, asSafeInt, asString } from '../chain/json.ts';
import type { VaultAllocation, VaultSnapshot } from '../model.ts';
import { NAVI_STORAGE_ID } from '../protocols/navi/constants.ts';
import { tokensFoundByType } from './found.ts';
import type { RateState, TrackedToken } from './rates.ts';

/** NAVI's vault package (NAVI Curator): one `navi_vault::Vault<T>` per vault, T deposited. */
export const NAVI_VAULT_PACKAGE = '0x51cecaacaed0bd436f04ebbd8ba0ca1627c9c4d0e54ad28eff095ca78591518c';
/**
 * Place of the money a vault keeps in a NAVI Prime market, followed by the market's storage id:
 * the site names each market by its pair (`toSiteVaults`).
 */
export const NAVI_PRIME_PLACE = 'navi-prime:';
/** The vault adds this many virtual assets and shares to both sides of its share price. */
const VIRTUAL = 1_000_000n;
/** Fees are fractions of 10^18. */
const FEE_SCALE = 1e18;
/** Balances are cached at each sync, so the price moves in steps; a month evens them out. */
const NAVI_VAULT_WINDOW_EPOCHS = 30;
/** Bounds that only catch misreadings: an admin may write a loss off. */
const NAVI_VAULT_BOUNDS = { rate: { min: 0.5, max: 2 }, apr: { min: -0.5, max: 1 } };

interface Market {
  id: string;
  storage: string;
  balance: bigint;
  penalty: number;
  syncedAtMs: number;
}

function marketsOf(vault: Record<string, unknown>): Market[] {
  return asArray(asObject(vault.markets, 'navi vault.markets').contents, 'navi vault.markets.contents').map((entry, i) => {
    const path = `navi vault.markets.contents[${i}]`;
    const object = asObject(entry, path);
    const market = asObject(object.value, `${path}.value`);
    return {
      id: asString(object.key, `${path}.key`),
      storage: asString(market.storage_address, `${path}.value.storage_address`),
      balance: asBigInt(market.current_balance, `${path}.value.current_balance`),
      penalty: Number(asBigInt(market.penalty, `${path}.value.penalty`)) / FEE_SCALE,
      syncedAtMs: asSafeInt(market.last_sync_at, `${path}.value.last_sync_at`),
    };
  });
}

/**
 * A NAVI vault's share price as `convert_to_assets` computes it (package version 3): the markets'
 * balances cached at their last sync plus the idle balance, over the shares, both plus a virtual
 * 10^6. Fee shares are added to the shares as they accrue, so the price is net of fees.
 */
export function naviVaultRate(vaultJson: unknown): RateState {
  const vault = asObject(vaultJson, 'navi vault');
  const assets = marketsOf(vault).reduce((sum, market) => sum + market.balance, 0n) + asBigInt(vault.idle_balance, 'navi vault.idle_balance');
  return { base: assets + VIRTUAL, tokens: asBigInt(vault.total_shares, 'navi vault.total_shares') + VIRTUAL, refreshEpoch: null };
}

/** The deposit coin of a vault's type, `…::navi_vault::Vault<T>`. */
export function naviVaultCoin(type: string): string {
  const match = /::navi_vault::Vault<(.+)>$/.exec(type);
  if (match === null) throw new Error(`not a NAVI vault type: ${type}`);
  return canonicalCoinType(match[1]!);
}

/**
 * Every NAVI vault as a tracked token. Its shares are a ledger inside the vault, not a coin, so
 * the vault's id stands for the share's coin type.
 */
export const naviVaultTokens = tokensFoundByType(
  'navi vaults',
  `${NAVI_VAULT_PACKAGE}::navi_vault::Vault`,
  (vault): TrackedToken => ({
    coinType: vault.address,
    baseCoinType: naviVaultCoin(vault.type),
    stateIds: [vault.address],
    formula: (states) => naviVaultRate(states[0]),
    windowEpochs: NAVI_VAULT_WINDOW_EPOCHS,
    bounds: NAVI_VAULT_BOUNDS,
  }),
);

/**
 * What a vault holds and where, in whole deposit coins. Its money is in NAVI's main market
 * (`navi`) or in NAVI Prime's isolated markets, each its own storage (`navi-prime:<storage>`). A
 * withdrawal takes the idle balance first, then one market a call, as far as the market has money
 * free; it is free from the vault's default market, and from any other it pays that market's
 * penalty in extra shares.
 */
export function naviVault(vaultId: string, coins: { deposit: string; share: string }, vaultJson: unknown, decimals: number): VaultSnapshot {
  const vault = asObject(vaultJson, 'navi vault');
  const unit = 10 ** decimals;
  const markets = marketsOf(vault);
  const byPlace = new Map<string, number>();
  const placeOf = (market: Market) => (market.storage === NAVI_STORAGE_ID ? 'navi' : `${NAVI_PRIME_PLACE}${market.storage}`);
  for (const market of markets) {
    const place = placeOf(market);
    byPlace.set(place, (byPlace.get(place) ?? 0) + Number(market.balance) / unit);
  }
  const idle = Number(asBigInt(vault.idle_balance, 'navi vault.idle_balance')) / unit;
  if (idle > 0) byPlace.set('idle', idle);
  const allocations: VaultAllocation[] = [...byPlace].map(([app, held]) => ({ app, coins: held, target: 0 }));
  const assets = allocations.reduce((sum, allocation) => sum + allocation.coins, 0);
  const defaultMarket = asString(vault.default_market, 'navi vault.default_market');
  const held = markets.filter((market) => market.balance > 0n);
  const free = held.find((market) => market.id === defaultMarket);
  const cap = Number(asBigInt(vault.vault_cap, 'navi vault.vault_cap')) / unit;
  // The price is only as fresh as the oldest cached balance it adds up.
  const syncedAt = Math.min(Infinity, ...held.map((market) => market.syncedAtMs));
  return {
    provider: 'navi',
    vaultId,
    name: `NAVI vault ${vaultId.slice(0, 6)}…${vaultId.slice(-4)}`,
    depositCoinType: coins.deposit,
    shareCoinType: coins.share,
    assets,
    depositRoom: cap > 0 ? Math.max(0, cap - assets) : null,
    paused: asBoolean(vault.paused, 'navi vault.paused'),
    priceUpdatedAtMs: syncedAt > 0 && syncedAt < Infinity ? syncedAt : null,
    queue: null,
    performanceFee: Number(asBigInt(vault._performance_fee, 'navi vault._performance_fee')) / FEE_SCALE,
    allocations: allocations.sort((a, b) => b.coins - a.coins),
    exit: {
      freeCoins: idle,
      ...(free === undefined ? {} : { freeMarket: { app: placeOf(free), coins: Number(free.balance) / unit } }),
      fee: Math.max(0, ...held.filter((market) => market.id !== defaultMarket).map((market) => market.penalty)),
    },
  };
}
