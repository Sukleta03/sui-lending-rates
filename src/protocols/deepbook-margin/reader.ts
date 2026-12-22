import { bcs } from '@mysten/sui/bcs';
import { deriveDynamicFieldID, fromBase64 } from '@mysten/sui/utils';
import type { SuiGrpcClient } from '../../chain/client.ts';
import { coinTypeTail } from '../../chain/coin-type.ts';
import { describeError } from '../../chain/errors.ts';
import { AbsentObjectError, type TypeIndex } from '../../chain/history.ts';
import { asObject, asSafeInt, asString } from '../../chain/json.ts';
import { limitedClient } from '../../chain/limited.ts';
import { parseEach, readAttached, readJsonObjects, readTable } from '../../chain/objects.ts';
import type { CoinDecimals, MarketSnapshot, ProtocolRead, ReserveSnapshot } from '../../model.ts';
import { DEEPBOOK_MAIN_MARKET_LABEL, DEEPBOOK_MARGIN_REGISTRY_ID, PYTH_PACKAGE } from './constants.ts';
import { pythStateId } from './discovery.ts';
import { parseDeepbookFeeds, parseDeepbookPair, parseDeepbookPool, parsePythPrice } from './parse.ts';
import {
  deepbookPairModes,
  deepbookPoolUnusable,
  deepbookReserveToSnapshot,
  type DeepbookPoolRaw,
  type DeepbookPriceRaw,
} from './reserve.ts';

const CONCURRENCY = 4;
const PRICE_IDENTIFIER = bcs.struct('PriceIdentifier', { bytes: bcs.vector(bcs.u8()) });

/**
 * Reads DeepBook Margin from its registry: every margin pool, the terms of every DeepBook pool
 * open to margin, and the Pyth prices the protocol values positions at.
 */
export async function readDeepbookMargin(node: SuiGrpcClient, nowMs: number, decimals: CoinDecimals, index: TypeIndex): Promise<ProtocolRead> {
  const client = limitedClient(node, CONCURRENCY);
  const problems: string[] = [];
  const [registryJson] = await readJsonObjects(client, [DEEPBOOK_MARGIN_REGISTRY_ID]);
  // A day of the history before DeepBook Margin came to Sui: it had nothing listed.
  if (registryJson instanceof AbsentObjectError) return { reserves: [], pairModes: [], problems: [`deepbook-margin: no registry yet (${registryJson.message})`] };
  if (registryJson instanceof Error) throw registryJson;
  const innerHolder = asString(asObject(asObject(registryJson, 'registry').inner, 'registry.inner').id, 'registry.inner.id');
  const [registryFields, innerFields] = await readAttached(client, [DEEPBOOK_MARGIN_REGISTRY_ID, innerHolder]);

  const pythField = registryFields!.find((field) => field.keyType.endsWith('::oracle::PythConfig>'));
  if (pythField === undefined) throw new Error('deepbook-margin: registry has no Pyth config');
  const feeds = parseDeepbookFeeds(pythField.json);
  if (innerFields!.length !== 1) throw new Error(`deepbook-margin: expected one inner state, found ${innerFields!.length}`);
  const inner = asObject(asObject(innerFields![0]!.json, 'inner').value, 'inner.value');
  const tableId = (key: string) => asString(asObject(inner[key], `inner.${key}`).id, `inner.${key}.id`);

  const [poolEntries, pairEntries] = await Promise.all([readTable(client, tableId('margin_pools')), readTable(client, tableId('pool_registry'))]);
  const poolIds = parseEach(poolEntries, (entry) => asString(asObject(entry, 'margin_pools entry').value, 'margin_pools entry.value'), 'deepbook-margin pool entry', problems);
  const pairs = parseEach(pairEntries, (entry) => parseDeepbookPair(entry), 'deepbook-margin pool config', problems);

  const pools: DeepbookPoolRaw[] = [];
  const { objects } = await client.getObjects({ objectIds: poolIds, include: { json: true } });
  objects.forEach((object, i) => {
    try {
      if (object === undefined || object instanceof Error) throw object ?? new Error('not returned');
      pools.push(parseDeepbookPool(object.json, object.type));
    } catch (error) {
      problems.push(`deepbook-margin pool ${poolIds[i]}: ${describeError(error)}`);
    }
  });

  const prices = await readPrices(client, index, nowMs, pools, feeds, problems);
  const coinDecimals = await decimals(pools.map((pool) => pool.coinType));
  const reserves: ReserveSnapshot[] = [];
  for (const pool of pools) {
    const poolDecimals = coinDecimals.get(pool.coinType);
    if (poolDecimals === undefined) {
      problems.push(`deepbook-margin ${coinTypeTail(pool.coinType)}: coin decimals unknown`);
      continue;
    }
    if (!prices.has(pool.coinType) && !deepbookPoolUnusable(pool, feeds, pairs)) problems.push(`deepbook-margin ${coinTypeTail(pool.coinType)}: no Pyth price`);
    reserves.push(deepbookReserveToSnapshot(pool, DEEPBOOK_MARGIN_REGISTRY_ID, { nowMs, decimals: poolDecimals, price: prices.get(pool.coinType) }));
  }
  const markets: MarketSnapshot[] = [
    {
      protocol: 'deepbook-margin',
      marketId: DEEPBOOK_MARGIN_REGISTRY_ID,
      marketLabel: DEEPBOOK_MAIN_MARKET_LABEL,
      accountCount: asSafeInt(asObject(inner.margin_managers, 'inner.margin_managers').size, 'inner.margin_managers.size'),
      outflowLimitUsd: null,
      outflowUsedUsd: null,
      outflowWindowSeconds: null,
      badDebtUsd: null,
    },
  ];
  return { reserves, markets, pairModes: deepbookPairModes(pairs, pools, DEEPBOOK_MARGIN_REGISTRY_ID), problems };
}

