import { bcs } from '@mysten/sui/bcs';
import { ObjectError } from '@mysten/sui/client';
import { deriveDynamicFieldID } from '@mysten/sui/utils';
import type { SuiGrpcClient } from '../chain/client.ts';
import { describeError } from '../chain/errors.ts';
import { asArray, asBigInt, asBoolean, asObject, asSafeInt, asString, type JsonObject } from '../chain/json.ts';
import { listFieldIds, readJsonObjects } from '../chain/objects.ts';
import { WAD } from '../math/fixed.ts';
import { DAY_MS } from '../math/time.ts';
import type { CoinDecimals, VaultSnapshot } from '../model.ts';

/**
 * The ways into and out of an Ember share that are not a DEX's: the vault mints the share for its
 * deposit coin with no entry fee (`vault::deposit_asset_v2`, which returns the share coin), and
 * Ember Atomic buys it for USDC out of a shared reserve (`atomic_liquidity_vault::
 * swap_ember_shares_with_suilend`): part at once, sent to an address rather than returned, and the
 * holdback later, when its operator releases it. Verified on mainnet on 2026-12-22.
 */

/** "Ember Atomic Int.", the `AtomicLiquidityVault<USDC>` whose reserve pays for shares. */
export const EMBER_ATOMIC_ID = '0x2097a28c058ccec5966e5f344642683aee97f5fc089b968d51c60c01bd5b2a04';
export const EMBER_CONFIG_ID = '0x3a515233ab817af082ef31454cee5eb8122b8b7cd586bf6b26ae9b879ee1e565';
export const EMBER_ATOMIC_COIN = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
/** Key of the field holding the source vault's shares Atomic has bought and not yet redeemed. */
const EMBER_COLLECTED_KEY = '0xb82df65c5bae83c2f4c5eb4ec2fc57cc124b228cd9aef7a60ddb7d89c4e2b88e::atomic_liquidity_vault::CollectedEmberSharesKey';

/** Rates and fractions are scaled by 1e9. */
const SCALE = 1_000_000_000;

/** Amounts are in whole deposit coins. */
export interface ShareWay {
  shareCoinType: string;
  depositCoinType: string;
  /** What the vault still mints shares for, up to its cap; 0: closed to the public. */
  mintRoom: number;
  /** `null`: Ember Atomic does not buy this share (not listed, paused), or was not read. */
  atomic: AtomicWay | null;
}

export interface AtomicWay {
  /** Share of a sale kept back and paid later. */
  holdback: number;
  /** `fee` is what a whole sale of at least `from` (before fee and holdback) pays; ascending, the first from 0. */
  tiers: Array<{ from: number; fee: number }>;
  /** The smallest and the largest sale, before fee and holdback: the reserve's limits and its cash. */
  min: number;
  max: number;
  /** What the reserve can pay at once for every share it buys, together: `max` is this share's alone. */
  cash: number;
}

export function emberFieldId(parentId: string, name: string): string {
  return deriveDynamicFieldID(parentId, 'vector<u8>', bcs.vector(bcs.u8()).serialize(new TextEncoder().encode(name)).toBytes());
}

export function emberCollectedId(vaultId: string): string {
  return deriveDynamicFieldID(EMBER_ATOMIC_ID, EMBER_COLLECTED_KEY, bcs.Address.serialize(vaultId).toBytes());
}

/** The entry of a table keyed by address. */
export function emberAccountId(tableId: string, address: string): string {
  return deriveDynamicFieldID(tableId, 'address', bcs.Address.serialize(address).toBytes());
}

/**
 * The ways of every Ember vault share among `listed` (the coins the lending markets list), read in
 * a few requests; none are made when there is no such share. What cannot be read is reported and
 * left without its way: the loops' swaps then keep their DEX quotes.
 */
