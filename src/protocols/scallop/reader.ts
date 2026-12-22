import type { SuiGrpcClient } from '../../chain/client.ts';
import { describeError } from '../../chain/errors.ts';
import type { TypeIndex } from '../../chain/history.ts';
import { canonicalCoinType } from '../../chain/coin-type.ts';
import { asObject, asString } from '../../chain/json.ts';
import { listFieldIds, listFields, parseEach, readJsonObjects } from '../../chain/objects.ts';
import type { CoinDecimals, ProtocolRead, ReserveSnapshot } from '../../model.ts';
import { scallopPriceSources } from '../price-sources.ts';
import {
  SCALLOP_INCENTIVE_CONFIG_ID,
  SCALLOP_INCENTIVE_POOLS_ID,
  SCALLOP_MARKET_ID,
  SCALLOP_X_ORACLE_ID,
} from './constants.ts';
import { discoverScallop, type ScallopDiscovery } from './discovery.ts';
import { assembleScallopAssets, parseScallopPriceField, type ScallopTablesJson } from './parse.ts';
import { scallopSnapshots, type ScallopPriceRaw } from './reserve.ts';
import {
  assembleScallopRewards,
  scallopIncentivePointFieldIds,
  scallopIncentivePoolsIndex,
  scallopTypeNameFieldId,
  type ScallopRewardsJson,
} from './rewards-parse.ts';
import { scallopEmissionsAt, withScallopRewards, type ScallopRewardsLayout } from './rewards.ts';

/** Per-coin settings Scallop attaches to the market object, by the name of their key struct. */
const MARKET_FIELD_KEYS = {
  supplyLimits: 'SupplyLimitKey',
  borrowLimits: 'BorrowLimitKey',
  borrowFees: 'BorrowFeeKey',
  isolated: 'IsolatedAssetKey',
} as const;

/**
 * Reads every Scallop coin: the market and oracle objects, then the per-coin tables they point
 * to and the per-coin fields attached to the market. Unreadable entries are reported and skipped.
 */
export async function readScallop(
  client: SuiGrpcClient,
  nowMs: number,
  decimals: CoinDecimals,
  index: TypeIndex,
): Promise<ProtocolRead> {
  const rewardsRead = discoverScallop(index, nowMs).then(async ({ discovery, problems }) => {
    if (discovery === null) return { json: null, layout: null, discovery, problems };
    const read = await readScallopRewardsJson(client, discovery.spools);
    return { ...read, discovery, problems: [...problems, ...read.problems] };
  });
  const [marketJson, oracleJson] = await readJsonObjects(client, [SCALLOP_MARKET_ID, SCALLOP_X_ORACLE_ID]);
  if (marketJson instanceof Error) throw marketJson;
  if (oracleJson instanceof Error) throw oracleJson;

  const market = asObject(marketJson, 'market');
  const vault = asObject(market.vault, 'market.vault');
  const activeStates = asObject(market.asset_active_states, 'market.asset_active_states');
  const tableIds = {
    balanceSheets: witTableId(vault.balance_sheets, 'market.vault.balance_sheets'),
    borrowDynamics: witTableId(market.borrow_dynamics, 'market.borrow_dynamics'),
    interestModels: witTableId(market.interest_models, 'market.interest_models'),
    riskModels: witTableId(market.risk_models, 'market.risk_models'),
    lendingActive: witTableId(activeStates.base, 'market.asset_active_states.base'),
    collateralActive: witTableId(activeStates.collateral, 'market.asset_active_states.collateral'),
    collateralStats: witTableId(market.collateral_stats, 'market.collateral_stats'),
    limiters: witTableId(market.limiters, 'market.limiters'),
    flashLoanFees: witTableId(vault.flash_loan_fees, 'market.vault.flash_loan_fees'),
  };
  const pricesTableId = asString(asObject(asObject(oracleJson, 'oracle').prices, 'oracle.prices').id, 'oracle.prices.id');

  const problems: string[] = [];
  const entries = async (ids: Promise<string[]> | string[], what: string): Promise<unknown[]> =>
    parseEach(await readJsonObjects(client, await ids), (json) => json, `scallop ${what}`, problems);

  const marketFields = await listFields(client, SCALLOP_MARKET_ID);
  const attached = (keyName: string) =>
    marketFields.filter((field) => field.keyType.endsWith(`::market_dynamic_keys::${keyName}`)).map((field) => field.fieldId);

  const names = Object.keys(tableIds) as Array<keyof typeof tableIds>;
  const settings = Object.keys(MARKET_FIELD_KEYS) as Array<keyof typeof MARKET_FIELD_KEYS>;
  const [tableEntries, settingEntries, priceEntries] = await Promise.all([
    Promise.all(names.map((name) => entries(listFieldIds(client, tableIds[name]), name))),
    Promise.all(settings.map((name) => entries(attached(MARKET_FIELD_KEYS[name]), name))),
    entries(listFieldIds(client, pricesTableId), 'price'),
  ]);
  const tables = Object.fromEntries([
    ...names.map((name, i) => [name, tableEntries[i]!]),
    ...settings.map((name, i) => [name, settingEntries[i]!]),
  ]) as unknown as ScallopTablesJson;

  const assembled = assembleScallopAssets(tables);
  problems.push(...assembled.problems);

  const prices: ScallopPriceRaw[] = [];
  for (const entry of priceEntries) {
    try {
      prices.push(parseScallopPriceField(entry));
    } catch (error) {
      problems.push(`scallop ${describeError(error)}`);
    }
  }

  const coinDecimals = await decimals(assembled.assets.map((asset) => canonicalCoinType(asset.coinType)));
  const read = scallopSnapshots({ marketId: SCALLOP_MARKET_ID, assets: assembled.assets, prices }, coinDecimals, nowMs);
  problems.push(...read.problems);

  // Rewards come last and on their own: a program that cannot be read leaves the rates intact.
  const rewardsJson = await rewardsRead;
  problems.push(...rewardsJson.problems);
  if (rewardsJson.json === null || rewardsJson.discovery === null || rewardsJson.layout === null) {
    return { reserves: read.reserves, problems, priceSources: () => setPriceSources(client, nowMs, read.reserves) };
  }
  const rewards = assembleScallopRewards(rewardsJson.json);
  const rewarded = withScallopRewards(read.reserves, rewards.rewards, coinDecimals, nowMs, rewardsJson.discovery.sCoinUnderlying);
  const layout = rewardsJson.layout;
  return {
    reserves: rewarded.reserves,
    priceSources: () => setPriceSources(client, nowMs, rewarded.reserves),
    problems: [...problems, ...rewards.problems, ...rewarded.problems],
    rewardHistory: {
      protocol: 'scallop',
      objectIds: [
        ...layout.spools.flatMap((spool) => [spool.spoolId, spool.rewardsPoolId]),
        ...layout.points.flatMap((point) => [point.entryId, ...(point.poolEntryId === undefined ? [] : [point.poolEntryId])]),
        ...(layout.configId === undefined ? [] : [layout.configId]),
      ],
      emissionsAt: (objects, atMs) => scallopEmissionsAt(layout, objects, atMs),
    },
  };
}

