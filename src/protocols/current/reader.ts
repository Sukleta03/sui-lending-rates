import type { SuiGrpcClient } from '../../chain/client.ts';
import { canonicalCoinType } from '../../chain/coin-type.ts';
import { describeError } from '../../chain/errors.ts';
import type { TypeIndex } from '../../chain/history.ts';
import { asObject, asSafeInt, asString } from '../../chain/json.ts';
import { limitedClient } from '../../chain/limited.ts';
import { listFieldIds, parseEach, readAttached, readJsonObjects, readTable } from '../../chain/objects.ts';
import type { CoinDecimals, ProtocolRead } from '../../model.ts';
import { currentPriceSources } from '../price-sources.ts';
import { discoverCurrent } from './discovery.ts';
import {
  parseCurrentAssetAttached,
  parseCurrentAssetField,
  parseCurrentAssetRegistryField,
  parseCurrentBaseTokenField,
  parseCurrentCloseFactor,
  parseCurrentEmodeAttached,
  parseCurrentEmodeRefField,
  parseCurrentGroupBorrowField,
  parseCurrentGroupField,
  parseCurrentLeverageMarketField,
  parseCurrentPriceField,
  parseCurrentReserveField,
  parseCurrentRewardManagerField,
  storageTableId,
} from './parse.ts';
import { CURRENT_SUI_BASE_TOKEN } from './constants.ts';
import {
  currentEmissionsAt,
  currentGroupKey,
  currentMarketSnapshots,
  currentPairModes,
  currentSnapshots,
  priceInDollars,
  type CurrentAssetRaw,
  type CurrentEmodeGroupRaw,
  type CurrentMarketRaw,
  type CurrentMarketRef,
  type CurrentPriceRaw,
  type CurrentRewardManagerRaw,
} from './reserve.ts';

/** Requests in flight at once: a pass walks some hundred small tables and objects. */
const CONCURRENCY = 4;

/**
 * Reads every Current market: the market objects, the tables of reserves, assets, e-mode groups
 * and reward programs inside them, and the oracle's prices. A market that cannot be read is
 * reported and skipped.
 */
export async function readCurrent(
  node: SuiGrpcClient,
  nowMs: number,
  decimals: CoinDecimals,
  index: TypeIndex,
): Promise<ProtocolRead> {
  const client = limitedClient(node, CONCURRENCY);
  const problems: string[] = [];
  const layout = await discoverCurrent(index, nowMs, problems);
  const [oracleJson, ...marketJsons] = await readJsonObjects(client, [layout.oracleId, ...layout.markets.map((market) => market.id)]);
  if (oracleJson instanceof Error) throw oracleJson;

  const [prices, suiPriced, openGroups, ...results] = await Promise.all([
    readPrices(client, oracleJson, problems),
    readSuiPriced(client, layout.oracleId, problems),
    readOpenGroups(client, layout.leverageAppId, problems),
    ...layout.markets.map(async (market, i) => {
      try {
        const json = marketJsons[i];
        if (json instanceof Error || json === undefined) throw json ?? new Error('the node returned nothing');
        return await readMarket(client, market, json, problems);
      } catch (error) {
        problems.push(`current market ${market.label} (${market.id}): ${describeError(error)}`);
        return null;
      }
    }),
  ]);
  priceInDollars(prices, suiPriced, nowMs);
  const markets = results.filter((entry): entry is CurrentMarketRaw => entry !== null);

  const coinTypes = new Set<string>();
  for (const entry of markets) {
    for (const raw of entry.reserves) coinTypes.add(canonicalCoinType(raw.coinType));
    for (const manager of [...entry.depositRewards, ...entry.borrowRewards]) {
      for (const reward of manager.poolRewards) coinTypes.add(canonicalCoinType(reward.coinType));
    }
  }
  const coinDecimals = await decimals([...coinTypes]);
  const context = { nowMs, prices, decimals: coinDecimals, openGroups };
  const snapshots = currentSnapshots(markets, context);
  problems.push(...snapshots.problems);

  // Reward history: the reward tables' entries that pay now, by the field object holding each.
  const rewarded = new Map<string, { marketId: string; side: 'supply' | 'borrow' }>();
  for (const entry of markets) {
    for (const [side, managers] of [['supply', entry.depositRewards], ['borrow', entry.borrowRewards]] as const) {
      for (const manager of managers) {
        if (manager.fieldId !== undefined && currentEmissionsAt([{ marketId: entry.market.id, side, manager }], nowMs).size > 0) {
          rewarded.set(manager.fieldId, { marketId: entry.market.id, side });
        }
      }
    }
  }

  return {
    reserves: snapshots.reserves,
    async priceSources() {
      const { sources, problems: unread } = await currentPriceSources(client, layout.oracleId, nowMs);
      for (const reserve of snapshots.reserves) {
        const source = sources.get(reserve.coinType);
        if (source !== undefined) reserve.priceSource = source;
      }
      return unread;
    },
    markets: currentMarketSnapshots(markets),
    pairModes: currentPairModes(markets, context),
    problems,
    rewardHistory: {
      protocol: 'current',
      objectIds: [...rewarded.keys()],
      emissionsAt: (objects, atMs) =>
        currentEmissionsAt(
          [...objects].map(([fieldId, json]) => ({ ...rewarded.get(fieldId)!, manager: parseCurrentRewardManagerField(json) })),
          atMs,
        ),
    },
  };
}

