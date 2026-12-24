import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { SuiGrpcClient } from '../src/chain/client.ts';
import type { CoinDirectory } from '../src/chain/coins.ts';
import { GraphqlHistory } from '../src/chain/history.ts';
import { pastClient, type PastObjects } from '../src/chain/past.ts';
import { assembleHistory, dayTokens, daysLackingVaults, HISTORY_DAYS, isTransient, readHistoryFile, readVaultRates, updateHistory, type DayRead } from '../src/history/legs.ts';
import { NAVI_VAULT_PACKAGE, naviVaultRate } from '../src/tokens/navi-vault.ts';
import type { TrackedToken } from '../src/tokens/rates.ts';
import { netAprOf } from '../src/site/loops.ts';
import type { SiteHistory, SiteLeg, SiteRates } from '../src/site/types.ts';
import { averageOf, historyOf } from '../src/site/history.ts';

// Ondo's prices come from Ethereum: no test asks it.
const ondoPrices = vi.hoisted(() => vi.fn(async (atMs: readonly number[]) => atMs.map(() => 1.15)));
vi.mock('../src/tokens/ondo.ts', () => ({ ondoPrices }));

const DAY = 86_400_000;
const USDC = '0xa::usdc::USDC';
const USDT = '0xb::usdt::USDT';
const VSUI = '0xc::cert::CERT';

function day(epoch: number, legs: Record<string, [number, number, number, number]>, tokenRates: Record<string, number> = {}): DayRead {
  return {
    end: { epoch, checkpoint: epoch * 10, atMs: epoch * DAY },
    legs: new Map(Object.entries(legs)),
    tokenRates: new Map(Object.entries(tokenRates)),
    problems: [],
  };
}

describe('assembleHistory', () => {
  it('orders the days, keeps only the wanted ones and merges new days into the file', () => {
    const first = assembleHistory(null, [day(11, { [`navi|${USDC}`]: [0.1, 0, 0.2, 0] }), day(10, { [`navi|${USDC}`]: [0.05, 0, 0.1, 0] })], new Set([10, 11]), 1);
    expect(first.days.map((d) => d.epoch)).toEqual([10, 11]);
    expect(first.legs[`navi|${USDC}`]).toEqual([
      [0.05, 0, 0.1, 0, 0],
      [0.1, 0, 0.2, 0, 0],
    ]);

    // Epoch 10 falls out of the window; 12 comes in with a new leg.
    const next = assembleHistory(first, [day(12, { [`navi|${USDC}`]: [0.2, 0, 0.3, 0], [`navi|${USDT}`]: [0.01, 0, 0.05, 0.02] })], new Set([11, 12]), 2);
    expect(next.days.map((d) => d.epoch)).toEqual([11, 12]);
    expect(next.legs[`navi|${USDC}`]).toEqual([
      [0.1, 0, 0.2, 0, 0],
      [0.2, 0, 0.3, 0, 0],
    ]);
    expect(next.legs[`navi|${USDT}`]).toEqual([null, [0.01, 0, 0.05, 0.02, 0]]);
  });

  it("measures a staking token's yield over the week before each day, and leaves out days without a week before", () => {
    const leg = { [`navi|${VSUI}`]: [0, 0.01, 0, 0] as [number, number, number, number] };
    const days = [];
    // The rate grows by 0.0001 a day.
    for (let epoch = 0; epoch <= 8; epoch++) days.push(day(epoch, leg, { [VSUI]: 1 + 0.0001 * epoch }));
    const history = assembleHistory(null, days, new Set([0, 1, 2, 3, 4, 5, 6, 7, 8]), 0);
    const rows = history.legs[`navi|${VSUI}`]!;
    // Days 0 to 6 have less than a week before them: a day or two of growth would be noise a year long.
    expect(rows.slice(0, 7)).toEqual([null, null, null, null, null, null, null]);
    // Day 7: a week back, from day 0; day 8 from day 1.
    expect(rows[7]![4]).toBeCloseTo((1.0007 / 1 - 1) * (365 / 7), 5);
    expect(rows[8]![4]).toBeCloseTo((1.0008 / 1.0001 - 1) * (365 / 7), 5);
    expect(history.tokenRates[VSUI]).toHaveLength(9);
  });
});

