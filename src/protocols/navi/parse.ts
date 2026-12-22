import { asBigInt, asBoolean, asObject, asSafeInt, asString, vecMapValues } from '../../chain/json.ts';
import type { NaviEmodePairRaw, NaviEmodeSideRaw, NaviPriceRaw, NaviReserveRaw, NaviRewardRuleRaw } from './reserve.ts';

/** Incentive rule options the aggregator understands. Other options are ignored. */
const SUPPLY_OPTION = 1;
const BORROW_OPTION = 3;

/** One entry of the reserves table: a dynamic field `{ name: asset id, value: ReserveData }`. */
export function parseNaviReserveField(fieldJson: unknown, path = 'reserve'): NaviReserveRaw {
  const reserve = asObject(asObject(fieldJson, path).value, `${path}.value`);
  const at = (key: string) => `${path}.value.${key}`;
  const big = (key: string) => asBigInt(reserve[key], at(key));

  const rateFactors = asObject(reserve.borrow_rate_factors, at('borrow_rate_factors'));
  const rate = (key: string) => asBigInt(rateFactors[key], at(`borrow_rate_factors.${key}`));
  const liquidation = asObject(reserve.liquidation_factors, at('liquidation_factors'));
  const scaled = (key: string) =>
    asBigInt(asObject(reserve[key], at(key)).total_supply, at(`${key}.total_supply`));
  // Each balance keeps a table with one entry per account.
  const accounts = (key: string) =>
    asSafeInt(
      asObject(asObject(reserve[key], at(key)).user_state, at(`${key}.user_state`)).size,
      at(`${key}.user_state.size`),
    );

  return {
    assetId: asSafeInt(reserve.id, at('id')),
    oracleId: asSafeInt(reserve.oracle_id, at('oracle_id')),
    coinType: asString(reserve.coin_type, at('coin_type')),
    isIsolated: asBoolean(reserve.is_isolated, at('is_isolated')),
    supplyCapCeiling: big('supply_cap_ceiling'),
    borrowCapCeiling: big('borrow_cap_ceiling'),
    scaledSupply: scaled('supply_balance'),
    scaledBorrow: scaled('borrow_balance'),
    supplierCount: accounts('supply_balance'),
    borrowerCount: accounts('borrow_balance'),
    supplyIndex: big('current_supply_index'),
    borrowIndex: big('current_borrow_index'),
    currentSupplyRate: big('current_supply_rate'),
    currentBorrowRate: big('current_borrow_rate'),
    lastUpdateTimestampMs: asSafeInt(reserve.last_update_timestamp, at('last_update_timestamp')),
    ltv: big('ltv'),
    liquidationThreshold: asBigInt(liquidation.threshold, at('liquidation_factors.threshold')),
    liquidationBonus: asBigInt(liquidation.bonus, at('liquidation_factors.bonus')),
    liquidationRatio: asBigInt(liquidation.ratio, at('liquidation_factors.ratio')),
    baseRate: rate('base_rate'),
    multiplier: rate('multiplier'),
    jumpRateMultiplier: rate('jump_rate_multiplier'),
    optimalUtilization: rate('optimal_utilization'),
    reserveFactor: rate('reserve_factor'),
  };
}

/** One entry of the e-mode table: `{ name: mode id, value: { assetA, assetB, isActive } }`. */
export function parseNaviEmodePairField(fieldJson: unknown, path = 'emode'): NaviEmodePairRaw {
  const field = asObject(fieldJson, path);
  const pair = asObject(field.value, `${path}.value`);
  const side = (key: string): NaviEmodeSideRaw => {
    const at = `${path}.value.${key}`;
    const asset = asObject(pair[key], at);
    return {
      assetId: asSafeInt(asset.assetId, `${at}.assetId`),
      isCollateral: asBoolean(asset.isCollateral, `${at}.isCollateral`),
      isDebt: asBoolean(asset.isDebt, `${at}.isDebt`),
      ltv: asBigInt(asset.ltv, `${at}.ltv`),
      liquidationThreshold: asBigInt(asset.lt, `${at}.lt`),
      liquidationBonus: asBigInt(asset.liquidation_bonus, `${at}.liquidation_bonus`),
    };
  };
  return {
    modeId: String(asBigInt(field.name, `${path}.name`)),
    active: asBoolean(pair.isActive, `${path}.value.isActive`),
    assetA: side('assetA'),
    assetB: side('assetB'),
  };
}

