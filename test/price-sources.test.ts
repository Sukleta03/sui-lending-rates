import { describe, expect, it } from 'vitest';
import { canonicalCoinType } from '../src/chain/coin-type.ts';
import type { SuiGrpcClient } from '../src/chain/client.ts';
import { NAVI_ORACLE_CONFIG_ID, NAVI_REDEMPTION_RATE_FEEDS } from '../src/protocols/navi/constants.ts';
import { currentPriceSources, naviPriceSource, naviPriceSources, scallopPriceSources } from '../src/protocols/price-sources.ts';
import { SCALLOP_PYTH_REGISTRY_ID, SCALLOP_PYTH_RULE_PACKAGE, SCALLOP_X_ORACLE_ID } from '../src/protocols/scallop/constants.ts';

const HOUR = 60 * 60 * 1000;
/** Each test reads hours apart from the others: a source kept by one is not current for the next. */
const AT = 1_800_000_000_000;

interface Node {
  objects: Record<string, unknown>;
  /** Fields of an object: the key's Move type and the field's JSON. */
  fields: Record<string, Array<{ keyType?: string; json: unknown }>>;
}

function fake(node: Node, state = { down: false, reads: 0 }) {
  const objects = new Map<string, unknown>(Object.entries(node.objects));
  for (const [parent, fields] of Object.entries(node.fields)) fields.forEach((field, i) => objects.set(`${parent}#${i}`, field.json));
  const client = {
    async listDynamicFields({ parentId }: { parentId: string }) {
      const fields = node.fields[parentId] ?? [];
      return { dynamicFields: fields.map((field, i) => ({ fieldId: `${parentId}#${i}`, name: { type: field.keyType ?? 'u64' } })), hasNextPage: false, cursor: null };
    },
    async getObjects({ objectIds }: { objectIds: string[] }) {
      state.reads++;
      if (state.down) throw new Error('node down');
      return { objects: objectIds.map((id) => (objects.has(id) ? { json: objects.get(id) } : new Error(`no object ${id}`))) };
    },
  } as unknown as SuiGrpcClient;
  return { client, state };
}

const bytes = (hex: string) => Buffer.from(hex, 'hex').toString('base64');
const SUI_FEED = '23'.repeat(32);
const USDC_FEED = 'ea'.repeat(32);
const RATE_FEED = NAVI_REDEMPTION_RATE_FEEDS[0]!;

/** NAVI's feeds: oracle id, the feed's Pyth id, and the primary provider and switch. */
function naviNode(feeds: Array<[number, string, string?, boolean?]>): Node {
  const fields: Node['fields'] = {
    table: feeds.map(([oracleId, , primary = 'PythOracleProvider', enable = true], i) => ({
      json: { value: { oracle_id: oracleId, enable, primary: { name: primary }, oracle_provider_configs: { id: `providers${i}` } } },
    })),
  };
  feeds.forEach(([, feed], i) => {
    fields[`providers${i}`] = [
      { json: { name: { name: 'SupraOracleProvider' }, value: { enable: true, pair_id: bytes('00'.repeat(32)) } } },
      { json: { name: { name: 'PythOracleProvider' }, value: { enable: true, pair_id: bytes(feed) } } },
    ];
  });
  return { objects: { [NAVI_ORACLE_CONFIG_ID]: { feeds: { id: 'table' } } }, fields };
}

describe('NAVI price sources', () => {
  // First in the file: nothing is kept yet.
  it('has no sources, and says why, when the first read fails', async () => {
    const node = fake(naviNode([]), { down: true, reads: 0 });
    const read = await naviPriceSources(node.client, AT - 10 * HOUR);
    expect(read.sources.size).toBe(0);
    expect(read.problems).toEqual(['navi price sources: node down']);
  });

  it("keys each oracle id by its Pyth feed, leaving out what another provider prices", async () => {
    const node = fake(naviNode([[0, SUI_FEED], [10, USDC_FEED], [11, USDC_FEED, 'SupraOracleProvider'], [12, USDC_FEED, 'PythOracleProvider', false], [5, SUI_FEED], [200, RATE_FEED]]));
    const { sources, problems } = await naviPriceSources(node.client, AT);
    expect(problems).toEqual([]);
    expect([...sources.keys()].sort((a, b) => a - b)).toEqual([0, 5, 10, 200]);
    // A composite price leaves out a redemption rate, and nothing else.
    expect(naviPriceSource(sources, 5, new Map([[5, 200]]))).toBe(`pyth:${SUI_FEED}`);
    expect(naviPriceSource(sources, 5, new Map([[5, 10]]))).toBeUndefined();
    expect(naviPriceSource(sources, 5, new Map([[5, 201]]))).toBeUndefined();
    expect(naviPriceSource(sources, 11, new Map())).toBeUndefined();
  });

  it('reads once an hour and keeps the last sources when a read fails', async () => {
    const node = fake(naviNode([[0, SUI_FEED]]));
    const at = AT + 10 * HOUR;
    await naviPriceSources(node.client, at);
    const reads = node.state.reads;
    await naviPriceSources(node.client, at + HOUR / 2);
    expect(node.state.reads).toBe(reads);
    node.state.down = true;
    const later = await naviPriceSources(node.client, at + 2 * HOUR);
    expect(later.sources.get(0)).toBe(`pyth:${SUI_FEED}`);
    expect(later.problems).toEqual(['navi price sources: node down']);
    // Not for good: the app may have moved a coin to another feed by now.
    expect((await naviPriceSources(node.client, at + 7 * HOUR)).sources.size).toBe(0);
  });
});