describe('yields the site counts', () => {
  const EEARN = '0xe::eearn::EEARN';
  const earnLeg = { [`suilend-ember|${EEARN}`]: [0.01, 0, 0.05, 0] as [number, number, number, number] };

  it("keeps the vault shares a market lists that day, with their own yield window, and every listed token", () => {
    const rates = [
      { coinType: VSUI, rate: 1.07 },
      { coinType: EEARN, rate: 1.066 },
      { coinType: '0xf::pplus::PPLUS', rate: 1.02 },
    ];
    const found = [
      { coinType: EEARN, windowEpochs: 30, stateIds: ['0xearn'] },
      { coinType: '0xf::pplus::PPLUS', windowEpochs: 30, stateIds: ['0xpplus'] },
    ];
    const { tokenRates, tokenWindows } = dayTokens(rates, found, new Set([EEARN, USDC]));
    expect(Object.fromEntries(tokenRates)).toEqual({ [VSUI]: 1.07, [EEARN]: 1.066 });
    expect(Object.fromEntries(tokenWindows)).toEqual({ [EEARN]: 30 });
  });

  it("measures a vault share over its own window, kept in the file, not the staking tokens' week", () => {
    const days = [];
    // eEARN grows by 0.0003 a day; its yield is measured over 30 epochs, as the site measures it.
    for (let epoch = 0; epoch <= 31; epoch++) days.push({ ...day(epoch, earnLeg, { [EEARN]: 1 + 0.0003 * epoch }), tokenWindows: new Map([[EEARN, 30]]) });
    const all = new Set(days.map((d) => d.end.epoch));
    const history = assembleHistory(null, days, all, 0, new Map(), new Set([EEARN]));
    const rows = history.legs[`suilend-ember|${EEARN}`]!;
    expect(rows.slice(0, 30).every((row) => row === null)).toBe(true);
    expect(rows[30]![4]).toBeCloseTo((1.009 - 1) * (365 / 30), 5);
    expect(history.tokenWindows).toEqual({ [EEARN]: 30 });
    // Assembled again from the file alone, the window is still 30.
    expect(assembleHistory(history, [], all, 1, new Map(), new Set([EEARN])).legs[`suilend-ember|${EEARN}`]).toEqual(rows);
  });

  it('gives a coin whose growth the site counts no row on a day its yield is unknown, never a growth of 0', () => {
    const days = [day(1, earnLeg), day(2, earnLeg)];
    expect(assembleHistory(null, days, new Set([1, 2]), 0, new Map(), new Set([EEARN])).legs[`suilend-ember|${EEARN}`]).toEqual([null, null]);
    // A coin the site does not count a growth for earns only its rates.
    expect(assembleHistory(null, days, new Set([1, 2]), 0).legs[`suilend-ember|${EEARN}`]).toEqual([
      [0.01, 0, 0.05, 0, 0],
      [0.01, 0, 0.05, 0, 0],
    ]);
  });
});

