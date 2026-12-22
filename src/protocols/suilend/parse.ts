import { asArray, asBigInt, asBoolean, asBytes, asObject, asSafeInt, asString } from '../../chain/json.ts';
import type {
  SuilendMarketInfoRaw,
  SuilendPoolRewardRaw,
  SuilendReserveConfigRaw,
  SuilendReserveRaw,
  SuilendRewardManagerRaw,
} from './reserve.ts';

/** Reserves of a `LendingMarket` object as rendered to JSON by the node. */
export function parseSuilendMarketReserves(marketJson: unknown): SuilendReserveRaw[] {
  const market = asObject(marketJson, 'market');
  return asArray(market.reserves, 'market.reserves').map((reserve, i) =>
    parseSuilendReserve(reserve, `market.reserves[${i}]`),
  );
}

/** Market-wide fields of a `LendingMarket` object: position count, outflow limiter, bad debt. */
export function parseSuilendMarketInfo(marketJson: unknown): SuilendMarketInfoRaw {
  const market = asObject(marketJson, 'market');
  const limiter = asObject(market.rate_limiter, 'market.rate_limiter');
  const config = asObject(limiter.config, 'market.rate_limiter.config');
  return {
    obligationCount: asSafeInt(asObject(market.obligations, 'market.obligations').size, 'market.obligations.size'),
    badDebtUsd: decimal(market.bad_debt_usd, 'market.bad_debt_usd'),
    rateLimiter: {
      maxOutflowUsd: asBigInt(config.max_outflow, 'market.rate_limiter.config.max_outflow'),
      windowDurationS: asSafeInt(config.window_duration, 'market.rate_limiter.config.window_duration'),
      prevQty: decimal(limiter.prev_qty, 'market.rate_limiter.prev_qty'),
      curQty: decimal(limiter.cur_qty, 'market.rate_limiter.cur_qty'),
      windowStartS: asSafeInt(limiter.window_start, 'market.rate_limiter.window_start'),
    },
  };
}

export function parseSuilendReserve(reserveJson: unknown, path = 'reserve'): SuilendReserveRaw {
  const reserve = asObject(reserveJson, path);
  // `config` is a Move `Cell<ReserveConfig>`: { element: Option<ReserveConfig> }.
  const cell = asObject(reserve.config, `${path}.config`);
  return {
    coinType: asString(reserve.coin_type, `${path}.coin_type`),
    mintDecimals: asSafeInt(reserve.mint_decimals, `${path}.mint_decimals`),
    price: decimal(reserve.price, `${path}.price`),
    priceIdentifier: Buffer.from(asBytes(asObject(reserve.price_identifier, `${path}.price_identifier`).bytes, `${path}.price_identifier.bytes`)).toString('hex'),
    smoothedPrice: decimal(reserve.smoothed_price, `${path}.smoothed_price`),
    priceLastUpdateTimestampS: asSafeInt(
      reserve.price_last_update_timestamp_s,
      `${path}.price_last_update_timestamp_s`,
    ),
    availableAmount: asBigInt(reserve.available_amount, `${path}.available_amount`),
    ctokenSupply: asBigInt(reserve.ctoken_supply, `${path}.ctoken_supply`),
    borrowedAmount: decimal(reserve.borrowed_amount, `${path}.borrowed_amount`),
    cumulativeBorrowRate: decimal(reserve.cumulative_borrow_rate, `${path}.cumulative_borrow_rate`),
    unclaimedSpreadFees: decimal(reserve.unclaimed_spread_fees, `${path}.unclaimed_spread_fees`),
    interestLastUpdateTimestampS: asSafeInt(
      reserve.interest_last_update_timestamp_s,
      `${path}.interest_last_update_timestamp_s`,
    ),
    config: parseConfig(cell.element, `${path}.config.element`),
    depositRewards: parseRewardManager(
      reserve.deposits_pool_reward_manager,
      `${path}.deposits_pool_reward_manager`,
    ),
    borrowRewards: parseRewardManager(
      reserve.borrows_pool_reward_manager,
      `${path}.borrows_pool_reward_manager`,
    ),
  };
}

function parseConfig(configJson: unknown, path: string): SuilendReserveConfigRaw {
  const config = asObject(configJson, path);
  const big = (key: string) => asBigInt(config[key], `${path}.${key}`);
  return {
    openLtvPct: asSafeInt(config.open_ltv_pct, `${path}.open_ltv_pct`),
    closeLtvPct: asSafeInt(config.close_ltv_pct, `${path}.close_ltv_pct`),
    borrowWeightBps: big('borrow_weight_bps'),
    depositLimit: big('deposit_limit'),
    borrowLimit: big('borrow_limit'),
    liquidationBonusBps: big('liquidation_bonus_bps'),
    protocolLiquidationFeeBps: big('protocol_liquidation_fee_bps'),
    depositLimitUsd: big('deposit_limit_usd'),
    borrowLimitUsd: big('borrow_limit_usd'),
    interestRateUtils: asBytes(config.interest_rate_utils, `${path}.interest_rate_utils`),
    interestRateAprs: asArray(config.interest_rate_aprs, `${path}.interest_rate_aprs`).map((apr, i) =>
      asBigInt(apr, `${path}.interest_rate_aprs[${i}]`),
    ),
    borrowFeeBps: big('borrow_fee_bps'),
    spreadFeeBps: big('spread_fee_bps'),
    isolated: asBoolean(config.isolated, `${path}.isolated`),
  };
}

function parseRewardManager(managerJson: unknown, path: string): SuilendRewardManagerRaw {
  const manager = asObject(managerJson, path);
  const poolRewards: SuilendPoolRewardRaw[] = [];
  // `pool_rewards` is `vector<Option<PoolReward>>`; closed slots are rendered as null.
  asArray(manager.pool_rewards, `${path}.pool_rewards`).forEach((slot, i) => {
    if (slot === null) return;
    const slotPath = `${path}.pool_rewards[${i}]`;
    const reward = asObject(slot, slotPath);
    poolRewards.push({
      coinType: asString(reward.coin_type, `${slotPath}.coin_type`),
      startTimeMs: asSafeInt(reward.start_time_ms, `${slotPath}.start_time_ms`),
      endTimeMs: asSafeInt(reward.end_time_ms, `${slotPath}.end_time_ms`),
      totalRewards: asBigInt(reward.total_rewards, `${slotPath}.total_rewards`),
    });
  });
  return { totalShares: asBigInt(manager.total_shares, `${path}.total_shares`), poolRewards };
}

/** Move `Decimal { value: u256 }`. */
function decimal(value: unknown, path: string): bigint {
  return asBigInt(asObject(value, path).value, `${path}.value`);
}
