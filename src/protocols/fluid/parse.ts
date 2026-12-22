import { typeArguments } from '../../chain/coin-type.ts';
import { asBigInt, asBoolean, asBytes, asObject, asSafeInt, asString, type JsonObject } from '../../chain/json.ts';
import type { AttachedField } from '../../chain/objects.ts';
import type { FluidBorrowPositionRaw, FluidLayout, FluidPriceRaw, FluidRateDataRaw, FluidReserveRaw, FluidSupplyPositionRaw, FluidVaultRaw } from './reserve.ts';

/**
 * Parsers for the JSON of Fluid's objects as the node renders them. A timestamp is a struct
 * `{ pos0: seconds }`; a holder of a position is an enum `{ "@variant": "Object", pos0: id }`.
 */

const seconds = (value: unknown, path: string) => asSafeInt(asObject(value, path).pos0, `${path}.pos0`);

function pauses(value: unknown, path: string) {
  const flags = asObject(value, path);
  const flag = (key: string) => asBoolean(flags[key], `${path}.${key}`);
  return { supply: flag('supply'), borrow: flag('borrow'), withdraw: flag('withdraw'), payback: flag('payback') };
}

/** The coin a generic object is about: its only (or `index`-th) type argument. */
function typeArgument(type: string, index: number, path: string): string {
  const argument = typeArguments(type)[index];
  if (argument === undefined) throw new Error(`${path}: no type argument ${index} in ${type}`);
  return argument;
}

export function parseFluidRegistry(json: unknown, id: string, path = 'registry'): FluidLayout {
  const { supply, borrow, withdraw } = pauses(asObject(json, path).pause, `${path}.pause`);
  return { registryId: id, paused: { supply, borrow, withdraw } };
}

/** A `TokenReserve<T>`, without its rate curve and positions (read apart). */
export function parseFluidReserve(json: unknown, type: string, path = 'reserve'): Omit<FluidReserveRaw, 'rateData' | 'supplyPositions' | 'borrowPositions'> & { supplyTableId: string; borrowTableId: string } {
  const object = asObject(json, path);
  const big = (key: string) => asBigInt(object[key], `${path}.${key}`);
  const small = (key: string) => asSafeInt(object[key], `${path}.${key}`);
  return {
    id: asString(object.id, `${path}.id`),
    coinType: typeArgument(type, 0, path),
    cash: big('vault'),
    borrowRate: small('borrow_rate'),
    fee: small('fee'),
    lastUpdateS: seconds(object.last_update_timestamp, `${path}.last_update_timestamp`),
    supplyExchangePrice: big('supply_exchange_price'),
    borrowExchangePrice: big('borrow_exchange_price'),
    supplyWithInterest: big('total_supply_with_interest'),
    supplyInterestFree: big('total_supply_interest_free'),
    borrowWithInterest: big('total_borrow_with_interest'),
    borrowInterestFree: big('total_borrow_interest_free'),
    paused: pauses(object.pause, `${path}.pause`),
    supplyTableId: asString(asObject(object.supply_positions, `${path}.supply_positions`).id, `${path}.supply_positions.id`),
    borrowTableId: asString(asObject(object.borrow_positions, `${path}.borrow_positions`).id, `${path}.borrow_positions.id`),
  };
}

/** The rate curve attached to a reserve under `keys::RateDataKey`; `null` when none is set. */
export function parseFluidRateData(fields: AttachedField[], path = 'rate data'): FluidRateDataRaw | null {
  const found = fields.find((entry) => entry.keyType.endsWith('::keys::RateDataKey'));
  if (found === undefined) return null;
  const value = asObject(asObject(found.json, path).value, `${path}.value`);
  const rate = (key: string) => asSafeInt(value[key], `${path}.value.${key}`);
  if ('kink' in value) {
    return { version: 1, kink: rate('kink'), atZero: rate('rate_at_utilization_zero'), atKink: rate('rate_at_utilization_kink'), atMax: rate('rate_at_utilization_max') };
  }
  return {
    version: 2,
    kink1: rate('kink1'),
    kink2: rate('kink2'),
    atZero: rate('rate_at_utilization_zero'),
    atKink1: rate('rate_at_utilization_kink1'),
    atKink2: rate('rate_at_utilization_kink2'),
    atMax: rate('rate_at_utilization_max'),
  };
}

function positionField(json: unknown, path: string): { holder: string; value: JsonObject; config: JsonObject } {
  const entry = asObject(json, path);
  const holder = asObject(entry.name, `${path}.name`);
  const value = asObject(entry.value, `${path}.value`);
  return { holder: asString(holder.pos0, `${path}.name.pos0`), value, config: asObject(value.config, `${path}.value.config`) };
}