describe('vault share prices', () => {
  const token = (id: string, rate: (json: any) => bigint): TrackedToken => ({
    coinType: id,
    baseCoinType: USDC,
    stateIds: [id],
    formula: ([json]) => ({ base: rate(json), tokens: 1_000_000n, refreshEpoch: null }),
    bounds: { rate: { min: 0.5, max: 2 }, apr: { min: -0.5, max: 1 } },
  });
  const end = (epoch: number) => ({ epoch, checkpoint: epoch * 10, atMs: epoch * DAY });

  it('reads each vault at each day, 0 where it did not exist yet or had no sane price, to 8 digits', async () => {
    const past: PastObjects = {
      async typedObjectsAt(keys) {
        return keys.map(({ objectId, checkpoint }) =>
          objectId === '0xnew' && checkpoint < 20 ? new Error(`object ${objectId} at checkpoint ${checkpoint}: the service returned no JSON content`) : { json: { base: String(1_000_000 + checkpoint) }, type: '' },
        );
      },
    };
    const tokens = [token('0xold', (json) => BigInt(json.base) * 1_000_123n / 1_000_000n), token('0xnew', (json) => BigInt(json.base)), token('0xodd', () => 5_000_000n)];
    const prices = await readVaultRates(past, tokens, [end(1), end(2)]);
    expect(Object.fromEntries(prices.get(1)!.rates)).toEqual({ '0xold': 1.0001330, '0xnew': 0, '0xodd': 0 });
    expect(Object.fromEntries(prices.get(2)!.rates)).toEqual({ '0xold': 1.0001430, '0xnew': 1.00002, '0xodd': 0 });
  });

  it('reads when a posted price was posted, 0 where the vault did not exist, and has days without it read again', async () => {
    const past: PastObjects = {
      typedObjectsAt: async (keys) => keys.map(({ checkpoint }) => (checkpoint < 20 ? new Error('no JSON content') : { json: { at: checkpoint }, type: '' })),
    };
    const posted: TrackedToken = { ...token('0xe', () => 1_010_000n), posted: true, formula: ([json]) => ({ base: 1_010_000n, tokens: 1_000_000n, refreshEpoch: null, updatedAtMs: (json as any).at }) };
    const read = await readVaultRates(past, [posted, token('0xv', () => 1_000_000n)], [end(1), end(2)]);
    expect([read.get(1)!, read.get(2)!].map((day) => Object.fromEntries(day.times))).toEqual([{ '0xe': 0 }, { '0xe': 20 }]);
    const file = assembleHistory(null, [{ ...day(1, {}), vaultRates: new Map([['0xe', 1.01]]) }, day(2, {})], new Set([1, 2]), 1, new Map([[2, read.get(2)!]]));
    expect(file.vaultTimes).toEqual({ '0xe': [null, 20] });
    expect(daysLackingVaults(file, ['0xe'])).toEqual([]);
    expect(daysLackingVaults(file, ['0xe'], ['0xe'])).toEqual([1]);
  });

  it('fails as a whole on a refused request, so those days are read again', async () => {
    const past: PastObjects = { typedObjectsAt: async (keys) => keys.map(() => new Error('GraphQL https://example: HTTP 429')) };
    await expect(readVaultRates(past, [token('0xa', () => 1_000_000n)], [end(1)])).rejects.toThrow('HTTP 429');
  });

  it('keeps share prices across files, adds those read later and drops none a vault still has in the window', () => {
    const first = assembleHistory(null, [{ ...day(10, {}), vaultRates: new Map([['0xv', 1.01]]) }, day(11, {})], new Set([10, 11]), 1);
    expect(first.vaultRates).toEqual({ '0xv': [1.01, null] });
    expect(daysLackingVaults(first, ['0xv'])).toEqual([11]);
    expect(daysLackingVaults(first, ['0xv', '0xw'])).toEqual([10, 11]);

    const filled = assembleHistory(first, [], new Set([10, 11]), 2, new Map([[11, { rates: new Map([['0xv', 1.02], ['0xw', 0]]) }]]));
    expect(filled.vaultRates).toEqual({ '0xv': [1.01, 1.02], '0xw': [null, 0] });
    expect(daysLackingVaults(filled, ['0xv'])).toEqual([]);
    // Day 10 leaves the window, and with it everything 0xv had there; 0xw's 0 stays.
    expect(assembleHistory(filled, [day(12, {})], new Set([11, 12]), 3).vaultRates).toEqual({ '0xv': [1.02, null], '0xw': [0, null] });
  });
});

