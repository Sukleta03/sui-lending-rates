import { asArray, asBigInt, asBoolean, asObject, asSafeInt, asString, type JsonObject } from '../../chain/json.ts';
import type { AttachedField } from '../../chain/objects.ts';
import type {
  CurrentAssetConfigRaw,
  CurrentEmodeAssetRaw,
  CurrentInterestModelRaw,
  CurrentLimiterRaw,
  CurrentPoolRewardRaw,
  CurrentPriceRaw,
  CurrentReserveRaw,
  CurrentRewardManagerRaw,
} from './reserve.ts';

/**
 * Parsers for the JSON of Current's dynamic fields as the node renders them: a field is
 * `{ id, name, value }`, a `Decimal` is `{ value: "<u256>" }` scaled by 1e18. Fields attached to
 * an object under a marker key come with the key's type, which says what the value is.
 */

function field(json: unknown, path: string): { name: unknown; value: JsonObject } {
  const entry = asObject(json, path);
  return { name: entry.name, value: asObject(entry.value, `${path}.value`) };
}

function decimal(value: unknown, path: string): bigint {
  return asBigInt(asObject(value, path).value, `${path}.value`);
}

/** The id of the table behind a `GenericCoinTypeStorage` (a table that also keeps its keys). */
export function storageTableId(storage: unknown, path: string): string {
  const outer = asObject(asObject(storage, path).table, `${path}.table`);
  return asString(asObject(outer.table, `${path}.table.table`).id, `${path}.table.table.id`);
}

/** One entry of the reserves table: `{ name: coin type, value: Reserve }`. */
export function parseCurrentReserveField(json: unknown, path = 'reserve'): CurrentReserveRaw {
  const { name, value } = field(json, path);
  const at = (key: string) => `${path}.value.${key}`;
  const index = asObject(value.borrow_index, at('borrow_index'));
  return {
    coinType: asString(name, `${path}.name`),
    debt: decimal(value.debt, at('debt')),
    cashReserve: decimal(value.cash_reserve, at('cash_reserve')),
    cash: asBigInt(value.cash, at('cash')),
    totalSupply: asBigInt(value.total_supply, at('total_supply')),
    borrowIndex: decimal(index.value, at('borrow_index.value')),
    indexUpdatedS: asSafeInt(index.last_updated, at('borrow_index.last_updated')),
  };
}

/** One entry of the assets table: the coin, its rate curve and the id of its asset object. */
export function parseCurrentAssetField(json: unknown, path = 'asset'): { coinType: string; assetId: string; interestModel: CurrentInterestModelRaw } {
  const { name, value } = field(json, path);
  const model = asObject(value.interest_model, `${path}.value.interest_model`);
  const rate = (key: string) => decimal(model[key], `${path}.value.interest_model.${key}`);
  return {
    coinType: asString(name, `${path}.name`),
    assetId: asString(value.id, `${path}.value.id`),
    interestModel: {
      baseRatePerSec: rate('base_borrow_rate_per_sec'),
      midKink: rate('mid_kink'),
      rateOnMidKink: rate('borrow_rate_on_mid_kink'),
      highKink: rate('high_kink'),
      rateOnHighKink: rate('borrow_rate_on_high_kink'),
      maxRate: rate('max_borrow_rate'),
    },
  };
}

