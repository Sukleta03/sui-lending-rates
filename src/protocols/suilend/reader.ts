import type { SuiGrpcClient } from '../../chain/client.ts';
import { describeError } from '../../chain/errors.ts';
import { asObject, asString } from '../../chain/json.ts';
import { readJsonObjects } from '../../chain/objects.ts';
import type { ProtocolRead } from '../../model.ts';
import { SUILEND_REGISTRY_ID } from './constants.ts';
import { parseSuilendMarketInfo, parseSuilendMarketReserves } from './parse.ts';
import { parseRegistryEntry } from './registry.ts';
import {
  suilendEmissionsAt,
  suilendMarketSnapshots,
  suilendSnapshots,
  type SuilendMarketRaw,
  type SuilendMarketRef,
} from './reserve.ts';

/** Every lending market listed in the Suilend registry. */
async function listSuilendMarkets(client: SuiGrpcClient): Promise<SuilendMarketRef[]> {
  const { object } = await client.getObject({ objectId: SUILEND_REGISTRY_ID, include: { json: true } });
  const registry = asObject(object.json, 'registry');
  const tableId = asString(asObject(registry.lending_markets, 'registry.lending_markets').id, 'registry.lending_markets.id');

  const markets: SuilendMarketRef[] = [];
  let cursor: string | null = null;
  do {
    const page = await registryPage(client, tableId, cursor);
    for (const field of page.dynamicFields) {
      markets.push(parseRegistryEntry(field.name.bcs, field.value.bcs));
    }
    cursor = page.hasNextPage ? page.cursor : null;
  } while (cursor !== null);
  return markets;
}

function registryPage(client: SuiGrpcClient, parentId: string, cursor: string | null) {
  return client.listDynamicFields({ parentId, cursor, include: { value: true } });
}

/**
 * Reads every reserve of every Suilend market. Reserves are stored inline in their market
 * object, so the whole protocol is one registry listing plus batched object reads; markets are
 * large objects, so the batches keep each request bounded as the registry grows.
 */
export async function readSuilend(client: SuiGrpcClient, nowMs: number = Date.now()): Promise<ProtocolRead> {
  const markets = await listSuilendMarkets(client);
  const jsons = await readJsonObjects(client, markets.map((market) => market.id));

  const problems: string[] = [];
  const parsed: SuilendMarketRaw[] = [];
  markets.forEach((market, i) => {
    const json = jsons[i];
    try {
      if (json instanceof Error) throw json;
      parsed.push({
        market,
        reserves: parseSuilendMarketReserves(json),
        info: parseSuilendMarketInfo(json),
      });
    } catch (error) {
      problems.push(`suilend market ${market.label} (${market.id}): ${describeError(error)}`);
    }
  });
  const { reserves, problems: unmapped } = suilendSnapshots(parsed, nowMs);
  problems.push(...unmapped);
  // Only markets paying rewards now: a market object is large, and a line not paying today
  // counts nothing whatever its past.
  const rewarded = new Set(
    reserves.filter((reserve) => reserve.supplyRewards.length + reserve.borrowRewards.length > 0).map((reserve) => reserve.marketId),
  );
  return {
    reserves,
    markets: suilendMarketSnapshots(parsed, nowMs),
    problems,
    rewardHistory: {
      protocol: 'suilend',
      objectIds: [...rewarded],
      keysPerRequest: 5,
      emissionsAt: (objects, atMs) =>
        suilendEmissionsAt(
          [...objects].map(([marketId, json]) => ({ marketId, reserves: parseSuilendMarketReserves(json) })),
          atMs,
        ),
    },
  };
}