describe('updateHistory', () => {
  const TIP = 1_000;
  const epochs = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const file = (list: number[]) => assembleHistory(null, list.map((e) => day(e, { [`navi|${USDC}`]: [0.05, 0, 0.1, 0] })), new Set(list), 0);
  /** A node at epoch `TIP`; `meanwhile` runs while the update asks it, after the file was first read. */
  const node = (meanwhile: () => void = () => {}) =>
    ({
      ledgerService: {
        async getServiceInfo() {
          meanwhile();
          return { response: { epoch: String(TIP), checkpointHeight: String(TIP * 10) } };
        },
      },
    }) as unknown as SuiGrpcClient;
  /** The service with each epoch's state: ended at that epoch's day, not ended (`null`) or unknown (absent). */
  const service = (ended: Record<number, boolean | null>) =>
    new GraphqlHistory(
      'https://example.invalid/graphql',
      async (_url, init) => {
        const query = String(JSON.parse(String(init.body)).query);
        const asked = [...query.matchAll(/(e\d+): epoch\(epochId: (\d+)\)/g)];
        if (asked.length === 0) return new Response('{}', { status: 400 });
        const data: Record<string, unknown> = {};
        for (const [, field, epoch] of asked) {
          const state = ended[Number(epoch)];
          if (state === undefined) continue;
          const at = new Date(Number(epoch) * DAY).toISOString();
          data[field!] = { endTimestamp: state ? at : null, checkpoints: { nodes: [{ sequenceNumber: Number(epoch) * 10, timestamp: at }] } };
        }
        return new Response(JSON.stringify({ data }), { status: 200 });
      },
      [],
    );
  const inFolder = async (run: (path: string) => Promise<void>) => {
    const folder = mkdtempSync(join(tmpdir(), 'history-'));
    try {
      await run(join(folder, 'history.json'));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };

  it('reads the epochs it can and reports one the service has not seen end, instead of failing them all', async () => {
    await inFolder(async (path) => {
      writeFileSync(path, JSON.stringify(file(epochs(TIP - HISTORY_DAYS, TIP - 4))));
      // Of the three missing epochs the service has seen the first end, not the second, and does
      // not know the last yet.
      const { problems } = await updateHistory(path, node(), {} as CoinDirectory, service({ [TIP - 3]: true, [TIP - 2]: null }), {});
      expect(problems).toContain(`history epoch ${TIP - 2} has not ended`);
      expect(problems).toContain(`history epoch ${TIP - 1}: the service does not know it`);
      // The ended epoch was read (its protocols fail here, against a node that answers nothing).
      expect(problems.some((problem) => problem.startsWith(`history epoch ${TIP - 3}: `))).toBe(true);
    });
  });

  it('fails on a history file it cannot read and leaves it as it is', async () => {
    await inFolder(async (path) => {
      for (const broken of ['{"days":[', '{}', 'null']) {
        writeFileSync(path, broken);
        await expect(updateHistory(path, node(), {} as CoinDirectory, service({}), {})).rejects.toThrow();
        expect(readFileSync(path, 'utf8')).toBe(broken);
      }
    });
  });

  it('keeps the days another writer added while it was reading', async () => {
    await inFolder(async (path) => {
      // This run's copy lacks the last epoch and has one about to fall out of the window.
      writeFileSync(path, JSON.stringify(file(epochs(TIP - HISTORY_DAYS - 1, TIP - 2))));
      const other = () => writeFileSync(path, JSON.stringify(file(epochs(TIP - HISTORY_DAYS, TIP - 1))));
      const { history } = await updateHistory(path, node(other), {} as CoinDirectory, service({}), {});
      const written = readHistoryFile(path)!;
      expect(written.days.map((d) => d.epoch)).toEqual(epochs(TIP - HISTORY_DAYS, TIP - 1));
      expect(history.days).toEqual(written.days);
      expect(JSON.parse(readFileSync(path, 'utf8')).legs[`navi|${USDC}`]).toHaveLength(HISTORY_DAYS);
    });
  });

  it('gives the kept days the share price of each vault the site shows, reading the vaults alone', async () => {
    const fixture = JSON.parse(readFileSync(new URL('./fixtures/navi-vault-usdc.json', import.meta.url), 'utf8')) as { address: string; type: string; json: unknown };
    const created = TIP - 10;
    const asked: string[] = [];
    const history = new GraphqlHistory(
      'https://example.invalid/graphql',
      async (_url, init) => {
        const { query, variables } = JSON.parse(String(init.body)) as { query: string; variables?: any };
        if (query.includes('epoch(epochId')) {
          asked.push('epochs');
          const data: Record<string, unknown> = {};
          for (const [, field, epoch] of query.matchAll(/(e\d+): epoch\(epochId: (\d+)\)/g)) {
            const at = new Date(Number(epoch) * DAY).toISOString();
            data[field!] = { endTimestamp: at, checkpoints: { nodes: [{ sequenceNumber: Number(epoch) * 10, timestamp: at }] } };
          }
          return new Response(JSON.stringify({ data }), { status: 200 });
        }
        if (query.includes('objects(filter')) {
          asked.push(`type ${variables.type}`);
          const nodes = variables.type.includes('::navi_vault::') ? [{ address: fixture.address, asMoveObject: { contents: { json: fixture.json, type: { repr: fixture.type } } } }] : [];
          return new Response(JSON.stringify({ data: { objects: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } }), { status: 200 });
        }
        if (query.includes('events(filter')) return new Response(JSON.stringify({ data: { events: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } } }), { status: 200 });
        if (query.includes('multiGetObjects')) {
          asked.push('objects');
          // The vault exists from epoch `created` on.
          const objects = variables.keys.map((key: { address: string; atCheckpoint: number }) =>
            key.atCheckpoint >= created * 10 ? { address: key.address, asMoveObject: { contents: { json: fixture.json, type: { repr: fixture.type } } } } : null,
          );
          return new Response(JSON.stringify({ data: { multiGetObjects: objects } }), { status: 200 });
        }
        return new Response('{}', { status: 400 });
      },
      [],
    );
    await inFolder(async (path) => {
      writeFileSync(path, JSON.stringify(file(epochs(TIP - HISTORY_DAYS, TIP - 1))));
      writeFileSync(join(path, '..', 'rates.json'), JSON.stringify({ vaults: [{ id: fixture.address }] }));
      const { problems } = await updateHistory(path, node(), {} as CoinDirectory, history, {});
      expect(problems).toEqual([]);
      expect(fixture.type.startsWith(NAVI_VAULT_PACKAGE)).toBe(true);
      const state = naviVaultRate(fixture.json);
      const price = Number((Number(state.base) / Number(state.tokens)).toPrecision(8));
      const written = readHistoryFile(path)!;
      // The days before the vault existed are 0, not unread: they are not read again.
      expect(written.vaultRates![fixture.address]).toEqual([...Array(HISTORY_DAYS - 10).fill(0), ...Array(10).fill(price)]);
      expect(written.legs[`navi|${USDC}`]).toHaveLength(HISTORY_DAYS);
      // 180 days in 30 keys a request: no protocol was read for the kept days.
      expect(asked.filter((request) => request === 'objects')).toHaveLength(6);

      asked.length = 0;
      await updateHistory(path, node(), {} as CoinDirectory, history, {});
      expect(asked).toEqual([]);

      // Without the issuer's prices nothing is written: these days are read again by the next update.
      const before = JSON.stringify(file(epochs(TIP - HISTORY_DAYS, TIP - 1)));
      writeFileSync(path, before);
      ondoPrices.mockRejectedValueOnce(new Error('no node answers'));
      const failed = await updateHistory(path, node(), {} as CoinDirectory, history, {});
      expect(failed).toMatchObject({ added: 0, problems: ['history not written: no node answers'] });
      expect(readFileSync(path, 'utf8')).toBe(before);
    });
  });

  it("puts the issuer's price in place of the market's on every day kept", () => {
    const USDY = '0x960b531667636f39e85867775f52f6b1f220a058c4de786905bdf761e06a56bb::usdy::USDY';
    const days = [TIP - 2, TIP - 1].map((epoch) => ({ ...day(epoch, {}), tokenRates: new Map([[USDY, 1.2]]) }));
    const issued = new Map([[USDY, new Map([[TIP - 2, 1.15]])]]);
    const built = assembleHistory(null, days, new Set([TIP - 2, TIP - 1]), 0, new Map(), new Set(), [], issued);
    expect(built.tokenRates![USDY]).toEqual([1.15, 1.2]);
  });

  it("takes the coins whose growth counts from the site's rates file next to the history", async () => {
    await inFolder(async (path) => {
      const EEARN = '0xe::eearn::EEARN';
      const earnLeg = { [`suilend-ember|${EEARN}`]: [0.01, 0, 0.05, 0] as [number, number, number, number] };
      const days = [TIP - HISTORY_DAYS - 1, TIP - 1].map((epoch) => day(epoch, earnLeg));
      writeFileSync(path, JSON.stringify(assembleHistory(null, days, new Set(days.map((d) => d.end.epoch)), 0)));
      expect(readHistoryFile(path)!.legs[`suilend-ember|${EEARN}`]![1]![4]).toBe(0);
      writeFileSync(join(path, '..', 'rates.json'), JSON.stringify({ legs: [{ coinType: EEARN, kind: 'yield-dollar' }] }));
      // The oldest day leaves the window, so the file is written again; nothing is read.
      await updateHistory(path, node(), {} as CoinDirectory, service({}), { maxNewDays: 0 });
      expect(readHistoryFile(path)!.legs[`suilend-ember|${EEARN}`]).toEqual([null]);
    });
  });

  it('keeps the day of a later epoch another writer added, and lets the oldest day go', async () => {
    await inFolder(async (path) => {
      writeFileSync(path, JSON.stringify(file(epochs(TIP - HISTORY_DAYS, TIP - 2))));
      // The other writer is an epoch ahead of this run's node and lacks one day this run has.
      const other = () => writeFileSync(path, JSON.stringify(file(epochs(TIP - HISTORY_DAYS + 1, TIP).filter((e) => e !== TIP - 100))));
      await updateHistory(path, node(other), {} as CoinDirectory, service({}), {});
      expect(readHistoryFile(path)!.days.map((d) => d.epoch)).toEqual(epochs(TIP - HISTORY_DAYS + 1, TIP));
    });
  });
});

