import type { SuiGrpcClient } from '../chain/client.ts';
import { canonicalCoinType } from '../chain/coin-type.ts';
import { describeError } from '../chain/errors.ts';
import { asArray, asBoolean, asBytes, asObject, asSafeInt, asString } from '../chain/json.ts';
import { keptForAnHour } from '../chain/kept.ts';
import { readAttached, readJsonObjects, readTable, type AttachedField } from '../chain/objects.ts';
import { CURRENT_REDEMPTION_RATE_FEEDS, CURRENT_SUI_BASE_TOKEN, CURRENT_USD_BASE_TOKEN } from './current/constants.ts';
import { NAVI_ORACLE_CONFIG_ID, NAVI_REDEMPTION_RATE_FEEDS } from './navi/constants.ts';
import { SCALLOP_PYTH_REGISTRY_ID, SCALLOP_PYTH_RULE_PACKAGE, SCALLOP_X_ORACLE_ID } from './scallop/constants.ts';

/**
 * The market feed each app prices a coin from, a redemption rate on top left out. A key names the
 * provider and its feed, and is comparable only within one app. A coin whose source, or the rule
 * that uses it, is not understood has no key: two coins with one key are taken to move together,
 * so a missing key is safe and a wrong one is not.
 */

/** Keys by the protocol's own handle of a coin, and what stopped them from being read. */
export interface PriceSources<K> {
  sources: ReadonlyMap<K, string>;
  problems: string[];
}

/** The last sources read stand in for a failed read this long, then none do: an app may have moved a coin to another feed. */
const STANDS_FOR_MS = 6 * 60 * 60 * 1000;

/** Sources read at most once an hour. A failed read keeps the last ones for a while, reports a line, never throws. */
function kept<K>(what: string) {
  const found = keptForAnHour<ReadonlyMap<K, string>>();
  let goodAtMs = -Infinity;
  return async (nowMs: number, find: () => Promise<ReadonlyMap<K, string>>): Promise<PriceSources<K>> => {
    const finding = await found(nowMs, find);
    if (!finding.failed) {
      goodAtMs = nowMs;
      return { sources: finding.value, problems: [] };
    }
    const last = nowMs - goodAtMs < STANDS_FOR_MS ? finding.value : undefined;
    return { sources: last ?? new Map<K, string>(), problems: [`${what} price sources: ${describeError(finding.error)}`] };
  };
}

const keptNavi = kept<number>('navi');
const keptScallop = kept<string>('scallop');
const keptCurrent = kept<string>('current');

/** NAVI: by oracle id. */
export function naviPriceSources(client: SuiGrpcClient, nowMs: number): Promise<PriceSources<number>> {
  return keptNavi(nowMs, () => naviFromChain(client));
}

/** Scallop: by canonical coin type. */
export function scallopPriceSources(client: SuiGrpcClient, nowMs: number): Promise<PriceSources<string>> {
  return keptScallop(nowMs, () => scallopFromChain(client));
}

/** Current: by canonical coin type; `oracleId` is its `x_oracle::XOracle`. */
export function currentPriceSources(client: SuiGrpcClient, oracleId: string, nowMs: number): Promise<PriceSources<string>> {
  return keptCurrent(nowMs, () => currentFromChain(client, oracleId));
}

/**
 * The key of a NAVI reserve priced by `oracleId`. A composite price is the coin's own feed times
 * the feed of `composites`' rate id: the rate is left out only when it is a known redemption rate.
 */
export function naviPriceSource(sources: ReadonlyMap<number, string>, oracleId: number, composites: ReadonlyMap<number, number>): string | undefined {
  const rateId = composites.get(oracleId);
  if (rateId !== undefined) {
    const rate = sources.get(rateId);
    if (rate === undefined || !NAVI_REDEMPTION_RATE_FEEDS.some((feed) => rate === `pyth:${feed}`)) return undefined;
  }
  return sources.get(oracleId);
}

const PYTH_PROVIDER = 'PythOracleProvider';

/** `OracleConfig`'s feeds: the enabled ones whose primary provider is Pyth, with Pyth's feed id. */
async function naviFromChain(client: SuiGrpcClient): Promise<Map<number, string>> {
  const [config] = await objects(client, [NAVI_ORACLE_CONFIG_ID]);
  const feeds = (await rows(client, tableId(asObject(config, 'oracle config').feeds, 'oracle config.feeds')))
    .map((row) => {
      const value = asObject(asObject(row, 'oracle feed').value, 'oracle feed.value');
      return {
        oracleId: asSafeInt(value.oracle_id, 'oracle feed.value.oracle_id'),
        enabled: asBoolean(value.enable, 'oracle feed.value.enable'),
        primary: asString(asObject(value.primary, 'oracle feed.value.primary').name, 'oracle feed.value.primary.name'),
        providersId: tableId(value.oracle_provider_configs, 'oracle feed.value.oracle_provider_configs'),
      };
    })
    .filter((feed) => feed.enabled && feed.primary === PYTH_PROVIDER);
  const providers = await readAttached(client, feeds.map((feed) => feed.providersId));

  const sources = new Map<number, string>();
  const disputed = new Set<number>();
  feeds.forEach((feed, i) => {
    for (const { json } of providers[i]!) {
      const entry = asObject(json, 'oracle provider');
      if (asObject(entry.name, 'oracle provider.name').name !== PYTH_PROVIDER) continue;
      const value = asObject(entry.value, 'oracle provider.value');
      const id = hex(value.pair_id, 'oracle provider.value.pair_id');
      if (!asBoolean(value.enable, 'oracle provider.value.enable') || id.length !== 64) continue;
      // Two feeds of one oracle id that disagree say nothing about which prices it.
      const other = sources.get(feed.oracleId);
      if (other !== undefined && other !== `pyth:${id}`) disputed.add(feed.oracleId);
      sources.set(feed.oracleId, `pyth:${id}`);
    }
  });
  for (const oracleId of disputed) sources.delete(oracleId);
  return sources;
}

