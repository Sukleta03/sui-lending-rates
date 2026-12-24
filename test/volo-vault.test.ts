import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GraphqlHistory, type ChainEvent } from '../src/chain/history.ts';
import type { SuiGrpcClient } from '../src/chain/client.ts';
import type { PastObjects } from '../src/chain/past.ts';
import { readVaultRates } from '../src/history/legs.ts';
import type { VaultToken } from '../src/tokens/vault-providers.ts';
import { readVaults } from '../src/vaults.ts';
import {
  primePosts,
  primeRate,
  VOLO_CURATOR_PACKAGE,
  VOLO_MULTIPLY_ID,
  VOLO_MULTIPLY_STATES,
  VOLO_PRIME_ID,
  VOLO_PRIME_POSITION,
  VOLO_PRIME_STATES,
  voloMultiply,
  voloVault,
} from '../src/tokens/volo-vault.ts';

/** Both vaults at the end of epoch 1350, 24 December 2026, and every curator's events of that month. */
const fixture = JSON.parse(readFileSync(new URL('./fixtures/volo-vaults.json', import.meta.url), 'utf8')) as {
  atMs: number;
  multiply: any[];
  prime: any[];
  values: ChainEvent[];
  sent: ChainEvent[];
};
const SUI = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';
const index = (values = fixture.values, sent = fixture.sent) => ({
  objectsOfType: async () => [],
  eventsOfType: async (type: string) => {
    if (type === `${VOLO_CURATOR_PACKAGE}::curator_position::CuratorPositionValueSubmitted`) return values;
    if (type === `${VOLO_CURATOR_PACKAGE}::curator_position::CuratorPositionLoopedIn`) return sent;
    throw new Error(`unexpected type ${type}`);
  },
});

// The rounds are kept for an hour inside the module: each test starts without them.
let voloVaultTokens: typeof import('../src/tokens/volo-vault.ts').voloVaultTokens;
beforeEach(async () => {
  vi.resetModules();
  ({ voloVaultTokens } = await import('../src/tokens/volo-vault.ts'));
});

describe('SUI/vSUI Multiply', () => {
  it('is worth its vSUI on NAVI less the SUI it owes there, with what is spare', () => {
    const { navi, spare, shares } = voloMultiply(fixture.multiply);
    // Withdrawals settled that night paid 1.1814 SUI a share before the 0.14% fee.
    expect(Number(navi + spare) / Number(shares)).toBeCloseTo(1.181411, 6);
    expect(Number(spare) / 1e9).toBeCloseTo(23_772.4, 1);
  });

  it('refuses to price a vault or a NAVI account that holds something the formula leaves out', () => {
    const other = structuredClone(fixture.multiply);
    other[0].asset_types.push('0000::receipt::Receipt0');
    expect(() => voloMultiply(other)).toThrow('0000::receipt::Receipt0, which is not counted');
    const usdc = structuredClone(fixture.multiply);
    usdc[2].value.collaterals = Buffer.from([5, 10]).toString('base64');
    expect(() => voloMultiply(usdc)).toThrow('asset 10 in its collaterals');
    const markets = structuredClone(fixture.multiply);
    markets[9].value.markets.size = '2';
    expect(() => voloMultiply(markets)).toThrow('may use 2 NAVI markets');
    const debt = structuredClone(fixture.multiply);
    debt[2].value.loans = Buffer.from([1]).toString('base64');
    expect(() => voloMultiply(debt)).toThrow('asset 1 in its loans');
  });

  it('is described with its money in NAVI, its exit fee and how many wait', async () => {
    const [token] = await voloVaultTokens(index(), fixture.atMs, []);
    const vault = voloVault(VOLO_MULTIPLY_ID, { deposit: SUI, share: VOLO_MULTIPLY_ID }, fixture.multiply[0], 9, token!, fixture.multiply, fixture.atMs);
    expect(vault).toMatchObject({ provider: 'volo', name: 'SUI/vSUI Multiply', paused: false, depositRoom: null, queue: { requests: 0, coins: null }, exit: { freeCoins: 0, fee: 0.0014 } });
    expect(vault.assets).toBeCloseTo(2_662_605, 0);
    expect(vault.allocations!.map((part) => [part.app, Math.round(part.coins)])).toEqual([
      ['navi', 2_638_833],
      ['idle', 23_772],
    ]);
    // NAVI's interest is dated by the older of the two balances.
    expect(vault.priceUpdatedAtMs).toBe(1_798_070_523_186);
  });

  it('shows a vault its admin switched off as paused, not one in the middle of an operation', async () => {
    const [token] = await voloVaultTokens(index(), fixture.atMs, []);
    const paused = (status: number) => voloVault(VOLO_MULTIPLY_ID, { deposit: SUI, share: '' }, { ...fixture.multiply[0], status }, 9, token!, fixture.multiply, fixture.atMs).paused;
    expect([0, 1, 2].map(paused)).toEqual([false, false, true]);
  });
});