describe('isTransient', () => {
  it('tells a refused or failed request from an object that did not exist yet', () => {
    expect(isTransient('scallop rewards: GraphQL https://graphql.mainnet.sui.io/graphql: HTTP 429')).toBe(true);
    expect(isTransient('navi price: The operation was aborted due to timeout')).toBe(true);
    expect(isTransient('navi price: object 0x35 at checkpoint 3: the service returned no JSON content')).toBe(false);
  });
});

describe('pastClient', () => {
  it('reads objects at the checkpoint, with their types, and keeps listings across days', async () => {
    const asked: Array<{ objectId: string; checkpoint: number }> = [];
    const past: PastObjects = {
      async typedObjectsAt(keys) {
        asked.push(...keys);
        return keys.map((key) => (key.objectId === '0xgone' ? new Error('not there yet') : { json: { id: key.objectId }, type: '0x1::m::T' }));
      },
    };
    let listed = 0;
    const live = {
      listDynamicFields: async () => {
        listed++;
        return { dynamicFields: [], hasNextPage: false, cursor: null };
      },
    } as unknown as SuiGrpcClient;
    const listings = new Map();
    const client = pastClient(live, past, 77, listings);
    const { objects } = await client.getObjects({ objectIds: ['0xa', '0xgone'], include: { json: true } });
    expect(objects[0]).toEqual({ objectId: '0xa', json: { id: '0xa' }, type: '0x1::m::T' });
    expect(objects[1]).toBeInstanceOf(Error);
    expect(asked).toEqual([
      { objectId: '0xa', checkpoint: 77 },
      { objectId: '0xgone', checkpoint: 77 },
    ]);
    await expect(client.getObject({ objectId: '0xgone', include: { json: true } })).rejects.toThrow(/not there yet/);

    await client.listDynamicFields({ parentId: '0xt' });
    await pastClient(live, past, 78, listings).listDynamicFields({ parentId: '0xt' });
    expect(listed).toBe(1);
  });
});