/**
 * Coins whose primary price rule is exactly the one that takes Pyth's price as it is, keyed by
 * the Pyth price object `PythRegistry` names for them.
 */
async function scallopFromChain(client: SuiGrpcClient): Promise<Map<string, string>> {
  const [oracle, registry] = await objects(client, [SCALLOP_X_ORACLE_ID, SCALLOP_PYTH_REGISTRY_ID]);
  const policy = asObject(asObject(oracle, 'oracle').primary_price_update_policy, 'oracle.primary_price_update_policy');
  const [attached] = await readAttached(client, [asString(policy.id, 'oracle.primary_price_update_policy.id')]);
  const rulesTable = attachedValue(attached!, '::price_update_policy::PriceUpdatePolicyRulesKey', 'price rules');
  const [rules, feeds] = await Promise.all([
    rows(client, tableId(rulesTable, 'price rules')),
    rows(client, tableId(asObject(registry, 'pyth registry').table, 'pyth registry.table')),
  ]);

  const pythRule = canonicalCoinType(`${SCALLOP_PYTH_RULE_PACKAGE}::rule::Rule`);
  const pythPriced = new Set<string>();
  for (const row of rules) {
    const { name, value } = entry(row, 'price rule');
    const set = asArray(value.contents, 'price rule.value.contents');
    if (set.length === 1 && canonicalCoinType(asString(set[0], 'price rule.value.contents[0]')) === pythRule) pythPriced.add(name);
  }

  const sources = new Map<string, string>();
  for (const row of feeds) {
    const { name, value } = entry(row, 'pyth feed');
    if (pythPriced.has(name)) sources.set(name, `pyth-object:${asString(value.feed, 'pyth feed.value.feed')}`);
  }
  return sources;
}

/** Source types of the oracle's `asset` module. */
const CURRENT_PYTH_PRO_SOURCE = 1;
const CURRENT_STORK_SOURCE = 2;
const SUI = canonicalCoinType('0x2::sui::SUI');

/**
 * Coins with one primary source, Pyth Pro or Stork, keyed by its feed. A coin priced in SUI
 * takes SUI's key when its own feed is a known redemption rate, and none otherwise.
 */
async function currentFromChain(client: SuiGrpcClient, oracleId: string): Promise<Map<string, string>> {
  const [attached] = await readAttached(client, [oracleId]);
  const registry = async (key: string) => {
    const value = asObject(attachedValue(attached!, `::x_oracle::${key}`, key), key);
    return (await rows(client, tableId(value.assets, `${key}.assets`))).map((row) => entry(row, key));
  };
  const [assets, pyth, stork] = await Promise.all([registry('AssetRegistryKey'), registry('PythProFeedKey'), registry('StorkFeedRegistryKey')]);

  const pythFeeds = new Map(pyth.map((row) => [row.name, `pyth-pro:${asSafeInt(row.value.feed_id, 'pyth pro feed.value.feed_id')}`]));
  const storkFeeds = new Map(stork.map((row) => [row.name, `stork:${hex(row.value.feed_id, 'stork feed.value.feed_id')}`]));
  const coins = assets.map(({ name, value }) => {
    const set = asBytes(asObject(value.primary_sources, 'oracle asset.value.primary_sources').contents, 'oracle asset.value.primary_sources.contents');
    const only = set.length === 1 ? set[0] : undefined;
    const own = only === CURRENT_PYTH_PRO_SOURCE ? pythFeeds.get(name) : only === CURRENT_STORK_SOURCE ? storkFeeds.get(name) : undefined;
    return { name, own, base: asSafeInt(value.base_token_id, 'oracle asset.value.base_token_id') };
  });

  const suiFeed = coins.find((coin) => coin.name === SUI && coin.base === CURRENT_USD_BASE_TOKEN)?.own;
  const sources = new Map<string, string>();
  for (const { name, own, base } of coins) {
    if (own === undefined) continue;
    if (base === CURRENT_USD_BASE_TOKEN) sources.set(name, own);
    else if (base === CURRENT_SUI_BASE_TOKEN && suiFeed !== undefined && CURRENT_REDEMPTION_RATE_FEEDS.includes(own)) sources.set(name, suiFeed);
  }
  return sources;
}

/** The objects' JSON; one that cannot be read fails the whole read, so the last one is kept. */
async function objects(client: SuiGrpcClient, ids: string[]): Promise<unknown[]> {
  return whole(await readJsonObjects(client, ids));
}

async function rows(client: SuiGrpcClient, id: string): Promise<unknown[]> {
  return whole(await readTable(client, id));
}

function whole(read: unknown[]): unknown[] {
  for (const item of read) if (item instanceof Error) throw item;
  return read;
}

/** A table entry keyed by a Move `TypeName`: the coin's canonical type and the value. */
function entry(row: unknown, path: string) {
  const field = asObject(row, path);
  return { name: canonicalCoinType(asString(field.name, `${path}.name`)), value: asObject(field.value, `${path}.value`) };
}

/** The value of the field attached under the key type ending in `suffix`. */
function attachedValue(fields: AttachedField[], suffix: string, what: string): unknown {
  const field = fields.find((candidate) => candidate.keyType.endsWith(suffix));
  if (field === undefined) throw new Error(`no ${what} attached`);
  return asObject(field.json, what).value;
}

function tableId(table: unknown, path: string): string {
  return asString(asObject(table, path).id, `${path}.id`);
}

function hex(bytes: unknown, path: string): string {
  return Buffer.from(asBytes(bytes, path)).toString('hex');
}
