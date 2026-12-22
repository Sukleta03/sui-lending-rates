import { canonicalCoinType } from '../chain/coin-type.ts';
import { asArray, asBigInt, asBoolean, asObject, asSafeInt, asString, vecMapValues } from '../chain/json.ts';
import type { VaultAllocation, VaultSnapshot } from '../model.ts';
import { tokensFoundByType } from './found.ts';
import type { RateState, TrackedToken } from './rates.ts';

/** Haedal Lending Vault's package: one `vault_pool::VaultPool<T, LP>` per pool, T deposited, LP its share. */
export const HAEDAL_VAULT_PACKAGE = '0x3777fbddf314316bb4b3618538255b09eff5460de094f5084f21edbeacbec9a8';
/**
 * The pool's assets are balances in lending apps cached at their last sync (at most two hours
 * old), so the price moves in steps; a month evens them out.
 */
const HAEDAL_VAULT_WINDOW_EPOCHS = 30;
/** Bounds that only catch misreadings: a pool lending into a Cetus position may lose. */
const HAEDAL_VAULT_BOUNDS = { rate: { min: 0.5, max: 2 }, apr: { min: -0.5, max: 1 } };

/**
 * A Haedal Lending Vault pool: its assets (each app's cached `current_balance` plus recorded
 * dust) over its shares, those in circulation plus the fee shares not yet claimed
 * (`fee_recipient_shares`, outside the treasury's supply). Checked against two deposits on
 * 2026-12-10, which minted exactly `amount * shares / assets`.
 */
export function haedalVaultRate(poolJson: unknown): RateState {
  const pool = asObject(poolJson, 'haedal vault');
  let assets = 0n;
  for (const { value, path } of vecMapValues(pool.allocations, 'haedal vault.allocations')) {
    const allocation = asObject(value, path);
    assets += asBigInt(allocation.current_balance, `${path}.current_balance`) + asBigInt(allocation.dust_recorded_value, `${path}.dust_recorded_value`);
  }
  const treasury = asObject(asObject(pool.share_treasury, 'haedal vault.share_treasury').total_supply, 'haedal vault.share_treasury.total_supply');
  return {
    base: assets,
    tokens: asBigInt(treasury.value, 'haedal vault.share_treasury.total_supply.value') + asBigInt(pool.fee_recipient_shares, 'haedal vault.fee_recipient_shares'),
    refreshEpoch: null,
  };
}

/** The deposit and share coin types of a pool's type, `…::vault_pool::VaultPool<T, LP>`. */
export function haedalVaultCoins(type: string): { deposit: string; share: string } {
  const match = /::vault_pool::VaultPool<(.+),\s*(.+)>$/.exec(type);
  if (match === null) throw new Error(`not a Haedal vault pool type: ${type}`);
  return { deposit: canonicalCoinType(match[1]!), share: canonicalCoinType(match[2]!) };
}

/** Every Haedal Lending Vault pool as a tracked token: its share against its deposit coin. */
export const haedalVaultTokens = tokensFoundByType(
  'haedal vault pools',
  `${HAEDAL_VAULT_PACKAGE}::vault_pool::VaultPool`,
  (pool): TrackedToken => {
    const { deposit, share } = haedalVaultCoins(pool.type);
    return {
      coinType: share,
      baseCoinType: deposit,
      stateIds: [pool.address],
      formula: (states) => haedalVaultRate(states[0]),
      windowEpochs: HAEDAL_VAULT_WINDOW_EPOCHS,
      bounds: HAEDAL_VAULT_BOUNDS,
    };
  },
);

/** The pool's id of its idle buffer: deposits not lent to any app. */
const IDLE = 255;

/** Entries of a rendered `VecMap` with their keys. */
function vecMapEntries(json: unknown, path: string): Array<{ key: unknown; value: unknown; path: string }> {
  return asArray(asObject(json, path).contents, `${path}.contents`).map((entry, i) => {
    const entryPath = `${path}.contents[${i}]`;
    const object = asObject(entry, entryPath);
    return { key: object.key, value: object.value, path: `${entryPath}.value` };
  });
}

/**
 * The app behind each of a pool's protocol ids, from the type of the capability the pool lends
 * with (`…::current_entry::CurrentLegAuth` is Current). The ids are not documented.
 */
export function haedalVaultApps(poolJson: unknown): Map<number, string> {
  const pool = asObject(poolJson, 'haedal vault');
  const apps = new Map<number, string>();
  for (const { key, value, path } of vecMapEntries(pool.protocol_configs, 'haedal vault.protocol_configs')) {
    const types = vecMapEntries(asObject(value, path).type_bytes, `${path}.type_bytes`).map((entry) =>
      Buffer.from(asString(entry.value, entry.path), 'base64').toString('utf8'),
    );
    const auth = types.find((type) => type.endsWith('LegAuth'));
    const module = auth?.split('::')[1];
    if (module === undefined) continue;
    // cetus_clmm_entry is a Cetus position too.
    const app = module.replace(/_entry$/, '').replace(/_clmm$/, '');
    apps.set(asSafeInt(key, `${path}.key`), app);
  }
  return apps;
}

/** What a pool holds and where, in whole deposit coins. */
export function haedalVault(poolId: string, coins: { deposit: string; share: string }, poolJson: unknown, decimals: number): VaultSnapshot {
  const pool = asObject(poolJson, 'haedal vault');
  const unit = 10 ** decimals;
  const apps = haedalVaultApps(poolJson);
  const allocations: VaultAllocation[] = [];
  // The price is only as fresh as the oldest cached balance it adds up. Idle coins are held, not
  // lent: their balance needs no sync and keeps `last_sync_ms` 0 (Haedal USDC, 2026-12).
  let syncedAt = Infinity;
  for (const { value, path } of vecMapValues(pool.allocations, 'haedal vault.allocations')) {
    const allocation = asObject(value, path);
    const id = asSafeInt(allocation.protocol_id, `${path}.protocol_id`);
    const raw = asBigInt(allocation.current_balance, `${path}.current_balance`) + asBigInt(allocation.dust_recorded_value, `${path}.dust_recorded_value`);
    const target = Number(asBigInt(allocation.target_ratio_bps, `${path}.target_ratio_bps`)) / 10_000;
    if (raw > 0n && id !== IDLE) syncedAt = Math.min(syncedAt, asSafeInt(allocation.last_sync_ms, `${path}.last_sync_ms`));
    allocations.push({ app: id === IDLE ? 'idle' : (apps.get(id) ?? `app ${id}`), coins: Number(raw) / unit, target });
  }
  const assets = allocations.reduce((sum, allocation) => sum + allocation.coins, 0);
  const cap = Number(asBigInt(pool.deposit_cap, 'haedal vault.deposit_cap')) / unit;
  return {
    provider: 'haedal',
    vaultId: poolId,
    name: `Haedal ${asString(pool.name, 'haedal vault.name')}`,
    depositCoinType: coins.deposit,
    shareCoinType: coins.share,
    assets,
    depositRoom: cap > 0 ? Math.max(0, cap - assets) : null,
    paused: asBoolean(pool.paused, 'haedal vault.paused'),
    priceUpdatedAtMs: syncedAt > 0 && syncedAt < Infinity ? syncedAt : null,
    queue: null,
    performanceFee: Number(asBigInt(pool.performance_fee_bps, 'haedal vault.performance_fee_bps')) / 10_000,
    allocations: allocations.sort((a, b) => b.coins - a.coins),
  };
}