async function readMarket(client: SuiGrpcClient, market: CurrentMarketRef, json: unknown, problems: string[]): Promise<CurrentMarketRaw> {
  const object = asObject(json, 'market');
  const miner = asObject(object.liquidity_miner, 'market.liquidity_miner');
  const tableOf = (value: unknown, path: string) => asString(asObject(value, path).id, `${path}.id`);
  const label = `current ${market.label}`;

  const [reserveFields, assetFields, groups, depositRewards, borrowRewards, { circuitBreak, closeFactor }] = await Promise.all([
    readTable(client, storageTableId(object.reserves, 'market.reserves')),
    readTable(client, storageTableId(object.assets, 'market.assets')),
    readGroups(client, tableOf(asObject(object.emode_group_registry, 'market.emode_group_registry').groups, 'market.emode_group_registry.groups'), label, problems),
    readRewardManagers(client, tableOf(miner.deposit, 'market.liquidity_miner.deposit'), `${label} supply reward`, problems),
    readRewardManagers(client, tableOf(miner.borrow, 'market.liquidity_miner.borrow'), `${label} borrow reward`, problems),
    readMarketFlags(client, market.id, label, problems),
  ]);

  const reserves = parseEach(reserveFields, (field) => parseCurrentReserveField(field), `${label} reserve`, problems);
  const assetRefs = parseEach(assetFields, (field) => parseCurrentAssetField(field), `${label} asset`, problems);
  const attached = await readAttached(client, assetRefs.map((ref) => ref.assetId));
  const assets: CurrentAssetRaw[] = [];
  assetRefs.forEach((ref, i) => {
    try {
      assets.push({ coinType: ref.coinType, interestModel: ref.interestModel, ...parseCurrentAssetAttached(attached[i]!) });
    } catch (error) {
      problems.push(`${label} asset ${ref.coinType}: ${describeError(error)}`);
    }
  });

  return {
    market,
    reserves,
    assets,
    groups,
    depositRewards,
    borrowRewards,
    obligationCount: asSafeInt(asObject(object.obligations, 'market.obligations').size, 'market.obligations.size'),
    circuitBreak,
    ...(closeFactor === undefined ? {} : { closeFactor }),
  };
}

/** Every e-mode group with each coin's terms and the debt the group owes per coin. */
async function readGroups(client: SuiGrpcClient, tableId: string, label: string, problems: string[]): Promise<CurrentEmodeGroupRaw[]> {
  const refs = parseEach(await readTable(client, tableId), (field) => parseCurrentGroupField(field), `${label} e-mode group`, problems);
  return Promise.all(
    refs.map(async (ref) => {
      const [assetFields, borrowedFields] = await Promise.all([readTable(client, ref.assetsTableId), readTable(client, ref.borrowedTableId)]);
      const at = `${label} e-mode group ${ref.groupId}`;
      const emodes = parseEach(assetFields, (field) => parseCurrentEmodeRefField(field), at, problems);
      const terms = await readAttached(client, emodes.map((emode) => emode.emodeId));
      const assets = emodes.flatMap((emode, i) => {
        try {
          return [parseCurrentEmodeAttached(emode.coinType, terms[i]!)];
        } catch (error) {
          problems.push(`${at} ${emode.coinType}: ${describeError(error)}`);
          return [];
        }
      });
      const borrowed = new Map(
        parseEach(borrowedFields, (field) => parseCurrentGroupBorrowField(field), `${at} debt`, problems).map((entry) => [
          canonicalCoinType(entry.coinType),
          entry.amount,
        ]),
      );
      return { groupId: ref.groupId, baseToken: ref.baseToken, assets, borrowed };
    }),
  );
}

