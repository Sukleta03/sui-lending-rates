import { describeError } from '../../chain/errors.ts';
import { asArray, asBigInt, asBoolean, asObject, asSafeInt, asString } from '../../chain/json.ts';
import type {
  ScallopAssetRaw,
  ScallopInterestModelRaw,
  ScallopLimiterRaw,
  ScallopPriceRaw,
  ScallopRiskModelRaw,
} from './reserve.ts';

/**
 * JSON of the entries of Scallop's per-coin tables and of the per-coin fields attached to the
 * market object. Each entry is a dynamic field `{ id, name, value }`.
 */
export interface ScallopTablesJson {
  balanceSheets: unknown[];
  borrowDynamics: unknown[];
  interestModels: unknown[];
  riskModels: unknown[];
  lendingActive: unknown[];
  collateralActive: unknown[];
  supplyLimits: unknown[];
  borrowLimits: unknown[];
  borrowFees: unknown[];
  isolated: unknown[];
  /** Optional extras: a coin without them is still a full reserve. */
  collateralStats?: unknown[];
  limiters?: unknown[];
  flashLoanFees?: unknown[];
}

/**
 * Joins the per-coin tables into one record per coin. The balance sheet decides which coins
 * exist; a coin without its rate data is reported and skipped, as is any unreadable entry.
 */
export function assembleScallopAssets(tables: ScallopTablesJson): { assets: ScallopAssetRaw[]; problems: string[] } {
  const problems: string[] = [];
  const table = <T>(entries: unknown[], what: string, parse: (value: unknown, path: string) => T): Map<string, T> => {
    const byCoin = new Map<string, T>();
    for (const entry of entries) {
      try {
        const field = asObject(entry, what);
        byCoin.set(coinKey(field.name, `${what}.name`), parse(field.value, `${what}.value`));
      } catch (error) {
        problems.push(`scallop ${describeError(error)}`);
      }
    }
    return byCoin;
  };

  const balanceSheets = table(tables.balanceSheets, 'balance_sheet', parseBalanceSheet);
  const borrowDynamics = table(tables.borrowDynamics, 'borrow_dynamic', parseBorrowDynamic);
  const interestModels = table(tables.interestModels, 'interest_model', parseInterestModel);
  const riskModels = table(tables.riskModels, 'risk_model', parseRiskModel);
  const lendingActive = table(tables.lendingActive, 'base_asset_active', asBoolean);
  const collateralActive = table(tables.collateralActive, 'collateral_active', asBoolean);
  const supplyLimits = table(tables.supplyLimits, 'supply_limit', asBigInt);
  const borrowLimits = table(tables.borrowLimits, 'borrow_limit', asBigInt);
  const borrowFees = table(tables.borrowFees, 'borrow_fee', fixedPoint);
  const isolated = table(tables.isolated, 'isolated_asset', asBoolean);
  const collateral = table(tables.collateralStats ?? [], 'collateral_stat', (json, path) =>
    asBigInt(asObject(json, path).amount, `${path}.amount`),
  );
  const limiters = table(tables.limiters ?? [], 'limiter', parseLimiter);
  const flashLoanFees = table(tables.flashLoanFees ?? [], 'flash_loan_fee', asBigInt);

  const assets: ScallopAssetRaw[] = [];
  for (const [coinType, sheet] of balanceSheets) {
    const dynamic = borrowDynamics.get(coinType);
    const model = interestModels.get(coinType);
    if (dynamic === undefined || model === undefined) {
      problems.push(`scallop ${coinType}: no ${dynamic === undefined ? 'borrow dynamics' : 'interest model'}, reserve skipped`);
      continue;
    }
    assets.push({
      coinType,
      ...sheet,
      ...dynamic,
      model,
      risk: riskModels.get(coinType) ?? null,
      supplyLimit: supplyLimits.get(coinType) ?? null,
      borrowLimit: borrowLimits.get(coinType) ?? null,
      borrowFee: borrowFees.get(coinType) ?? 0n,
      isolated: isolated.get(coinType) ?? false,
      lendingActive: lendingActive.get(coinType) ?? false,
      collateralActive: collateralActive.get(coinType) ?? false,
      collateralAmount: collateral.get(coinType) ?? 0n,
      limiter: limiters.get(coinType) ?? null,
      flashLoanFeeRaw: flashLoanFees.get(coinType) ?? null,
    });
  }
  return { assets, problems };
}