export async function readShareWays(
  client: SuiGrpcClient,
  vaults: readonly VaultSnapshot[],
  listed: ReadonlySet<string>,
  decimals: CoinDecimals,
  nowMs: number,
): Promise<{ ways: ShareWay[]; problems: string[] }> {
  const shares = vaults.filter((vault) => vault.provider === 'ember' && listed.has(vault.shareCoinType));
  const problems: string[] = [];
  if (shares.length === 0) return { ways: [], problems };
  try {
    const decimalsOf = await decimals([...new Set(shares.map((share) => share.depositCoinType))]);
    const flags = ['paused_deposits', 'paused_withdrawals', 'deposit_user_list'];
    const strategy = ['obligation_id', 'market_id', 'reserve_idx'].map((name) => emberFieldId(EMBER_ATOMIC_ID, `al_strategy_suilend_${name}`));
    const read = await readByIds(client, [
      EMBER_CONFIG_ID,
      EMBER_ATOMIC_ID,
      ...strategy,
      ...shares.flatMap((share) => [share.vaultId, ...flags.map((name) => emberFieldId(share.vaultId, name))]),
    ]);
    const protocolPaused = asBoolean(read.object(EMBER_CONFIG_ID, 'config').pause_non_admin_operations, 'config.pause_non_admin_operations');

    const ways: Array<ShareWay & { vaultId: string; vault: JsonObject; unit: number; withdrawalsPaused: boolean }> = [];
    for (const share of shares) {
      try {
        const places = decimalsOf.get(share.depositCoinType);
        if (places === undefined) throw new Error(`no decimals for ${share.depositCoinType}`);
        const unit = 10 ** places;
        const vault = read.object(share.vaultId, 'vault');
        const [depositsPaused, withdrawalsPaused, userList] = flags.map((name) => read.field(emberFieldId(share.vaultId, name), name));
        const paused = protocolPaused || asBoolean(vault.paused, 'vault.paused');
        const room = Number(asBigInt(vault.max_tvl, 'vault.max_tvl')) / unit - vaultAssets(vault) / unit;
        ways.push({
          shareCoinType: share.shareCoinType,
          depositCoinType: share.depositCoinType,
          // A deposit list lets only its addresses mint.
          mintRoom: paused || depositsPaused?.value === true || userList !== null ? 0 : Math.max(0, room),
          atomic: null,
          vaultId: share.vaultId,
          vault,
          unit,
          withdrawalsPaused: paused || withdrawalsPaused?.value === true,
        });
      } catch (error) {
        problems.push(`ember vault ${share.vaultId}: ${describeError(error)}`);
      }
    }

    try {
      await addAtomic(client, read, strategy, protocolPaused, ways, nowMs);
    } catch (error) {
      for (const way of ways) way.atomic = null;
      problems.push(`ember atomic not read: ${describeError(error)}`);
    }
    return { ways: ways.map(({ shareCoinType, depositCoinType, mintRoom, atomic }) => ({ shareCoinType, depositCoinType, mintRoom, atomic })), problems };
  } catch (error) {
    return { ways: [], problems: [...problems, `ember mint and atomic not read: ${describeError(error)}`] };
  }
}

