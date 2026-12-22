import { canonicalCoinType } from '../chain/coin-type.ts';
import { asBigInt, asObject, asSafeInt } from '../chain/json.ts';
import type { VaultSnapshot } from '../model.ts';
import { tokensFoundByType } from './found.ts';
import type { RateState, TrackedToken } from './rates.ts';

/** Bucket V2's savings package (original id): `saving::SavingPool<T>`, T the share (sUSDB). */
export const BUCKET_SAVING_PACKAGE = '0x872d08a70db3db498aa7853276acea8091fdd9871b2d86bc8dcb8524526df622';
/** Bucket's stablecoin, the coin a savings pool takes. */
export const USDB = canonicalCoinType('0xe14726c336e81b32328e92afc37345d159f5b550b09fa92bd43640cfdd0a0cfd::usdb::USDB');
/** USDB has 6 decimals; the pool's reserve and shares are both in its units. */
const USDB_DECIMALS = 6;
/** Interest is added when someone uses the pool, so the price moves in steps; a month evens them out. */
const BUCKET_SAVING_WINDOW_EPOCHS = 30;
/** Bounds that only catch misreadings: the rate is set by Bucket's admins. */
const BUCKET_SAVING_BOUNDS = { rate: { min: 0.5, max: 2 }, apr: { min: -0.5, max: 1 } };

/**
 * A savings pool's share price: the USDB it holds over its shares. The pool adds interest at its
 * saving rate when it is used, so between uses the price stands still. Shares are a ledger in the
 * pool (its `positions`), so the pool's id stands for the share's coin type.
 */
export function bucketSavingRate(poolJson: unknown): RateState {
  const pool = asObject(poolJson, 'bucket saving pool');
  return {
    base: asBigInt(pool.usdb_reserve_balance, 'bucket saving pool.usdb_reserve_balance'),
    tokens: asBigInt(asObject(pool.lp_supply, 'bucket saving pool.lp_supply').value, 'bucket saving pool.lp_supply.value'),
    refreshEpoch: null,
  };
}

/** Every Bucket savings pool as a tracked token (one today, sUSDB). */
export const bucketSavingTokens = tokensFoundByType(
  'bucket savings pools',
  `${BUCKET_SAVING_PACKAGE}::saving::SavingPool`,
  (pool): TrackedToken => ({
    coinType: pool.address,
    baseCoinType: USDB,
    stateIds: [pool.address],
    formula: (states) => bucketSavingRate(states[0]),
    windowEpochs: BUCKET_SAVING_WINDOW_EPOCHS,
    bounds: BUCKET_SAVING_BOUNDS,
  }),
);

/** What a savings pool holds, in whole USDB, how much more it takes, and when interest was last added. */
export function bucketSaving(poolId: string, coins: { deposit: string; share: string }, poolJson: unknown, decimals: number): VaultSnapshot {
  if (decimals !== USDB_DECIMALS) throw new Error(`USDB has ${decimals} decimals, expected ${USDB_DECIMALS}`);
  const pool = asObject(poolJson, 'bucket saving pool');
  const unit = 10 ** decimals;
  const assets = Number(asBigInt(pool.usdb_reserve_balance, 'bucket saving pool.usdb_reserve_balance')) / unit;
  const cap = pool.deposit_cap_amount === null ? null : Number(asBigInt(pool.deposit_cap_amount, 'bucket saving pool.deposit_cap_amount')) / unit;
  return {
    provider: 'bucket',
    vaultId: poolId,
    name: 'Bucket savings (sUSDB)',
    depositCoinType: coins.deposit,
    shareCoinType: coins.share,
    assets,
    depositRoom: cap === null ? null : Math.max(0, cap - assets),
    paused: false,
    priceUpdatedAtMs: asSafeInt(asObject(pool.saving_config, 'bucket saving pool.saving_config').last_emitted, 'bucket saving pool.saving_config.last_emitted'),
    queue: null,
    performanceFee: null,
    allocations: null,
  };
}