describe('Volo SUI Prime', () => {
  const posts = primePosts(fixture.values, fixture.sent, VOLO_PRIME_POSITION);

  it('prices a share after each weekly round: the value stated and the SUI sent after it', () => {
    // Paid that week, net of fees: 2.98938, 2.995843, 2.99984 and 3.006016.
    expect(posts.map((post) => [new Date(post.atMs).toISOString().slice(0, 10), +(Number(post.base) / Number(post.shares)).toFixed(6)])).toEqual([
      ['2026-12-01', 2.989385],
      ['2026-12-08', 2.995843],
      ['2026-12-15', 2.999837],
      ['2026-12-22', 3.006016],
    ]);
  });

  const event = (atMs: number, json: object): ChainEvent => ({ atMs, json: { curator_position_id: 'p', ...json } });
  const value = (atMs: number, position_value: string) => event(atMs, { position_value });
  const sent = (atMs: number, principal_amount: string, total_shares: string) => event(atMs, { principal_amount, total_shares });

  it('adds up what a round sends in parts, and lets a value stated again replace the first', () => {
    const rounds = primePosts([value(1, '100'), value(2, '110'), value(5, '130')], [sent(3, '10', '100'), sent(4, '5', '104')], 'p');
    expect(rounds).toEqual([
      { atMs: 3, base: 120n, shares: 100n },
      { atMs: 4, base: 125n, shares: 104n },
    ]);
  });

  it('counts the first money sent although the position is stated as 0 before it is put to work', () => {
    expect(primePosts([value(2, '0')], [sent(1, '500', '250')], 'p')).toEqual([{ atMs: 1, base: 500n, shares: 250n }]);
    expect(primePosts([value(2, '0')], [sent(1, '500', '250'), sent(3, '100', '300')], 'p').at(-1)).toEqual({ atMs: 3, base: 600n, shares: 300n });
  });

  it('gives a moment the last round before it, and none before the first', () => {
    const at = (iso: string) => primeRate(fixture.prime, posts, Date.parse(iso)).updatedAtMs;
    expect(at('2026-12-08T08:00:00Z')).toBe(posts[0]!.atMs);
    expect(at('2026-12-08T09:00:00Z')).toBe(posts[1]!.atMs);
    expect(() => at('2026-11-30T00:00:00Z')).toThrow('no weekly round up to 2026-11-30');
  });

  it('refuses a price once the vault holds money outside the curator’s position', () => {
    const [vault, receipt] = fixture.prime;
    expect(() => primeRate([vault, { ...receipt, value: '4540336949239860' }], posts, fixture.atMs)).toThrow('another Volo vault');
    expect(() => primeRate([{ ...vault, asset_types: [...vault.asset_types, 'x::account::AccountCap0'] }, receipt], posts, fixture.atMs)).toThrow('x::account::AccountCap0, which is not counted');
  });

  it('is described by the shares there are now at the last price, all of it with the curator', async () => {
    const [, token] = await voloVaultTokens(index(), fixture.atMs, []);
    const vault = voloVault(VOLO_PRIME_ID, { deposit: SUI, share: VOLO_PRIME_ID }, fixture.prime[0], 9, token!, fixture.prime, fixture.atMs);
    expect(vault).toMatchObject({ name: 'Volo SUI Prime', priceUpdatedAtMs: posts.at(-1)!.atMs, queue: { requests: 2, coins: null }, exit: { fee: 0.0005 } });
    expect(vault.assets).toBeCloseTo(2_161_982.46, 1);
    expect(vault.allocations).toEqual([{ app: 'drawn', coins: vault.assets, target: 0 }]);
  });

  it('is left out while its rounds were never read, and keeps the last ones when a later read fails', async () => {
    const failing = { ...index(), eventsOfType: async () => Promise.reject(new Error('HTTP 503')) };
    const problems: string[] = [];
    expect((await voloVaultTokens(failing, 0, problems)).map((token) => token.coinType)).toEqual([VOLO_MULTIPLY_ID]);
    expect(problems).toEqual(['volo prime rounds not read: HTTP 503']);
    expect(await voloVaultTokens(index(), 0, [])).toHaveLength(2);
    const later: string[] = [];
    expect(await voloVaultTokens(failing, 2 * 3_600_000, later)).toHaveLength(2);
    expect(later[0]).toContain('last finding used');
  });
});