/** One entry of the oracle's price table. */
export function parseScallopPriceField(fieldJson: unknown): ScallopPriceRaw {
  const field = asObject(fieldJson, 'price');
  const value = asObject(field.value, 'price.value');
  return {
    coinType: coinKey(field.name, 'price.name'),
    value: asBigInt(value.value, 'price.value.value'),
    lastUpdatedSecs: asSafeInt(value.last_updated, 'price.value.last_updated'),
  };
}

/**
 * The coin a field belongs to. Tables are keyed by the type name itself; fields attached to
 * the market are keyed by a struct that wraps it.
 */
function coinKey(nameJson: unknown, path: string): string {
  if (typeof nameJson === 'string') return nameJson;
  const name = asObject(nameJson, path);
  return asString(name.type ?? name.name, `${path}.type`);
}

function parseBalanceSheet(
  json: unknown,
  path: string,
): Pick<ScallopAssetRaw, 'cash' | 'debt' | 'revenue' | 'marketCoinSupply'> {
  const sheet = asObject(json, path);
  return {
    cash: asBigInt(sheet.cash, `${path}.cash`),
    debt: asBigInt(sheet.debt, `${path}.debt`),
    revenue: asBigInt(sheet.revenue, `${path}.revenue`),
    marketCoinSupply: asBigInt(sheet.market_coin_supply, `${path}.market_coin_supply`),
  };
}

function parseLimiter(json: unknown, path: string): ScallopLimiterRaw {
  const limiter = asObject(json, path);
  return {
    outflowLimit: asBigInt(limiter.outflow_limit, `${path}.outflow_limit`),
    cycleDurationS: asSafeInt(limiter.outflow_cycle_duration, `${path}.outflow_cycle_duration`),
    segmentDurationS: asSafeInt(limiter.outflow_segment_duration, `${path}.outflow_segment_duration`),
    segments: asArray(limiter.outflow_segments, `${path}.outflow_segments`).map((segmentJson, i) => {
      const at = `${path}.outflow_segments[${i}]`;
      const segment = asObject(segmentJson, at);
      return { index: asSafeInt(segment.index, `${at}.index`), value: asBigInt(segment.value, `${at}.value`) };
    }),
  };
}

function parseBorrowDynamic(
  json: unknown,
  path: string,
): Pick<ScallopAssetRaw, 'storedRatePerSec' | 'storedRateScale' | 'lastUpdatedSecs' | 'borrowIndex'> {
  const dynamic = asObject(json, path);
  return {
    storedRatePerSec: fixedPoint(dynamic.interest_rate, `${path}.interest_rate`),
    storedRateScale: asBigInt(dynamic.interest_rate_scale, `${path}.interest_rate_scale`),
    lastUpdatedSecs: asSafeInt(dynamic.last_updated, `${path}.last_updated`),
    borrowIndex: asBigInt(dynamic.borrow_index, `${path}.borrow_index`),
  };
}

function parseInterestModel(json: unknown, path: string): ScallopInterestModelRaw {
  const model = asObject(json, path);
  const fp = (field: string) => fixedPoint(model[field], `${path}.${field}`);
  return {
    baseRatePerSec: fp('base_borrow_rate_per_sec'),
    midKink: fp('mid_kink'),
    rateOnMidKink: fp('borrow_rate_on_mid_kink'),
    highKink: fp('high_kink'),
    rateOnHighKink: fp('borrow_rate_on_high_kink'),
    maxRate: fp('max_borrow_rate'),
    interestRateScale: asBigInt(model.interest_rate_scale, `${path}.interest_rate_scale`),
    revenueFactor: fp('revenue_factor'),
    borrowWeight: fp('borrow_weight'),
  };
}

function parseRiskModel(json: unknown, path: string): ScallopRiskModelRaw {
  const risk = asObject(json, path);
  const fp = (field: string) => fixedPoint(risk[field], `${path}.${field}`);
  return {
    collateralFactor: fp('collateral_factor'),
    liquidationFactor: fp('liquidation_factor'),
    liquidationRevenueFactor: fp('liquidation_revenue_factor'),
    liquidationDiscount: fp('liquidation_discount'),
    maxCollateralAmount: asBigInt(risk.max_collateral_amount, `${path}.max_collateral_amount`),
  };
}

/** A Move `FixedPoint32`, rendered as `{ value }`. */
function fixedPoint(json: unknown, path: string): bigint {
  return asBigInt(asObject(json, path).value, `${path}.value`);
}