const coin = (name: string) => canonicalCoinType(`0xa::m::${name}`);
/** A `TypeName` as the node renders it: no `0x`. */
const typeName = (name: string) => coin(name).slice(2);

describe('Scallop price sources', () => {
  it('keys a coin by its Pyth object only under the plain Pyth rule', async () => {
    const pythRule = `${SCALLOP_PYTH_RULE_PACKAGE.slice(2)}::rule::Rule`;
    const rules = (name: string, contents: string[]) => ({ json: { name: typeName(name), value: { contents } } });
    const feed = (name: string, id: string) => ({ json: { name: typeName(name), value: { feed: id } } });
    const node = fake({
      objects: {
        [SCALLOP_X_ORACLE_ID]: { primary_price_update_policy: { id: 'policy' } },
        [SCALLOP_PYTH_REGISTRY_ID]: { table: { id: 'feeds' } },
      },
      fields: {
        policy: [{ keyType: '0x8::price_update_policy::PriceUpdatePolicyRulesKey', json: { value: { id: 'rules' } } }],
        rules: [rules('SUI', [pythRule]), rules('SCA', ['0x1::rule::Rule']), rules('TWO', [pythRule, '0x1::rule::Rule']), rules('NONE', [])],
        feeds: [feed('SUI', '0x5'), feed('SCA', '0x6'), feed('TWO', '0x7'), feed('NONE', '0x8')],
      },
    });
    const { sources, problems } = await scallopPriceSources(node.client, AT);
    expect(problems).toEqual([]);
    expect([...sources]).toEqual([[coin('SUI'), 'pyth-object:0x5']]);
  });
});

describe('Current price sources', () => {
  const SUI = canonicalCoinType('0x2::sui::SUI');

  it('keys a coin by its one primary feed, and a coin priced in SUI by SUI\'s when its own is a redemption rate', async () => {
    const asset = (name: string, base: number, sources: number[]) => ({
      json: { name, value: { base_token_id: base, primary_sources: { contents: Buffer.from(sources).toString('base64') } } },
    });
    const pyth = (name: string, id: number) => ({ json: { name, value: { feed_id: id } } });
    const registry = (key: string, table: string) => ({ keyType: `0xec::x_oracle::${key}`, json: { value: { assets: { id: table } } } });
    const node = fake({
      objects: {},
      fields: {
        oracle: [registry('AssetRegistryKey', 'assets'), registry('PythProFeedKey', 'pyth'), registry('StorkFeedRegistryKey', 'stork')],
        assets: [
          asset(SUI, 0, [1]),
          asset(coin('HASUI'), 1, [1]),
          asset(coin('MARKET'), 1, [1]),
          asset(coin('SUSN'), 0, [2]),
          asset(coin('BOTH'), 0, [1, 2]),
          asset(coin('ADMIN'), 0, [255]),
          asset(coin('GONE'), 0, [1]),
        ],
        pyth: [pyth(SUI, 11), pyth(coin('HASUI'), 3244), pyth(coin('MARKET'), 5), pyth(coin('BOTH'), 7), pyth(coin('ADMIN'), 7)],
        stork: [{ json: { name: coin('SUSN'), value: { feed_id: bytes('77'.repeat(32)) } } }],
      },
    });
    const { sources, problems } = await currentPriceSources(node.client, 'oracle', AT);
    expect(problems).toEqual([]);
    expect(Object.fromEntries(sources)).toEqual({ [SUI]: 'pyth-pro:11', [coin('HASUI')]: 'pyth-pro:11', [coin('SUSN')]: `stork:${'77'.repeat(32)}` });
  });
});
