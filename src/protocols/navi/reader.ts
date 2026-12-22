import type { SuiGrpcClient } from '../../chain/client.ts';
import { describeError } from '../../chain/errors.ts';
import { canonicalCoinType } from '../../chain/coin-type.ts';
import { asBigInt, asObject, asSafeInt, asString } from '../../chain/json.ts';
import { limitedClient } from '../../chain/limited.ts';
import { naviPriceSource, naviPriceSources } from '../price-sources.ts';
import { listFieldIds, listFields, parseEach, readJsonObjects } from '../../chain/objects.ts';
import type { TypeIndex } from '../../chain/history.ts';
import { DAY_MS } from '../../math/time.ts';
import type { CoinDecimals, ProtocolRead, ReserveSnapshot } from '../../model.ts';
import {
  NAVI_INCENTIVE_V3_ID,
  NAVI_MAIN_MARKET_LABEL,
  NAVI_PRICE_ORACLE_ID,
  NAVI_STORAGE_ID,
} from './constants.ts';
import { primeMarkets, type NaviMarket } from './discovery.ts';
import { parseNaviCompositeField, parseNaviEmodePairField, parseNaviIncentive, parseNaviPriceField, parseNaviReserveField } from './parse.ts';
import {
  composeNaviPrices,
  naviMarketSnapshot,
  naviRewardLine,
  naviRuleEmission,
  naviPairModes,
  naviSnapshots,
  type NaviEmodePairRaw,
  type NaviPriceRaw,
  type NaviReserveRaw,
  type NaviState,
} from './reserve.ts';

/** Requests to the node at a time. */
const CONCURRENCY = 6;

const MAIN: NaviMarket = { storageId: NAVI_STORAGE_ID, incentiveId: NAVI_INCENTIVE_V3_ID, label: NAVI_MAIN_MARKET_LABEL };

/**
 * Reads every reserve of NAVI's main market and, with an index, of every NAVI Prime isolated
 * market: the oracle's prices once, then each market's storage, reserves and incentive object.
 * A reserve or price that cannot be parsed is reported and skipped; a Prime market that cannot
 * be read is reported and left out.
 */
export async function readNavi(
  node: SuiGrpcClient,
  nowMs: number,
  decimals: CoinDecimals,
  index?: TypeIndex,
): Promise<ProtocolRead> {
  // Thirteen markets' tables at once would trip the public node's rate limit.
  const client = limitedClient(node, CONCURRENCY);
  const problems: string[] = [];
  const [oracleJson] = await readJsonObjects(client, [NAVI_PRICE_ORACLE_ID]);
  if (oracleJson instanceof Error) throw oracleJson;
  const priceFields = await readJsonObjects(client, await listFieldIds(client, tableId(oracleJson, 'price_oracles', 'oracle')));
  const rawPrices = parseEach<NaviPriceRaw>(priceFields, parseNaviPriceField, 'navi price', problems);
  const composites = await readComposites(client, problems);
  for (const [oracleId, ratioId] of composites) {
    if (!rawPrices.some((price) => price.oracleId === ratioId)) problems.push(`navi price ${oracleId}: no entry for its rate feed ${ratioId}`);
  }
  const prices = composeNaviPrices(rawPrices, composites);

  const main = await readMarket(client, MAIN, prices, nowMs, decimals, problems, undefined);
  const reads = [main];
  const lines = new Map<string, string | undefined>([[MAIN.incentiveId, undefined]]);
  if (index !== undefined) {
    // Reward coins of a Prime market are valued by the main market's oracle ids.
    const oracles = new Map(main.state.reserves.map((reserve) => [canonicalCoinType(reserve.coinType), reserve.oracleId]));
    const markets = await primeMarkets(client, index, nowMs, problems);
    const primeReads = await Promise.allSettled(markets.map((market) => readMarket(client, market, prices, nowMs, decimals, problems, oracles)));
    primeReads.forEach((read, i) => {
      const market = markets[i]!;
      if (read.status === 'fulfilled') {
        reads.push(read.value);
        lines.set(market.incentiveId, market.lineMarket);
      } else {
        problems.push(`navi ${market.label} ${market.storageId}: ${describeError(read.reason)}`);
      }
    });
  }
  const reserves = reads.flatMap((read) => read.reserves);
  const oracleIds = new Map(
    reads.flatMap((read) => read.state.reserves.map((raw) => [`${read.state.storageId}|${canonicalCoinType(raw.coinType)}`, raw.oracleId] as const)),
  );
  return {
    reserves,
    async priceSources() {
      const { sources, problems: unread } = await naviPriceSources(client, nowMs);
      for (const reserve of reserves) {
        const oracleId = oracleIds.get(`${reserve.marketId}|${reserve.coinType}`);
        const source = oracleId === undefined ? undefined : naviPriceSource(sources, oracleId, composites);
        if (source !== undefined) reserve.priceSource = source;
      }
      return unread;
    },
    markets: reads.flatMap((read) => naviMarketSnapshot(read.state)),
    pairModes: reads.flatMap((read) => naviPairModes(read.state)),
    problems,
    rewardHistory: {
      protocol: 'navi',
      objectIds: [...lines.keys()],
      emissionsAt(objects) {
        const emitted = new Map<string, number>();
        for (const [incentiveId, lineMarket] of lines) {
          const json = objects.get(incentiveId);
          if (json === undefined) continue;
          for (const rule of parseNaviIncentive(json).rules) {
            const line = naviRewardLine(rule, lineMarket);
            emitted.set(line, (emitted.get(line) ?? 0) + naviRuleEmission(rule));
          }
        }
        return emitted;
      },
    },
  };
}