async function addAtomic(
  client: SuiGrpcClient,
  read: Read,
  strategy: string[],
  protocolPaused: boolean,
  ways: Array<ShareWay & { vaultId: string; vault: JsonObject; unit: number; withdrawalsPaused: boolean }>,
  nowMs: number,
): Promise<void> {
  const atomic = read.object(EMBER_ATOMIC_ID, 'atomic');
  if (protocolPaused || asBoolean(atomic.paused_withdrawals, 'atomic.paused_withdrawals')) return;
  const table = asString(asObject(atomic.ember_share_configs, 'atomic.ember_share_configs').id, 'atomic.ember_share_configs.id');
  const configs = new Map<string, JsonObject>();
  for (const field of await readJsonObjects(client, await listFieldIds(client, table))) {
    if (field instanceof Error) throw field;
    const entry = asObject(field, 'ember share config');
    configs.set(asString(entry.name, 'ember share config.name'), asObject(entry.value, 'ember share config.value'));
  }
  const sold = ways.filter((way) => way.depositCoinType === EMBER_ATOMIC_COIN && !way.withdrawalsPaused && configs.has(way.vaultId)
    && !asArray(way.vault.blacklisted, 'vault.blacklisted').includes(EMBER_ATOMIC_ID));
  if (sold.length === 0) return;

  const kind = asSafeInt(atomic.strategy_kind, 'atomic.strategy_kind');
  if (kind !== 0 && kind !== 1) throw new Error(`strategy ${kind} is not one this code reads`);
  // Shares Atomic has bought count against the limit until the source vault has paid for them.
  const redeeming = asArray(asObject(atomic.redemption_active_sources, 'atomic.redemption_active_sources').contents, 'atomic.redemption_active_sources.contents');
  const accountOf = (way: (typeof sold)[number]) => emberAccountId(asString(asObject(way.vault.accounts, 'vault.accounts').id, 'vault.accounts.id'), EMBER_ATOMIC_ID);
  const [obligationId, marketId, reserveIndex] = kind === 1 ? strategy.map((id) => read.field(id, 'atomic strategy')?.value) : [];
  const supplied = kind === 1 ? [asString(obligationId, 'atomic obligation id'), asString(marketId, 'atomic market id')] : [];
  const more = await readByIds(client, [
    ...supplied,
    ...sold.map((way) => emberCollectedId(way.vaultId)),
    ...sold.filter((way) => redeeming.includes(way.vaultId)).map(accountOf),
  ]);

  let cash = asBigInt(atomic.balance, 'atomic.balance');
  if (kind === 1) cash += suppliedCash(more.object(supplied[0]!, 'obligation'), more.object(supplied[1]!, 'market'), asSafeInt(reserveIndex, 'atomic reserve index'));
  const tvl = depositUnits(asBigInt(atomic.total_shares, 'atomic.total_shares'), postedRate(atomic));

  for (const way of sold) {
    const config = configs.get(way.vaultId)!;
    if (!asBoolean(config.whitelisted, 'config.whitelisted')) continue;
    const collected = more.field(emberCollectedId(way.vaultId), 'collected shares');
    const account = redeeming.includes(way.vaultId) ? more.field(accountOf(way), 'atomic account') : null;
    const shares = (collected === null ? 0n : asBigInt(collected.value, 'collected shares'))
      + (account === null ? 0n : asBigInt(asObject(account.value, 'atomic account').total_pending_withdrawal_shares, 'atomic account.total_pending_withdrawal_shares'));
    way.atomic = atomicWay(config, {
      tvl: Number(tvl) / way.unit,
      held: Number(depositUnits(shares, postedRate(way.vault))) / way.unit,
      sourceTvl: vaultAssets(way.vault) / way.unit,
      cash: Number(cash) / way.unit,
      unit: way.unit,
      nowMs,
    });
  }
}

/**
 * The fees and limits of selling one source vault's share (`EmberShareConfig`). The largest sale
 * is what keeps the share's part of Atomic's assets under its cap (`max_utilization_percentage`,
 * after the sale), the day's sales under their part of the source vault (`max_capacity_percentage`,
 * all sellers together), and what is paid at once within the reserve's cash. The fee is the base
 * one times the step of the curve the sale ends on, over the whole sale.
 */
function atomicWay(
  config: JsonObject,
  state: { tvl: number; held: number; sourceTvl: number; cash: number; unit: number; nowMs: number },
): AtomicWay {
  const fraction = (value: unknown, path: string) => Number(asBigInt(value, path)) / SCALE;
  const coins = (key: string) => Number(asBigInt(config[key], `config.${key}`)) / state.unit;
  const base = fraction(config.fee_percentage, 'config.fee_percentage');
  const holdback = fraction(config.holdback_percentage, 'config.holdback_percentage');
  const curve = asArray(config.fee_multiplier_curve, 'config.fee_multiplier_curve').map((step, i) => {
    const entry = asObject(step, `config.fee_multiplier_curve[${i}]`);
    return { threshold: fraction(entry.threshold, 'threshold'), multiplier: fraction(entry.multiplier, 'multiplier') };
  });
  const tiers = [{ from: 0, fee: base }];
  for (const step of curve) {
    const from = Math.max(0, step.threshold * state.tvl - state.held);
    if (from === 0) tiers[0]!.fee = base * step.multiplier;
    else tiers.push({ from, fee: base * step.multiplier });
  }

  const epoch = asSafeInt(config.epoch_started_at, 'config.epoch_started_at');
  const used = epoch === 0 || state.nowMs >= epoch + DAY_MS ? 0 : coins('epoch_used_amount');
  const held = coins('max_held_value_absolute');
  let max = Math.max(0, Math.min(
    fraction(config.max_utilization_percentage, 'config.max_utilization_percentage') * state.tvl - state.held,
    state.sourceTvl * fraction(config.max_capacity_percentage, 'config.max_capacity_percentage') - used,
    held === 0 ? Infinity : held - state.held,
  ));
  for (const [i, tier] of tiers.entries()) {
    const paid = 1 - tier.fee - holdback;
    if (!(paid > 0)) {
      max = Math.min(max, tier.from);
      break;
    }
    if (Math.min(max, tiers[i + 1]?.from ?? Infinity) * paid > state.cash) {
      max = Math.min(max, Math.max(tier.from, state.cash / paid));
      break;
    }
  }
  return { holdback, tiers: tiers.filter((tier) => tier.from === 0 || tier.from < max), min: coins('min_swap_gross'), max, cash: state.cash };
}