/** The config and pause switches attached to an asset object. A missing switch is off. */
export function parseCurrentAssetAttached(fields: AttachedField[], path = 'asset fields'): {
  config: CurrentAssetConfigRaw | null;
  depositPaused: boolean;
  borrowPaused: boolean;
  withdrawPaused: boolean;
} {
  const flag = (marker: string) => {
    const found = fields.find((entry) => entry.keyType.endsWith(`::asset::${marker}`));
    return found === undefined ? false : asBoolean(asObject(found.json, `${path}.${marker}`).value, `${path}.${marker}.value`);
  };
  const configField = fields.find((entry) => entry.keyType.endsWith('::asset::AssetConfig>'));
  let config: CurrentAssetConfigRaw | null = null;
  const value = configField === undefined ? null : asObject(configField.json, `${path}.config`).value;
  if (value != null) {
    const raw = asObject(value, `${path}.config.value`);
    const at = (key: string) => `${path}.config.value.${key}`;
    config = {
      minBorrowAmount: asBigInt(raw.min_borrow_amount, at('min_borrow_amount')),
      maxBorrowAmount: asBigInt(raw.max_borrow_amount, at('max_borrow_amount')),
      maxDepositAmount: asBigInt(raw.max_deposit_amount, at('max_deposit_amount')),
      repayFeeRate: decimal(raw.repay_fee_rate, at('repay_fee_rate')),
      liquidationFeeRate: decimal(raw.liquidation_fee_rate, at('liquidation_fee_rate')),
    };
  }
  return { config, depositPaused: flag('DepositPaused'), borrowPaused: flag('BorrowPaused'), withdrawPaused: flag('WithdrawPaused') };
}

/** The market's `MarketConfigurationKey` attachment: the share of a debt one liquidation may repay, Decimal. */
export function parseCurrentCloseFactor(json: unknown, path = 'market configuration'): bigint {
  return decimal(field(json, path).value.close_factor, `${path}.value.close_factor`);
}

/** One entry of the e-mode groups table: the group, its base token and its two tables. */
export function parseCurrentGroupField(json: unknown, path = 'group'): {
  groupId: number;
  baseToken: number;
  assetsTableId: string;
  borrowedTableId: string;
} {
  const { name, value } = field(json, path);
  return {
    groupId: asSafeInt(name, `${path}.name`),
    baseToken: asSafeInt(asObject(value.oracle_base_token, `${path}.value.oracle_base_token`).id, `${path}.value.oracle_base_token.id`),
    assetsTableId: storageTableId(value.assets, `${path}.value.assets`),
    borrowedTableId: storageTableId(value.assets_borrows, `${path}.value.assets_borrows`),
  };
}

/** One entry of a group's assets table: the coin and the id of its terms object. */
export function parseCurrentEmodeRefField(json: unknown, path = 'emode'): { coinType: string; emodeId: string } {
  const { name, value } = field(json, path);
  return { coinType: asString(name, `${path}.name`), emodeId: asString(value.id, `${path}.value.id`) };
}

/** One entry of a group's debt table: the coin and what the group owes in it. */
export function parseCurrentGroupBorrowField(json: unknown, path = 'group debt'): { coinType: string; amount: bigint } {
  const { name, value } = field(json, path);
  return { coinType: asString(name, `${path}.name`), amount: asBigInt(value.value, `${path}.value.value`) };
}

/** The terms attached to a coin's e-mode object. */
export function parseCurrentEmodeAttached(coinType: string, fields: AttachedField[], path = 'emode fields'): CurrentEmodeAssetRaw {
  const valueOf = (marker: string): JsonObject | null => {
    const found = fields.find((entry) => entry.keyType.endsWith(`::emode::${marker}>`));
    return found === undefined ? null : asObject(asObject(found.json, `${path}.${marker}`).value, `${path}.${marker}.value`);
  };
  const collateral = valueOf('EModeCollateral');
  const borrow = valueOf('EModeBorrow');
  const flashLoan = valueOf('EModeFlashLoan');
  const limiters = valueOf('EModeRateLimiter');
  const at = (key: string) => `${path}.${key}`;
  return {
    coinType,
    collateralFactor: collateral === null ? 0n : decimal(collateral.collateral_factor, at('collateral_factor')),
    liquidationFactor: collateral === null ? 0n : decimal(collateral.liquidation_factor, at('liquidation_factor')),
    liquidationIncentive: collateral === null ? 0n : decimal(collateral.liquidation_incentive, at('liquidation_incentive')),
    borrowWeight: borrow === null ? 10n ** 18n : decimal(borrow.borrow_weight, at('borrow_weight')),
    maxBorrowAmount: borrow === null ? 0n : asBigInt(borrow.max_borrow_amount, at('max_borrow_amount')),
    flashLoanFeeRate: flashLoan === null ? null : decimal(flashLoan.flash_loan_fee_rate, at('flash_loan_fee_rate')),
    withdrawLimiter: limiters === null ? null : parseLimiter(limiters.deposit, at('deposit')),
    borrowLimiter: limiters === null ? null : parseLimiter(limiters.borrow, at('borrow')),
  };
}