async function readMarket(
  client: SuiGrpcClient,
  market: NaviMarket,
  prices: NaviPriceRaw[],
  nowMs: number,
  decimals: CoinDecimals,
  problems: string[],
  rewardPriceOracles: ReadonlyMap<string, number> | undefined,
): Promise<{ state: NaviState; reserves: ReserveSnapshot[] }> {
  const [storageJson, incentiveJson] = await readJsonObjects(client, [market.storageId, market.incentiveId]);
  if (storageJson instanceof Error) throw storageJson;
  if (incentiveJson instanceof Error) throw incentiveJson;
  const reserveFields = await readJsonObjects(client, await listFieldIds(client, tableId(storageJson, 'reserves', 'storage')));
  const reserves = parseEach<NaviReserveRaw>(reserveFields, parseNaviReserveField, `navi ${market.label} reserve`, problems);
  const incentive = parseNaviIncentive(incentiveJson);
  // The incentive object is found once; were NAVI to move a market's rewards to a new object,
  // or end them, its paying rules would stop being settled: they are then not shown rather than
  // shown as paying. Rules paying nothing are left out of the check (PRIME_1's lone rate-0 rule
  // on an untouched asset went unsettled for a week in December 2026).
  const stale = naviIncentiveStale(incentive.payingUpdatedAtMs, nowMs);
  if (stale !== null) problems.push(`${market.label}: ${stale}`);
  const rules = stale === null ? incentive.rules : [];
  const coinDecimals = await decimals([...new Set(rules.map((rule) => canonicalCoinType(rule.rewardCoinType)))]);

  const state: NaviState = {
    storageId: market.storageId,
    marketLabel: market.label,
    reserves,
    prices,
    rules,
    borrowFeeBps: incentive.borrowFeeBps,
    ...(market.lineMarket === undefined ? {} : { lineMarket: market.lineMarket }),
    ...(rewardPriceOracles === undefined ? {} : { rewardPriceOracles }),
  };
  // Extras: a failure here costs only the extras, never the reserves.
  try {
    const users = asObject(asObject(storageJson, 'storage').user_info, 'storage.user_info');
    state.accountCount = asSafeInt(users.size, 'storage.user_info.size');
    state.emodePairs = await readEmodePairs(client, market.storageId, problems);
  } catch (error) {
    problems.push(`navi ${market.label} market extras: ${describeError(error)}`);
  }
  try {
    state.assetBorrowFeeBps = await readAssetBorrowFees(client, market.incentiveId);
  } catch (error) {
    problems.push(`navi ${market.label} asset borrow fees, the general fee is used for every asset: ${describeError(error)}`);
  }
  return { state, reserves: naviSnapshots(state, coinDecimals, nowMs) };
}

/** Longest the incentive object's paying rules may go unsettled before they are taken as ended or left behind. */
export const NAVI_INCENTIVE_QUIET_MS = 3 * DAY_MS;