async function setPriceSources(client: SuiGrpcClient, nowMs: number, reserves: ReserveSnapshot[]): Promise<string[]> {
  const { sources, problems } = await scallopPriceSources(client, nowMs);
  for (const reserve of reserves) {
    const source = sources.get(reserve.coinType);
    if (source !== undefined) reserve.priceSource = source;
  }
  return problems;
}

/**
 * JSON of both reward programs in three batched reads: the incentive pools, config, spools and
 * their rewards pools; then the pool entries; then the pools' per-reward-coin entries. Entry ids
 * are derived from their keys, so no table needs listing. Never throws.
 */
async function readScallopRewardsJson(
  client: SuiGrpcClient,
  found: ScallopDiscovery['spools'],
): Promise<{ json: ScallopRewardsJson | null; layout: ScallopRewardsLayout | null; problems: string[] }> {
  const problems: string[] = [];
  try {
    const spoolIds = found.flatMap((spool) => [spool.spoolId, spool.rewardsPoolId]);
    const { objects } = await client.getObjects({
      objectIds: [SCALLOP_INCENTIVE_POOLS_ID, SCALLOP_INCENTIVE_CONFIG_ID, ...spoolIds],
      include: { json: true },
    });
    const [poolsObject, configObject] = [objects[0], objects[1]];
    if (poolsObject === undefined || poolsObject instanceof Error || poolsObject.json == null) {
      throw new Error(`incentive pools ${SCALLOP_INCENTIVE_POOLS_ID} unreadable`);
    }
    if (configObject === undefined || configObject instanceof Error || configObject.json == null) {
      throw new Error(`incentive config ${SCALLOP_INCENTIVE_CONFIG_ID} unreadable`);
    }

    const spools: ScallopRewardsJson['spools'] = [];
    found.forEach(({ spoolId, rewardsPoolId }, i) => {
      const spool = objects[2 + 2 * i];
      const rewardsPool = objects[3 + 2 * i];
      if (spool === undefined || spool instanceof Error || spool.json == null) {
        problems.push(`scallop spool ${spoolId}: unreadable`);
      } else if (rewardsPool === undefined || rewardsPool instanceof Error || rewardsPool.json == null) {
        problems.push(`scallop spool ${spoolId}: rewards pool ${rewardsPoolId} unreadable`);
      } else {
        spools.push({ spool: spool.json, rewardsPool: rewardsPool.json, rewardsPoolType: rewardsPool.type });
      }
    });

    const readable = async (ids: string[], what: string): Promise<unknown[]> =>
      parseEach(await readJsonObjects(client, ids), (json) => json, `scallop ${what}`, problems);
    const index = scallopIncentivePoolsIndex(poolsObject.json);
    const poolIds = index.coinTypes.map((coinType) => scallopTypeNameFieldId(index.tableId, coinType));
    const incentivePoolEntries = await readable(poolIds, 'incentive pool');
    const points: ScallopRewardsLayout['points'] = [];
    for (const entry of incentivePoolEntries) {
      try {
        const debtCoinType = asString(asObject(asObject(entry, 'incentive_pool').value, 'incentive_pool.value').pool_type, 'pool_type');
        const poolEntryId = asString(asObject(entry, 'incentive_pool').id, 'incentive_pool.id');
        for (const entryId of scallopIncentivePointFieldIds(entry)) points.push({ entryId, debtCoinType, poolEntryId });
      } catch {
        // Reported when the pool itself is assembled.
      }
    }
    const incentivePointEntries = await readable(points.map((point) => point.entryId), 'incentive point');
    return {
      json: { incentiveConfig: configObject.json, incentivePoolEntries, incentivePointEntries, spools },
      layout: { spools: found, points, configId: SCALLOP_INCENTIVE_CONFIG_ID },
      problems,
    };
  } catch (error) {
    problems.push(`scallop rewards: ${describeError(error)}`);
    return { json: null, layout: null, problems };
  }
}

/** Id of the inner table of Scallop's `WitTable` / `AcTable` wrapper. */
function witTableId(wrapperJson: unknown, path: string): string {
  const table = asObject(asObject(wrapperJson, path).table, `${path}.table`);
  return asString(table.id, `${path}.table.id`);
}
