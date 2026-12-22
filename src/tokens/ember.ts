import { bcs } from '@mysten/sui/bcs';
import { deriveDynamicFieldID } from '@mysten/sui/utils';
import { canonicalCoinType } from '../chain/coin-type.ts';
import { asBigInt, asBoolean, asObject, asSafeInt, asString } from '../chain/json.ts';
import type { VaultSnapshot } from '../model.ts';
import { tokensFoundByType } from './found.ts';
import type { RateState, TrackedToken } from './rates.ts';

/** Ember's vault package: one generic `vault::Vault<T, R>` per vault, T deposited, R its receipt. */
export const EMBER_VAULT_PACKAGE = '0xc83d5406fd355f34d3ce87b35ab2c0b099af9d309ba96c17e40309502a49976f';
/** `rate.value` is receipt units per deposit unit, scaled by 1e9. */
const EMBER_RATE_SCALE = 1_000_000_000n;
/**
 * A vault's rate is posted by its operator, within 1% per update and at most once a day by
 * default (most vaults on Tuesdays and Fridays, one weekly), so it moves in steps: its growth is
 * measured over a month, from post to post (`postedSpan`).
 */
const EMBER_WINDOW_EPOCHS = 30;
/**
 * Bounds that only catch misreadings: a share may start at 1 or at 1,000 deposit coins (Apollo
 * ACRED, High Income), and a vault may lose or earn far more than staking does.
 */
const EMBER_BOUNDS = { rate: { min: 0.01, max: 100_000 }, apr: { min: -0.5, max: 1 } };

/**
 * An Ember vault (`vault::Vault<T, R>`): deposit coins per receipt token, the inverse of the
 * operator's posted `rate.value`. A deposit mints `amount * rate / 1e9` receipt units and a
 * processed withdrawal pays `shares * 1e9 / rate` (checked against `VaultDepositEvent` and
 * `RequestProcessedEvent`); receipt and deposit coins have the same decimals in every vault.
 */
export function emberRate(vaultJson: unknown): RateState {
  const vault = asObject(vaultJson, 'ember');
  const rate = asObject(vault.rate, 'ember.rate');
  return {
    base: EMBER_RATE_SCALE,
    tokens: asBigInt(rate.value, 'ember.rate.value'),
    refreshEpoch: null,
    // 0 until the operator's first post.
    updatedAtMs: asSafeInt(rate.last_updated_at, 'ember.rate.last_updated_at'),
  };
}

/** The deposit and receipt coin types of a vault's type, `…::vault::Vault<T, R>`. */
export function emberCoins(type: string): { deposit: string; receipt: string } {
  const match = /::vault::Vault<(.+),\s*(.+)>$/.exec(type);
  if (match === null) throw new Error(`not an Ember vault type: ${type}`);
  return { deposit: canonicalCoinType(match[1]!), receipt: canonicalCoinType(match[2]!) };
}

/** Every Ember vault as a tracked token: its receipt against its deposit coin. */
export const emberTokens = tokensFoundByType('ember vaults', `${EMBER_VAULT_PACKAGE}::vault::Vault`, (vault): TrackedToken => {
  const { deposit, receipt } = emberCoins(vault.type);
  return {
    coinType: receipt,
    baseCoinType: deposit,
    stateIds: [vault.address],
    formula: (states) => emberRate(states[0]),
    windowEpochs: EMBER_WINDOW_EPOCHS,
    bounds: EMBER_BOUNDS,
    posted: true,
  };
});

/** What a vault holds and how it lets money in and out, in whole deposit coins. */
export function emberVault(vaultId: string, coins: { deposit: string; share: string }, vaultJson: unknown, decimals: number): VaultSnapshot {
  const vault = asObject(vaultJson, 'ember');
  const rate = asObject(vault.rate, 'ember.rate');
  const value = asBigInt(rate.value, 'ember.rate.value');
  if (value <= 0n) throw new Error(`rate ${value} is not a rate`);
  const unit = 10 ** decimals;
  // Receipt units are worth `units * 1e9 / rate` deposit units.
  const toCoins = (shares: bigint) => Number((shares * EMBER_RATE_SCALE) / value) / unit;
  const supply = asBigInt(asObject(asObject(vault.receipt_token_treasury_cap, 'ember.cap').total_supply, 'ember.cap.total_supply').value, 'ember.cap.total_supply.value');
  const assets = toCoins(supply);
  const maxTvl = Number(asBigInt(vault.max_tvl, 'ember.max_tvl')) / unit;
  const updatedAt = asSafeInt(rate.last_updated_at, 'ember.rate.last_updated_at');
  const queue = asObject(asObject(vault.pending_withdrawals, 'ember.pending_withdrawals').table, 'ember.pending_withdrawals.table');
  return {
    provider: 'ember',
    vaultId,
    name: asString(vault.name, 'ember.name'),
    depositCoinType: coins.deposit,
    shareCoinType: coins.share,
    assets,
    depositRoom: maxTvl > 0 ? Math.max(0, maxTvl - assets) : null,
    paused: asBoolean(vault.paused, 'ember.paused'),
    priceUpdatedAtMs: updatedAt > 0 ? updatedAt : null,
    queue: {
      requests: asSafeInt(queue.size, 'ember.pending_withdrawals.table.size'),
      coins: toCoins(asBigInt(vault.pending_shares_to_burn, 'ember.pending_shares_to_burn')),
    },
    performanceFee: null,
    allocations: null,
  };
}

/** Withdrawal fees are fractions scaled by 1e9: 500000 is 0.05% (Ember Earn, 2026-12). */
const EMBER_FEE_SCALE = 1_000_000_000;

/** The id of a vault's `withdrawal_fee` dynamic field (its name is those bytes). */
export function emberWithdrawalFeeId(vaultId: string): string {
  const name = bcs.vector(bcs.u8()).serialize(new TextEncoder().encode('withdrawal_fee')).toBytes();
  return deriveDynamicFieldID(vaultId, 'vector<u8>', name);
}

/**
 * The fee every withdrawal pays, a fraction, from the `withdrawal_fee` field (`vault::WithdrawalFee`).
 * A second fee for leaving soon after a deposit (`time_based_fee_percentage` within
 * `time_based_fee_threshold`) is reported, not shown: every vault has it at 0 so far.
 */
export function emberWithdrawalFee(fieldJson: unknown, problems: string[], what: string): number {
  const fee = asObject(asObject(fieldJson, 'withdrawal_fee').value, 'withdrawal_fee.value');
  const permanent = Number(asBigInt(fee.permanent_fee_percentage, 'withdrawal_fee.permanent_fee_percentage')) / EMBER_FEE_SCALE;
  const early = Number(asBigInt(fee.time_based_fee_percentage, 'withdrawal_fee.time_based_fee_percentage')) / EMBER_FEE_SCALE;
  if (!(permanent >= 0 && permanent < 1)) throw new Error(`withdrawal fee ${permanent} is not a fee`);
  if (early > 0) problems.push(`${what}: a ${+(early * 100).toFixed(4)}% fee for leaving soon after a deposit, not shown`);
  return permanent;
}