/**
 * A problem line when no paying rule of the incentive object has been settled for
 * `NAVI_INCENTIVE_QUIET_MS` before `nowMs`, `null` when one is current or none records a time.
 */
export function naviIncentiveStale(payingUpdatedAtMs: number | null, nowMs: number): string | null {
  if (payingUpdatedAtMs === null || nowMs - payingUpdatedAtMs <= NAVI_INCENTIVE_QUIET_MS) return null;
  const days = Math.floor((nowMs - payingUpdatedAtMs) / DAY_MS);
  return `navi paying reward rules not settled for ${days} days (since ${new Date(payingUpdatedAtMs).toISOString()}): the rewards may have ended or moved to a new object, rewards not counted`;
}

/** E-mode pairs live in a table under a field attached to the storage object. */
async function readEmodePairs(client: SuiGrpcClient, storageId: string, problems: string[]): Promise<NaviEmodePairRaw[]> {
  const attached = await listFields(client, storageId);
  const emodeField = attached.find((field) => field.keyType.endsWith('::storage::EMODE_KEY'));
  if (emodeField === undefined) return [];
  const [emodeJson] = await readJsonObjects(client, [emodeField.fieldId]);
  if (emodeJson instanceof Error) throw emodeJson;
  const emode = asObject(asObject(emodeJson, 'emode').value, 'emode.value');
  const pairsTableId = asString(asObject(emode.emodes_pair, 'emode.value.emodes_pair').id, 'emode.value.emodes_pair.id');
  const pairFields = await readJsonObjects(client, await listFieldIds(client, pairsTableId));
  return parseEach<NaviEmodePairRaw>(pairFields, parseNaviEmodePairField, 'navi e-mode pair', problems);
}

/**
 * Per-asset borrow fees: a table attached to the incentive object under `ASSET_BORROW_FEES_KEY`,
 * asset id to basis points. NAVI also keeps per-account fees, which say nothing about a newcomer
 * and are not read.
 */
async function readAssetBorrowFees(client: SuiGrpcClient, incentiveId: string): Promise<Map<number, bigint>> {
  const attached = await listFields(client, incentiveId);
  const feesField = attached.find((field) => field.keyType.endsWith('::incentive_v3::ASSET_BORROW_FEES_KEY'));
  if (feesField === undefined) return new Map();
  const [feesJson] = await readJsonObjects(client, [feesField.fieldId]);
  if (feesJson instanceof Error) throw feesJson;
  const table = asObject(asObject(feesJson, 'asset_borrow_fees').value, 'asset_borrow_fees.value');
  const entries = await readJsonObjects(client, await listFieldIds(client, asString(table.id, 'asset_borrow_fees.value.id')));
  const fees = new Map<number, bigint>();
  for (const entry of entries) {
    if (entry instanceof Error) throw entry;
    const field = asObject(entry, 'asset_borrow_fee');
    fees.set(asSafeInt(field.name, 'asset_borrow_fee.name'), asBigInt(field.value, 'asset_borrow_fee.value'));
  }
  return fees;
}

/**
 * Oracle ids NAVI prices as a liquid staking token, each with its redemption-rate feed's id. The
 * pairs sit in a table attached to the oracle under `COMPOSITE_KEY`, absent until one is set.
 */
async function readComposites(client: SuiGrpcClient, problems: string[]): Promise<Map<number, number>> {
  const field = (await listFields(client, NAVI_PRICE_ORACLE_ID)).find((entry) => entry.keyType.endsWith('::oracle::COMPOSITE_KEY'));
  if (field === undefined) return new Map();
  const [fieldJson] = await readJsonObjects(client, [field.fieldId]);
  if (fieldJson instanceof Error) throw fieldJson;
  const table = tableId(fieldJson, 'value', 'composite');
  const pairs = parseEach(await readJsonObjects(client, await listFieldIds(client, table)), parseNaviCompositeField, 'navi composite price', problems);
  return new Map(pairs.map((pair) => [pair.oracleId, pair.ratioId]));
}

function tableId(objectJson: unknown, field: string, name: string): string {
  const table = asObject(asObject(objectJson, name)[field], `${name}.${field}`);
  return asString(table.id, `${name}.${field}.id`);
}
