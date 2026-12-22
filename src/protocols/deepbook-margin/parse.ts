import { canonicalCoinType, typeArguments } from '../../chain/coin-type.ts';
import { asArray, asBigInt, asBoolean, asObject, asSafeInt, asString } from '../../chain/json.ts';
import { DEEPBOOK_FLOAT } from './constants.ts';
import type { DeepbookPairRaw, DeepbookPoolRaw, DeepbookPriceRaw } from './reserve.ts';

/** Parsers for the JSON of DeepBook Margin's and Pyth's objects as the node renders them. */

const ratio = (value: unknown, path: string) => asSafeInt(value, path) / DEEPBOOK_FLOAT;

export function parseDeepbookPool(json: unknown, type: string, path = 'margin_pool'): DeepbookPoolRaw {
  const pool = asObject(json, path);
  const state = asObject(pool.state, `${path}.state`);
  const config = asObject(pool.config, `${path}.config`);
  const poolConfig = asObject(config.margin_pool_config, `${path}.config.margin_pool_config`);
  const rates = asObject(config.interest_config, `${path}.config.interest_config`);
  const limiter = asObject(pool.rate_limiter, `${path}.rate_limiter`);
  const fees = asObject(pool.protocol_fees, `${path}.protocol_fees`);
  const positions = asObject(asObject(pool.positions, `${path}.positions`).positions, `${path}.positions.positions`);
  const coinType = typeArguments(type)[0];
  if (coinType === undefined) throw new Error(`${path}: no coin in ${type}`);
  return {
    id: asString(pool.id, `${path}.id`),
    coinType: canonicalCoinType(coinType),
    vault: asBigInt(pool.vault, `${path}.vault`),
    totalSupply: asBigInt(state.total_supply, `${path}.state.total_supply`),
    totalBorrow: asBigInt(state.total_borrow, `${path}.state.total_borrow`),
    supplyShares: asBigInt(state.supply_shares, `${path}.state.supply_shares`),
    borrowShares: asBigInt(state.borrow_shares, `${path}.state.borrow_shares`),
    lastUpdateMs: asSafeInt(state.last_update_timestamp, `${path}.state.last_update_timestamp`),
    supplyCap: asBigInt(poolConfig.supply_cap, `${path}.supply_cap`),
    maxUtilization: ratio(poolConfig.max_utilization_rate, `${path}.max_utilization_rate`),
    spread: ratio(poolConfig.protocol_spread, `${path}.protocol_spread`),
    rates: {
      base: ratio(rates.base_rate, `${path}.base_rate`),
      baseSlope: ratio(rates.base_slope, `${path}.base_slope`),
      optimal: ratio(rates.optimal_utilization, `${path}.optimal_utilization`),
      excessSlope: ratio(rates.excess_slope, `${path}.excess_slope`),
    },
    withdrawLimit: {
      available: asBigInt(limiter.available, `${path}.rate_limiter.available`),
      capacity: asBigInt(limiter.capacity, `${path}.rate_limiter.capacity`),
      refillPerMs: asBigInt(limiter.refill_rate_per_ms, `${path}.rate_limiter.refill_rate_per_ms`),
      lastUpdateMs: asSafeInt(limiter.last_updated_ms, `${path}.rate_limiter.last_updated_ms`),
      enabled: asBoolean(limiter.enabled, `${path}.rate_limiter.enabled`),
    },
    feesHeld: asBigInt(fees.protocol_fees, `${path}.protocol_fees.protocol_fees`) + asBigInt(fees.maintainer_fees, `${path}.protocol_fees.maintainer_fees`),
    suppliers: asSafeInt(positions.size, `${path}.positions.size`),
  };
}

/** An entry `{ name: DeepBook pool id, value: PoolConfig }` of the registry's `pool_registry`. */
export function parseDeepbookPair(json: unknown, path = 'pool_config'): DeepbookPairRaw {
  const entry = asObject(json, path);
  const config = asObject(entry.value, `${path}.value`);
  const risk = asObject(config.risk_ratios, `${path}.value.risk_ratios`);
  return {
    deepbookPoolId: asString(entry.name, `${path}.name`),
    baseMarginPoolId: asString(config.base_margin_pool_id, `${path}.base_margin_pool_id`),
    quoteMarginPoolId: asString(config.quote_margin_pool_id, `${path}.quote_margin_pool_id`),
    minBorrowRiskRatio: ratio(risk.min_borrow_risk_ratio, `${path}.min_borrow_risk_ratio`),
    liquidationRiskRatio: ratio(risk.liquidation_risk_ratio, `${path}.liquidation_risk_ratio`),
    userLiquidationReward: ratio(config.user_liquidation_reward, `${path}.user_liquidation_reward`),
    poolLiquidationReward: ratio(config.pool_liquidation_reward, `${path}.pool_liquidation_reward`),
    enabled: asBoolean(config.enabled, `${path}.enabled`),
  };
}

/** The Pyth feed of each coin: `ConfigKey<PythConfig>` attached to the registry, as base64 feed ids. */
export function parseDeepbookFeeds(fieldJson: unknown, path = 'pyth_config'): Map<string, string> {
  const config = asObject(asObject(fieldJson, path).value, `${path}.value`);
  const feeds = new Map<string, string>();
  asArray(asObject(config.currencies, `${path}.currencies`).contents, `${path}.currencies.contents`).forEach((entry, i) => {
    const item = asObject(entry, `${path}.currencies[${i}]`);
    const data = asObject(item.value, `${path}.currencies[${i}].value`);
    feeds.set(canonicalCoinType(asString(item.key, `${path}.currencies[${i}].key`)), asString(data.price_feed_id, `${path}.currencies[${i}].price_feed_id`));
  });
  return feeds;
}

/** A Pyth `PriceInfoObject`: its price and smoothed price in dollars, and when it was published. */
export function parsePythPrice(json: unknown, path = 'price_info'): DeepbookPriceRaw {
  const feed = asObject(asObject(asObject(json, path).price_info, `${path}.price_info`).price_feed, `${path}.price_feed`);
  const value = (key: string) => {
    const price = asObject(feed[key], `${path}.${key}`);
    const signed = (v: unknown, p: string) => {
      const object = asObject(v, p);
      const magnitude = Number(asBigInt(object.magnitude, `${p}.magnitude`));
      return asBoolean(object.negative, `${p}.negative`) ? -magnitude : magnitude;
    };
    return {
      value: signed(price.price, `${path}.${key}.price`) * 10 ** signed(price.expo, `${path}.${key}.expo`),
      timestampMs: asSafeInt(price.timestamp, `${path}.${key}.timestamp`) * 1000,
    };
  };
  const spot = value('price');
  return { usd: spot.value, emaUsd: value('ema_price').value, timestampMs: spot.timestampMs };
}