async function readRewardManagers(client: SuiGrpcClient, tableId: string, label: string, problems: string[]): Promise<CurrentRewardManagerRaw[]> {
  const ids = await listFieldIds(client, tableId);
  const fields = await readJsonObjects(client, ids);
  const managers: CurrentRewardManagerRaw[] = [];
  fields.forEach((field, i) => {
    try {
      if (field instanceof Error) throw field;
      managers.push({ ...parseCurrentRewardManagerField(field), fieldId: ids[i]! });
    } catch (error) {
      problems.push(`${label}: ${describeError(error)}`);
    }
  });
  return managers;
}

/**
 * What is attached to the market itself: its emergency stop (`CircuitBreakKey`) and the share of
 * a debt one liquidation may repay (`MarketConfigurationKey`).
 */
async function readMarketFlags(
  client: SuiGrpcClient,
  marketId: string,
  label: string,
  problems: string[],
): Promise<{ circuitBreak: boolean; closeFactor?: bigint }> {
  const [fields] = await readAttached(client, [marketId]);
  const flag = fields!.find((entry) => entry.keyType.endsWith('::market::CircuitBreakKey'));
  const circuitBreak = flag !== undefined && asObject(flag.json, 'circuit break').value === true;
  const config = fields!.find((entry) => entry.keyType.endsWith('::market::MarketConfigurationKey'));
  if (config === undefined) return { circuitBreak };
  try {
    return { circuitBreak, closeFactor: parseCurrentCloseFactor(config.json) };
  } catch (error) {
    problems.push(`${label} close factor: ${describeError(error)}`);
    return { circuitBreak };
  }
}

/**
 * The e-mode groups anyone may use besides the default one, as `currentGroupKey`s: those Current's
 * leverage app opens positions in. The contract lets only holders of a special cap open a position
 * in any other group. When the list cannot be read no group counts as open.
 */
async function readOpenGroups(client: SuiGrpcClient, leverageAppId: string | null, problems: string[]): Promise<Set<string>> {
  try {
    if (leverageAppId === null) throw new Error('the leverage app was not found by type');
    const [app] = await readJsonObjects(client, [leverageAppId]);
    if (app === undefined || app instanceof Error) throw app ?? new Error('the node returned nothing');
    const tableId = asString(asObject(asObject(app, 'leverage app').markets, 'leverage app.markets').id, 'leverage app.markets.id');
    const entries = parseEach(await readTable(client, tableId), (field) => parseCurrentLeverageMarketField(field), 'current leverage market', problems);
    return new Set(entries.filter((entry) => entry.open).map((entry) => currentGroupKey(entry.marketId, entry.groupId)));
  } catch (error) {
    problems.push(`current e-mode groups open to all, none counted: ${describeError(error)}`);
    return new Set();
  }
}

/** Canonical types of the coins the oracle prices in SUI, from its asset registry. */
async function readSuiPriced(client: SuiGrpcClient, oracleId: string, problems: string[]): Promise<Set<string>> {
  try {
    const [fields] = await readAttached(client, [oracleId]);
    const registry = fields!.find((entry) => entry.keyType.endsWith('::x_oracle::AssetRegistryKey'));
    if (registry === undefined) throw new Error('no asset registry on the oracle');
    const value = asObject(asObject(registry.json, 'asset registry').value, 'asset registry.value');
    const tableId = asString(asObject(value.assets, 'asset registry.value.assets').id, 'asset registry.value.assets.id');
    const entries = parseEach(await readTable(client, tableId), (field) => parseCurrentAssetRegistryField(field), 'current oracle asset', problems);
    return new Set(entries.filter((entry) => entry.baseToken === CURRENT_SUI_BASE_TOKEN).map((entry) => canonicalCoinType(entry.coinType)));
  } catch (error) {
    problems.push(`current coins priced in SUI: ${describeError(error)}`);
    return new Set();
  }
}

/** Prices by base token: the oracle keeps one table of coin prices per base token. */
async function readPrices(client: SuiGrpcClient, oracleJson: unknown, problems: string[]): Promise<Map<number, Map<string, CurrentPriceRaw>>> {
  const tableId = asString(asObject(asObject(oracleJson, 'oracle').prices, 'oracle.prices').id, 'oracle.prices.id');
  const bases = parseEach(await readTable(client, tableId), (field) => parseCurrentBaseTokenField(field), 'current oracle base token', problems);
  const prices = new Map<number, Map<string, CurrentPriceRaw>>();
  await Promise.all(
    bases.map(async ({ baseToken, tableId: pricesTableId }) => {
      const entries = parseEach(await readTable(client, pricesTableId), (field) => parseCurrentPriceField(field), 'current price', problems);
      prices.set(baseToken, new Map(entries.map((price) => [canonicalCoinType(price.coinType), price])));
    }),
  );
  return prices;
}