/** One entry of a reserve's supply positions. Mode 1 is an amount with interest. */
export function parseFluidSupplyPosition(json: unknown, path = 'supply position'): FluidSupplyPositionRaw {
  const { holder, value, config } = positionField(json, path);
  const at = (key: string) => `${path}.value.${key}`;
  return {
    holder,
    amount: asBigInt(value.amount, at('amount')),
    withInterest: asSafeInt(config.mode, at('config.mode')) === 1,
    expandPercent: asSafeInt(config.expand_percent, at('config.expand_percent')),
    expandDurationS: seconds(config.expand_duration, at('config.expand_duration')),
    withdrawalLimit: asBigInt(value.withdrawal_limit, at('withdrawal_limit')),
    lastUpdateS: seconds(value.last_update, at('last_update')),
    withdrawPaused: asBoolean(value.paused_withdraw, at('paused_withdraw')),
  };
}

/** One entry of a reserve's borrow positions. */
export function parseFluidBorrowPosition(json: unknown, path = 'borrow position'): FluidBorrowPositionRaw {
  const { holder, value, config } = positionField(json, path);
  const at = (key: string) => `${path}.value.${key}`;
  return {
    holder,
    amount: asBigInt(value.amount, at('amount')),
    withInterest: asSafeInt(config.mode, at('config.mode')) === 1,
    expandPercent: asSafeInt(config.expand_percent, at('config.expand_percent')),
    expandDurationS: seconds(config.expand_duration, at('config.expand_duration')),
    baseDebtCeiling: asBigInt(config.base_debt_ceiling, at('config.base_debt_ceiling')),
    maxDebtCeiling: asBigInt(config.max_debt_ceiling, at('config.max_debt_ceiling')),
    debtCeiling: asBigInt(value.debt_ceiling, at('debt_ceiling')),
    lastUpdateS: seconds(value.last_update, at('last_update')),
    borrowPaused: asBoolean(value.paused_borrow, at('paused_borrow')),
  };
}

/** A `VaultMarket<Collateral, Debt>`. */
export function parseFluidVault(json: unknown, type: string, path = 'vault'): FluidVaultRaw {
  const object = asObject(json, path);
  const risk = asObject(object.risk, `${path}.risk`);
  const share = (key: string) => asSafeInt(risk[key], `${path}.risk.${key}`);
  const offset = (key: string) => {
    const value = asObject(object[key], `${path}.${key}`);
    const magnitude = asSafeInt(value.magnitude, `${path}.${key}.magnitude`);
    return asBoolean(value.negative, `${path}.${key}.negative`) ? -magnitude : magnitude;
  };
  return {
    id: asString(object.id, `${path}.id`),
    vaultId: asString(object.vault_id, `${path}.vault_id`),
    collateralCoinType: typeArgument(type, 0, path),
    debtCoinType: typeArgument(type, 1, path),
    collateralFactor: share('collateral_factor'),
    liquidationThreshold: share('liquidation_threshold'),
    liquidationMaxLimit: share('liquidation_max_limit'),
    liquidationPenalty: share('liquidation_penalty'),
    supplyRateOffset: offset('supply_rate_magnifier'),
    borrowRateOffset: offset('borrow_rate_magnifier'),
    oracleId: asString(object.oracle, `${path}.oracle`),
  };
}

/**
 * A vault's oracle: the feed its main source gives the collateral's price by. Only a RedStone
 * main feed that is not inverted is used; `null` otherwise.
 */
export function parseFluidOracle(json: unknown, path = 'oracle'): { adapterId: string; feed: string } | null {
  const main = asObject(asObject(json, path).main, `${path}.main`);
  const source = asObject(main.source_type, `${path}.main.source_type`);
  if (source['@variant'] !== 'Redstone' || asBoolean(main.invert, `${path}.main.invert`)) return null;
  return { adapterId: asString(source.adapter_id, `${path}.main.source_type.adapter_id`), feed: feedName(main.feed_id, `${path}.main.feed_id`) };
}

/** One entry of a RedStone adapter's prices table. */
export function parseFluidPriceField(json: unknown, path = 'price'): FluidPriceRaw {
  const value = asObject(asObject(json, path).value, `${path}.value`);
  return {
    feed: feedName(value.feed_id, `${path}.value.feed_id`),
    value: asBigInt(value.value, `${path}.value.value`),
    timestampMs: asSafeInt(value.timestamp, `${path}.value.timestamp`),
  };
}

/** A RedStone feed id is the feed's name in ASCII, padded with zero bytes to 32. */
function feedName(value: unknown, path: string): string {
  return String.fromCharCode(...asBytes(value, path)).replace(/\0+$/, '');
}