/** What Atomic can take back from Suilend now: its cTokens' worth, within the reserve's idle coins. */
function suppliedCash(obligation: JsonObject, market: JsonObject, reserveIndex: number): bigint {
  const deposit = asArray(obligation.deposits, 'obligation.deposits')
    .map((entry) => asObject(entry, 'obligation.deposits[]'))
    .find((entry) => asSafeInt(entry.reserve_array_index, 'obligation.deposits[].reserve_array_index') === reserveIndex);
  if (deposit === undefined) return 0n;
  const reserve = asObject(asArray(market.reserves, 'market.reserves')[reserveIndex], `market.reserves[${reserveIndex}]`);
  const decimal = (key: string) => asBigInt(asObject(reserve[key], `reserve.${key}`).value, `reserve.${key}.value`);
  const available = asBigInt(reserve.available_amount, 'reserve.available_amount');
  // Suilend keeps the borrowed amount and the unclaimed spread fees as `Decimal`s.
  const assets = available + (decimal('borrowed_amount') - decimal('unclaimed_spread_fees')) / WAD;
  const worth = (asBigInt(deposit.deposited_ctoken_amount, 'deposit.deposited_ctoken_amount') * assets) / asBigInt(reserve.ctoken_supply, 'reserve.ctoken_supply');
  return worth < available ? worth : available;
}

/** A vault's posted rate: share units per deposit unit, times 1e9. */
function postedRate(vault: JsonObject): bigint {
  const rate = asBigInt(asObject(vault.rate, 'rate').value, 'rate.value');
  if (rate <= 0n) throw new Error(`rate ${rate} is not a rate`);
  return rate;
}

/** Deposit units that `shares` are worth at the posted `rate`. */
function depositUnits(shares: bigint, rate: bigint): bigint {
  return (shares * BigInt(SCALE)) / rate;
}

/** What all of a source vault's shares are worth, in raw deposit units. */
function vaultAssets(vault: JsonObject): number {
  const cap = asObject(vault.receipt_token_treasury_cap, 'vault.cap');
  return Number(depositUnits(asBigInt(asObject(cap.total_supply, 'vault.cap.total_supply').value, 'vault.cap.total_supply.value'), postedRate(vault)));
}

interface Read {
  /** An object that has to be there. */
  object(id: string, what: string): JsonObject;
  /** A dynamic field's object, `null` when there is no such field. */
  field(id: string, what: string): JsonObject | null;
}

async function readByIds(client: SuiGrpcClient, ids: string[]): Promise<Read> {
  const jsons = await readJsonObjects(client, ids);
  const byId = new Map(ids.map((id, i) => [id, jsons[i]]));
  const object = (id: string, what: string) => {
    const json = byId.get(id);
    if (json instanceof Error) throw json;
    return asObject(json, what);
  };
  return {
    object,
    field: (id, what) => {
      const json = byId.get(id);
      return json instanceof ObjectError && json.reason === 'notFound' ? null : object(id, what);
    },
  };
}