/** One entry of the oracle price table: `{ name: oracle id, value: Price }`. */
export function parseNaviPriceField(fieldJson: unknown, path = 'price'): NaviPriceRaw {
  const field = asObject(fieldJson, path);
  const price = asObject(field.value, `${path}.value`);
  return {
    oracleId: asSafeInt(field.name, `${path}.name`),
    value: asBigInt(price.value, `${path}.value.value`),
    decimal: asSafeInt(price.decimal, `${path}.value.decimal`),
    timestampMs: asSafeInt(price.timestamp, `${path}.value.timestamp`),
  };
}

/** One entry of the oracle's composite table: `{ name: token's oracle id, value: rate's oracle id }`. */
export function parseNaviCompositeField(fieldJson: unknown, path = 'composite'): { oracleId: number; ratioId: number } {
  const field = asObject(fieldJson, path);
  return { oracleId: asSafeInt(field.name, `${path}.name`), ratioId: asSafeInt(field.value, `${path}.value`) };
}

/** The incentive object: the borrow fee and every supply or borrow reward rule. */
export function parseNaviIncentive(incentiveJson: unknown): {
  borrowFeeBps: bigint;
  rules: NaviRewardRuleRaw[];
  updatedAtMs: number | null;
  payingUpdatedAtMs: number | null;
} {
  const incentive = asObject(incentiveJson, 'incentive');
  const rules: NaviRewardRuleRaw[] = [];
  // The newest settlement of any rule: every deposit, withdrawal, loan or repayment of an asset
  // with rules settles them. `null` when no rule records it.
  let updatedAtMs: number | null = null;
  // The same, over the enabled supply or borrow rules that pay (rate above 0) only: a rule paying
  // nothing on an asset nobody touches goes unsettled for weeks without anything being wrong.
  let payingUpdatedAtMs: number | null = null;

  // `pools` and `rules` are Move `VecMap`s, rendered as { contents: [{ key, value }] }.
  for (const { value: poolJson, path: poolPath } of vecMapValues(incentive.pools, 'incentive.pools')) {
    const pool = asObject(poolJson, poolPath);
    const assetId = asSafeInt(pool.asset, `${poolPath}.asset`);
    for (const { value: ruleJson, path: rulePath } of vecMapValues(pool.rules, `${poolPath}.rules`)) {
      const rule = asObject(ruleJson, rulePath);
      const at = rule.last_update_at === undefined ? null : asSafeInt(rule.last_update_at, `${rulePath}.last_update_at`);
      if (at !== null && (updatedAtMs === null || at > updatedAtMs)) updatedAtMs = at;
      const option = asSafeInt(rule.option, `${rulePath}.option`);
      if (option !== SUPPLY_OPTION && option !== BORROW_OPTION) continue;
      const parsed: NaviRewardRuleRaw = {
        assetId,
        side: option === SUPPLY_OPTION ? 'supply' : 'borrow',
        enabled: asBoolean(rule.enable, `${rulePath}.enable`),
        rewardCoinType: asString(rule.reward_coin_type, `${rulePath}.reward_coin_type`),
        ratePerMs: asBigInt(rule.rate, `${rulePath}.rate`),
      };
      rules.push(parsed);
      const paying = parsed.enabled && parsed.ratePerMs > 0n;
      if (paying && at !== null && (payingUpdatedAtMs === null || at > payingUpdatedAtMs)) payingUpdatedAtMs = at;
    }
  }

  return { borrowFeeBps: asBigInt(incentive.borrow_fee_rate, 'incentive.borrow_fee_rate'), rules, updatedAtMs, payingUpdatedAtMs };
}