/**
 * Each pool coin's Pyth price: the feed the registry names for it, looked up in Pyth's
 * `price_info` table (feed id to the object holding the price).
 */
async function readPrices(
  client: SuiGrpcClient,
  index: TypeIndex,
  nowMs: number,
  pools: DeepbookPoolRaw[],
  feeds: Map<string, string>,
  problems: string[],
): Promise<Map<string, DeepbookPriceRaw>> {
  const prices = new Map<string, DeepbookPriceRaw>();
  try {
    const [pythFields] = await readAttached(client, [await pythStateId(index, nowMs, problems)]);
    const table = pythFields!.find((field) => {
      const name = (field.json as { name?: { name?: unknown } }).name?.name;
      return typeof name === 'string' && Buffer.from(fromBase64(name)).toString() === 'price_info';
    });
    if (table === undefined) throw new Error('Pyth state has no price_info table');
    const tableId = asString(asObject(table.json, 'price_info').value, 'price_info.value');
    const priced = pools.filter((pool) => feeds.has(pool.coinType));
    const keyType = `${PYTH_PACKAGE}::price_identifier::PriceIdentifier`;
    const entries = await readJsonObjects(
      client,
      priced.map((pool) => deriveDynamicFieldID(tableId, keyType, PRICE_IDENTIFIER.serialize({ bytes: fromBase64(feeds.get(pool.coinType)!) }).toBytes())),
    );
    const objectIds = entries.map((entry, i) => (entry instanceof Error ? entry : asString(asObject(entry, `price_info[${i}]`).value, `price_info[${i}].value`)));
    const found = objectIds.filter((id): id is string => typeof id === 'string');
    const objects = await readJsonObjects(client, found);
    let next = 0;
    priced.forEach((pool, i) => {
      const id = objectIds[i];
      if (id instanceof Error) {
        problems.push(`deepbook-margin ${coinTypeTail(pool.coinType)} price feed: ${describeError(id)}`);
        return;
      }
      const json = objects[next++];
      try {
        if (json instanceof Error) throw json;
        prices.set(pool.coinType, parsePythPrice(json));
      } catch (error) {
        problems.push(`deepbook-margin ${coinTypeTail(pool.coinType)} price: ${describeError(error)}`);
      }
    });
  } catch (error) {
    problems.push(`deepbook-margin prices: ${describeError(error)}`);
  }
  return prices;
}