describe('both vaults in the history', () => {
  it('are read at a past day, the one of ten states and the one priced by events', async () => {
    const states = new Map<string, unknown>([...VOLO_MULTIPLY_STATES.map((id, i) => [id, fixture.multiply[i]] as const), ...VOLO_PRIME_STATES.map((id, i) => [id, fixture.prime[i]] as const)]);
    const past: PastObjects = { typedObjectsAt: async (keys) => keys.map(({ objectId, checkpoint }) => (checkpoint === 1 && objectId === VOLO_MULTIPLY_STATES[4] ? new Error('no JSON content') : { json: states.get(objectId), type: '' })) };
    const tokens = await voloVaultTokens(index(), fixture.atMs, []);
    const days = await readVaultRates(past, tokens, [
      { epoch: 1343, checkpoint: 1, atMs: Date.parse('2026-12-17T00:05:00Z') },
      { epoch: 1350, checkpoint: 2, atMs: fixture.atMs },
    ]);
    // One of Multiply's ten objects missing leaves the day without a price, not with a part of one.
    expect(Object.fromEntries(days.get(1343)!.rates)).toEqual({ [VOLO_MULTIPLY_ID]: 0, [VOLO_PRIME_ID]: 2.999837 });
    expect(Object.fromEntries(days.get(1350)!.rates)).toEqual({ [VOLO_MULTIPLY_ID]: 1.1814108, [VOLO_PRIME_ID]: 3.0060159 });
    expect(days.get(1350)!.times.get(VOLO_PRIME_ID)).toBe(Date.parse('2026-12-22T03:12:43.584Z'));
    expect(days.get(1350)!.times.has(VOLO_MULTIPLY_ID)).toBe(false);
    // A refused request is no fact about the day: the whole read fails, to be made again.
    const refusing: PastObjects = { typedObjectsAt: async (keys) => keys.map(({ objectId }) => (objectId === VOLO_MULTIPLY_STATES[4] ? new Error('GraphQL https://example: HTTP 429') : { json: states.get(objectId), type: '' })) };
    await expect(readVaultRates(refusing, tokens, [{ epoch: 1350, checkpoint: 2, atMs: fixture.atMs }])).rejects.toThrow('HTTP 429');
  });

  it('are read now beside a vault of one object, each from its own states', async () => {
    const navi = JSON.parse(readFileSync(new URL('./fixtures/navi-vault-usdc.json', import.meta.url), 'utf8')) as { address: string; type: string; json: unknown };
    const states = new Map<string, unknown>([...VOLO_MULTIPLY_STATES.map((id, i) => [id, fixture.multiply[i]] as const), ...VOLO_PRIME_STATES.map((id, i) => [id, fixture.prime[i]] as const), [navi.address, navi.json]]);
    const client = { getObjects: async ({ objectIds }: { objectIds: string[] }) => ({ objects: objectIds.map((objectId) => ({ objectId, json: states.get(objectId) })) }) } as unknown as SuiGrpcClient;
    const volo = (await voloVaultTokens(index(), fixture.atMs, [])).map((token) => ({ ...token, provider: 'volo' as const }));
    const other: VaultToken = { ...volo[1]!, provider: 'navi', coinType: navi.address, stateIds: [navi.address] };
    const { vaults, problems } = await readVaults(client, [volo[0]!, other, volo[1]!], async (types) => new Map(types.map((type) => [type, 9])), fixture.atMs);
    expect(problems).toEqual([]);
    expect(vaults.map((vault) => [vault.name, Math.round(vault.assets)])).toEqual([['SUI/vSUI Multiply', 2_662_605], ['NAVI vault 0x5435…ae4c', 2_412], ['Volo SUI Prime', 2_161_982]]);
  });
});

describe('events of a type', () => {
  it('are read page by page, oldest first, with their time', async () => {
    const asked: unknown[] = [];
    const history = new GraphqlHistory('https://example.invalid/graphql', async (_url, init) => {
      const { variables } = JSON.parse(String(init.body)) as { variables: { type: string; after?: string | null } };
      asked.push([variables.type, variables.after ?? null]);
      const first = !variables.after;
      const nodes = [{ timestamp: first ? '2026-12-01T00:00:00Z' : '2026-12-02T00:00:00Z', contents: { json: { n: first ? 1 : 2 } } }];
      return new Response(JSON.stringify({ data: { events: { pageInfo: { hasNextPage: first, endCursor: 'c1' }, nodes } } }), { status: 200 });
    }, []);
    expect(await history.eventsOfType('0x1::m::E')).toEqual([
      { atMs: Date.parse('2026-12-01T00:00:00Z'), json: { n: 1 } },
      { atMs: Date.parse('2026-12-02T00:00:00Z'), json: { n: 2 } },
    ]);
    expect(asked).toEqual([['0x1::m::E', null], ['0x1::m::E', 'c1']]);
  });
});