function parseLimiter(json: unknown, path: string): CurrentLimiterRaw {
  const limiter = asObject(json, path);
  return {
    limit: asBigInt(limiter.outflow_limit, `${path}.outflow_limit`),
    segmentS: asSafeInt(limiter.outflow_segment_duration, `${path}.outflow_segment_duration`),
    segments: asArray(limiter.outflow_segments, `${path}.outflow_segments`).map((segment, i) => {
      const entry = asObject(segment, `${path}.outflow_segments[${i}]`);
      return {
        index: asSafeInt(entry.index, `${path}.outflow_segments[${i}].index`),
        value: asBigInt(entry.value, `${path}.outflow_segments[${i}].value`),
      };
    }),
  };
}

/** One entry of a reward table: the programs paying one side of one coin. */
export function parseCurrentRewardManagerField(json: unknown, path = 'reward manager'): CurrentRewardManagerRaw {
  const { name, value } = field(json, path);
  const poolRewards: CurrentPoolRewardRaw[] = [];
  asArray(value.pool_rewards, `${path}.value.pool_rewards`).forEach((item, i) => {
    if (item == null) return;
    const reward = asObject(item, `${path}.value.pool_rewards[${i}]`);
    const at = (key: string) => `${path}.value.pool_rewards[${i}].${key}`;
    poolRewards.push({
      coinType: asString(reward.coin_type, at('coin_type')),
      startTimeMs: asSafeInt(reward.start_time_ms, at('start_time_ms')),
      endTimeMs: asSafeInt(reward.end_time_ms, at('end_time_ms')),
      totalRewards: asBigInt(reward.total_rewards, at('total_rewards')),
    });
  });
  return {
    coinType: asString(name, `${path}.name`),
    totalShares: asBigInt(value.total_shares, `${path}.value.total_shares`),
    poolRewards,
  };
}

/** One entry of the oracle's prices table: a base token and the table of prices in it. */
export function parseCurrentBaseTokenField(json: unknown, path = 'base token'): { baseToken: number; tableId: string } {
  const { name, value } = field(json, path);
  return {
    baseToken: asSafeInt(asObject(name, `${path}.name`).id, `${path}.name.id`),
    tableId: asString(value.id, `${path}.value.id`),
  };
}

/** One price: `{ name: coin type, value: { spot, ema } }`, each `{ value, update_time }` in seconds. */
export function parseCurrentPriceField(json: unknown, path = 'price'): CurrentPriceRaw {
  const { name, value } = field(json, path);
  const spot = asObject(value.spot, `${path}.value.spot`);
  const ema = asObject(value.ema, `${path}.value.ema`);
  return {
    coinType: asString(name, `${path}.name`),
    spot: asBigInt(spot.value, `${path}.value.spot.value`),
    spotUpdatedS: asSafeInt(spot.update_time, `${path}.value.spot.update_time`),
    ema: asBigInt(ema.value, `${path}.value.ema.value`),
  };
}

/** One entry of the oracle's asset registry: the coin and the base token its live price is kept in. */
export function parseCurrentAssetRegistryField(json: unknown, path = 'oracle asset'): { coinType: string; baseToken: number } {
  const { name, value } = field(json, path);
  return { coinType: asString(name, `${path}.name`), baseToken: asSafeInt(value.base_token_id, `${path}.value.base_token_id`) };
}

/** One entry of the leverage app's markets table, `{ name: { lending_market, emode_group }, value: bool }`. */
export function parseCurrentLeverageMarketField(json: unknown, path = 'leverage market'): { marketId: string; groupId: number; open: boolean } {
  const entry = asObject(json, path);
  const name = asObject(entry.name, `${path}.name`);
  return {
    marketId: asString(name.lending_market, `${path}.name.lending_market`),
    groupId: asSafeInt(name.emode_group, `${path}.name.emode_group`),
    open: asBoolean(entry.value, `${path}.value`),
  };
}