function leg(overrides: Partial<SiteLeg>): SiteLeg {
  return {
    protocol: 'navi',
    coinType: USDC,
    symbol: 'USDC',
    kind: 'stablecoin',
    priceUsd: 1,
    supplyApr: 0.1,
    supplyRewardApr: 0,
    collateralEarns: true,
    borrowApr: 0.05,
    borrowRewardApr: 0,
    openLtv: 0.8,
    liquidationThreshold: 0.85,
    borrowFee: 0,
    depositRoomUsd: null,
    borrowRoomUsd: 1e9,
    ...overrides,
  };
}

describe('historyOf', () => {
  const rates = { updatedAtMs: 0, coins: [], legs: [leg({}), leg({ coinType: USDT, symbol: 'USDT' })], pairs: [] } as SiteRates;
  const id = 'loop:navi.USDC:navi.USDT';
  const history: SiteHistory = {
    updatedAtMs: 0,
    days: [
      { epoch: 1, atMs: 1 * DAY },
      { epoch: 2, atMs: 2 * DAY },
      { epoch: 3, atMs: 3 * DAY },
    ],
    legs: {
      [`navi|${USDC}`]: [[0.08, 0.01, 0.1, 0, 0], [0.12, 0, 0.1, 0, 0], [0.1, 0, 0.1, 0, 0]],
      [`navi|${USDT}`]: [[0.02, 0, 0.04, 0, 0], null, [0.02, 0, 0.06, 0, 0]],
    },
    tokenRates: {},
  };

  it("applies each day's rates to the position at the level chosen, leaving out days a leg is missing", () => {
    const points = historyOf(id, rates, history, 1);
    expect(points.map((point) => point.atMs)).toEqual([1 * DAY, 3 * DAY]);
    const onDay1 = netAprOf(
      id,
      { legs: [leg({ supplyApr: 0.08, supplyRewardApr: 0.01, borrowApr: 0.1 }), leg({ coinType: USDT, symbol: 'USDT', supplyApr: 0.02, borrowApr: 0.04 })], pairs: [] },
      1,
    );
    expect(points[0]!.netApr).toBeCloseTo(onDay1!, 12);
    expect(historyOf(id, rates, history, 0.5)[0]!.netApr).toBeLessThan(points[0]!.netApr);
  });

  it('averages the last days there are and says how many', () => {
    const points = [1, 2, 3, 4].map((n) => ({ atMs: n * DAY, netApr: n / 100 }));
    expect(averageOf(points, 2)).toEqual({ apr: 0.035, days: 2 });
    expect(averageOf(points, 30)).toEqual({ apr: 0.025, days: 4 });
    expect(averageOf([], 30)).toBeNull();
  });
});
