import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { gunzipSync } from 'node:zlib';
import type { MarketSnapshot, PairMode, ReserveSnapshot, RewardStream, Snapshot } from '../src/model.ts';
import type { Db } from '../src/storage/db.ts';
import { LATEST_SCHEMA_VERSION, migrate, pendingMigrations } from '../src/storage/migrations.ts';
import { SnapshotStore } from '../src/storage/store.ts';
import { openTestDb } from './helpers/pglite.ts';

const SUI = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';
const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
const T0 = new Date('2026-12-09T10:00:00.000Z');
const T1 = new Date('2026-12-09T10:01:00.000Z');

function reward(overrides: Partial<RewardStream> = {}): RewardStream {
  return {
    coinType: USDC,
    apr: 0.01,
    startsAtMs: null,
    endsAtMs: null,
    emissionRawPerYear: 0,
    budgetRaw: null,
    line: 'suilend|0xmarket|usdc|supply|usdc',
    ...overrides,
  };
}

function reserve(overrides: Partial<ReserveSnapshot> = {}): ReserveSnapshot {
  return {
    protocol: 'suilend',
    marketId: '0xmarket',
    marketLabel: 'MAIN',
    coinType: SUI,
    priceUsd: 0.59,
    priceTrusted: true,
    priceUpdatedAtMs: T0.getTime() - 5_000,
    priceSmoothedUsd: 0.6,
    borrowed: 400,
    available: 600,
    supplied: 1000,
    utilization: 0.4,
    borrowApr: 0.05,
    supplyApr: 0.016,
    borrowApy: 0.0513,
    supplyApy: 0.0161,
    rateModel: { points: [{ utilization: 0, borrowApr: 0.01 }, { utilization: 1, borrowApr: 0.2 }], reserveFactor: 0.2 },
    borrowIndex: 1.25,
    supplyIndex: 1.1,
    supplyRewards: [
      reward({
        startsAtMs: T0.getTime() - 86_400_000,
        endsAtMs: T0.getTime() + 86_400_000,
        emissionRawPerYear: 3.65e9,
        budgetRaw: 2e7,
      }),
    ],
    borrowRewards: [],
    supplyRewardApr: 0.01,
    borrowRewardApr: 0,
    depositCapacity: 5000,
    borrowCapacity: 600,
    supplyCap: 6000,
    borrowCap: 1000,
    supplyCapUsd: 9000,
    borrowCapUsd: 3000,
    outflowLimit: 500,
    outflowUsed: 20,
    outflowWindowSeconds: 86_400,
    openLtv: 0.7,
    liquidationThreshold: 0.75,
    liquidationBonus: 0.05,
    liquidationPenalty: 0.07,
    collateralDeposited: 300,
    collateralCap: 4000,
    collateralEarnsInterest: true,
    borrowWeight: 1,
    borrowFee: 0.001,
    flashLoanFee: 0,
    protocolFees: 2.5,
    supplierCount: 120,
    borrowerCount: 14,
    isolated: false,
    stateUpdatedAtMs: T0.getTime() - 1_000,
    ...overrides,
  };
}

function snapshot(reserves: ReserveSnapshot[], problems: string[] = [], more: Partial<Snapshot> = {}): Snapshot {
  return {
    takenAtMs: T0.getTime(),
    reserves,
    coins: {
      [SUI]: { symbol: 'SUI', name: 'Sui', decimals: 9, iconUrl: null },
      [USDC]: { symbol: 'USDC', name: 'USDC', decimals: 6, iconUrl: 'https://example.org/usdc.png' },
    },
    tokenRates: [],
    markets: [],
    pairModes: [],
    chain: null,
    problems,
    ...more,
  };
}

function market(overrides: Partial<MarketSnapshot> = {}): MarketSnapshot {
  return {
    protocol: 'suilend',
    marketId: '0xmarket',
    marketLabel: 'MAIN',
    accountCount: 150_000,
    outflowLimitUsd: 5_000_000,
    outflowUsedUsd: 12_345.5,
    outflowWindowSeconds: 3600,
    badDebtUsd: 0,
    ...overrides,
  };
}

function pairMode(overrides: Partial<PairMode> = {}): PairMode {
  return {
    protocol: 'navi',
    marketId: '0xstorage',
    modeId: '1',
    collateralCoinType: USDC,
    debtCoinType: SUI,
    openLtv: 0.9,
    liquidationThreshold: 0.92,
    liquidationBonus: 0.03,
    liquidationPenalty: 0.03,
    active: true,
    ...overrides,
  };
}

let db: Db & { close(): Promise<void> };
let store: SnapshotStore;

// Starting the embedded database takes seconds, so one instance serves the file and every
// test begins from an empty schema.
beforeAll(async () => {
  db = await openTestDb();
});
afterAll(() => db.close());

async function emptySchema(): Promise<void> {
  await db.query('DROP SCHEMA public CASCADE');
  await db.query('CREATE SCHEMA public');
}

beforeEach(async () => {
  await emptySchema();
  await migrate(db, { timescale: 'skip' });
  store = new SnapshotStore(db);
});

const count = async (table: string) =>
  (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n;

describe('migrate', () => {
  it('applies the base schema and leaves TimescaleDB migrations pending when told to skip them', async () => {
    await emptySchema();
    expect(await pendingMigrations(db)).toEqual([1, 2, 3]);
    expect(await migrate(db, { timescale: 'skip' })).toEqual({ applied: [1, 3], skipped: [2] });
    expect(await pendingMigrations(db)).toEqual([2]);
    expect(LATEST_SCHEMA_VERSION).toBe(3);
    // A second run changes nothing.
    expect(await migrate(db, { timescale: 'skip' })).toEqual({ applied: [], skipped: [2] });
  });

  it('refuses to go on without TimescaleDB when it is required', async () => {
    await expect(migrate(db, { timescale: 'require' })).rejects.toThrow(/needs the TimescaleDB extension/);
    expect(await pendingMigrations(db)).toEqual([2]);
  });
});

describe('SnapshotStore', () => {
  it('stores a pass: coins, reserve, curve, sample and rewards', async () => {
    const result = await store.save(snapshot([reserve()], ['navi: timed out']), { takenAt: T0, durationMs: 1234.4 });
    expect(result).toEqual({
      stored: true,
      samples: 1,
      rewards: 1,
      markets: 0,
      newReserves: 1,
      rateModelChanges: 1,
      tokenRateChanges: 0,
      pairModeChanges: 0,
      archivedObjects: 0,
      problems: ['navi: timed out'],
    });

    const pass = (await db.query<any>('SELECT * FROM collector_pass')).rows[0];
    expect(pass.taken_at).toEqual(T0);
    expect(pass.reserve_count).toBe(1);
    expect(pass.duration_ms).toBe(1234);
    expect(pass.problems).toEqual(['navi: timed out']);
    expect([pass.epoch, pass.checkpoint_start, pass.checkpoint_end]).toEqual([null, null, null]);

    const coins = (await db.query<any>('SELECT coin_type, symbol, decimals, icon_url FROM coin ORDER BY symbol')).rows;
    expect(coins).toEqual([
      { coin_type: SUI, symbol: 'SUI', decimals: 9, icon_url: null },
      { coin_type: USDC, symbol: 'USDC', decimals: 6, icon_url: 'https://example.org/usdc.png' },
    ]);

    const stored = (await db.query<any>('SELECT * FROM reserve')).rows[0];
    expect(stored).toMatchObject({ protocol: 'suilend', market_id: '0xmarket', coin_type: SUI, market_label: 'MAIN' });
    expect(stored.first_seen_at).toEqual(T0);

    const sample = (await db.query<any>('SELECT * FROM reserve_sample')).rows[0];
    expect(sample).toEqual({
      taken_at: T0,
      reserve_id: stored.reserve_id,
      price_usd: 0.59,
      price_trusted: true,
      price_updated_at: new Date(T0.getTime() - 5_000),
      price_smoothed_usd: 0.6,
      borrowed: 400,
      available: 600,
      supplied: 1000,
      utilization: 0.4,
      borrow_apr: 0.05,
      supply_apr: 0.016,
      borrow_index: 1.25,
      supply_index: 1.1,
      supply_reward_apr: 0.01,
      borrow_reward_apr: 0,
      deposit_capacity: 5000,
      borrow_capacity: 600,
      supply_cap: 6000,
      borrow_cap: 1000,
      supply_cap_usd: 9000,
      borrow_cap_usd: 3000,
      outflow_limit: 500,
      outflow_used: 20,
      outflow_window_s: 86_400,
      open_ltv: 0.7,
      liquidation_threshold: 0.75,
      liquidation_bonus: 0.05,
      liquidation_penalty: 0.07,
      collateral_deposited: 300,
      collateral_cap: 4000,
      borrow_weight: 1,
      borrow_fee: 0.001,
      flash_loan_fee: 0,
      protocol_fees: 2.5,
      supplier_count: 120,
      borrower_count: 14,
      isolated: false,
      collateral_earns_interest: true,
      state_updated_at: new Date(T0.getTime() - 1_000),
    });

    const paid = (await db.query<any>('SELECT * FROM reward_sample')).rows[0];
    expect(paid).toEqual({
      taken_at: T0,
      reserve_id: stored.reserve_id,
      side: 'supply',
      ordinal: 0,
      coin_type: USDC,
      apr: 0.01,
      starts_at: new Date(T0.getTime() - 86_400_000),
      ends_at: new Date(T0.getTime() + 86_400_000),
      emission_raw_per_year: 3.65e9,
      budget_raw: 2e7,
    });

    const model = (await db.query<any>('SELECT * FROM reserve_rate_model')).rows[0];
    expect(model.valid_from).toEqual(T0);
    expect(model.model).toEqual(reserve().rateModel);
  });

  it('keeps "no value" as NULL: no cap, unknown times, unpriced reward, reward without an end', async () => {
    const open = reserve({
      depositCapacity: null,
      priceUpdatedAtMs: 0,
      stateUpdatedAtMs: 0,
      supplyRewards: [reward({ apr: null, emissionRawPerYear: Number.NaN })],
      priceSmoothedUsd: null,
      supplyCap: null,
      outflowLimit: Number.POSITIVE_INFINITY,
      outflowWindowSeconds: null,
      collateralDeposited: null,
      flashLoanFee: null,
      // Too large for the column: stored as unknown, not as a wrong number.
      supplierCount: 5_000_000_000,
      borrowerCount: null,
    });
    await store.save(snapshot([open]), { takenAt: T0, durationMs: 1 });
    const sample = (await db.query<any>('SELECT deposit_capacity, price_updated_at, state_updated_at FROM reserve_sample')).rows[0];
    expect(sample).toEqual({ deposit_capacity: null, price_updated_at: null, state_updated_at: null });
    const paid = (await db.query<any>('SELECT apr, starts_at, ends_at, emission_raw_per_year, budget_raw FROM reward_sample')).rows[0];
    expect(paid).toEqual({ apr: null, starts_at: null, ends_at: null, emission_raw_per_year: null, budget_raw: null });
    const extra = (
      await db.query<any>(
        `SELECT price_smoothed_usd, supply_cap, outflow_limit, outflow_window_s, collateral_deposited,
                flash_loan_fee, supplier_count, borrower_count
         FROM reserve_sample`,
      )
    ).rows[0];
    expect(extra).toEqual({
      price_smoothed_usd: null,
      supply_cap: null,
      outflow_limit: null,
      outflow_window_s: null,
      collateral_deposited: null,
      flash_loan_fee: null,
      supplier_count: null,
      borrower_count: null,
    });
  });

  it("keeps a coin's stored names when its lookup failed in a later pass", async () => {
    await store.save(snapshot([reserve()]), { takenAt: T0, durationMs: 1 });
    const failed = snapshot([reserve()]);
    failed.coins[USDC] = { symbol: 'USDC', name: 'USDC', decimals: null, iconUrl: null, unresolved: true };
    await store.save(failed, { takenAt: T1, durationMs: 1 });
    const usdc = (await db.query<any>('SELECT symbol, decimals, icon_url FROM coin WHERE coin_type = $1', [USDC])).rows[0];
    expect(usdc).toEqual({ symbol: 'USDC', decimals: 6, icon_url: 'https://example.org/usdc.png' });
  });

  it('adds a sample per pass but a curve row only when the curve changes', async () => {
    await store.save(snapshot([reserve()]), { takenAt: T0, durationMs: 1 });
    const second = await store.save(snapshot([reserve({ borrowApr: 0.06 })]), { takenAt: T1, durationMs: 1 });
    expect(second).toMatchObject({ stored: true, samples: 1, newReserves: 0, rateModelChanges: 0 });
    expect(await count('reserve')).toBe(1);
    expect(await count('reserve_sample')).toBe(2);
    expect(await count('reserve_rate_model')).toBe(1);

    const steeper = { points: [{ utilization: 0, borrowApr: 0.01 }, { utilization: 1, borrowApr: 0.3 }], reserveFactor: 0.2 };
    const third = await store.save(snapshot([reserve({ rateModel: steeper })]), {
      takenAt: new Date(T1.getTime() + 60_000),
      durationMs: 1,
    });
    expect(third.rateModelChanges).toBe(1);
    expect(await count('reserve_rate_model')).toBe(2);
  });

  it('recognizes reserves and curves stored by an earlier process', async () => {
    await store.save(snapshot([reserve()]), { takenAt: T0, durationMs: 1 });
    const restarted = new SnapshotStore(db);
    const result = await restarted.save(snapshot([reserve()]), { takenAt: T1, durationMs: 1 });
    expect(result).toMatchObject({ stored: true, newReserves: 0, rateModelChanges: 0 });
    expect(await count('reserve')).toBe(1);
    expect(await count('reserve_rate_model')).toBe(1);
  });

  it('does not store the same pass twice', async () => {
    await store.save(snapshot([reserve()]), { takenAt: T0, durationMs: 1 });
    const again = await store.save(snapshot([reserve({ borrowApr: 0.9 })]), { takenAt: T0, durationMs: 1 });
    expect(again.stored).toBe(false);
    expect(await count('reserve_sample')).toBe(1);
    expect((await db.query<any>('SELECT borrow_apr FROM reserve_sample')).rows[0].borrow_apr).toBe(0.05);
  });

  it('keeps reserves apart by protocol, market and coin', async () => {
    const reserves = [
      reserve(),
      reserve({ coinType: USDC }),
      reserve({ marketId: '0xother', marketLabel: 'EMBER' }),
      reserve({ protocol: 'navi', supplyRewards: [] }),
    ];
    const result = await store.save(snapshot(reserves), { takenAt: T0, durationMs: 1 });
    expect(result).toMatchObject({ samples: 4, rewards: 3, newReserves: 4 });
    expect(await count('reserve')).toBe(4);
  });

  it('stores two programs paying the same coin on one side', async () => {
    const twice = reserve({
      supplyRewards: [
        reward({ apr: 0.01 }),
        reward({ apr: 0.02 }),
      ],
      borrowRewards: [reward({ apr: 0.03 })],
    });
    await store.save(snapshot([twice]), { takenAt: T0, durationMs: 1 });
    const rows = (await db.query<any>('SELECT side, ordinal, apr FROM reward_sample ORDER BY side, ordinal')).rows;
    expect(rows).toEqual([
      { side: 'borrow', ordinal: 0, apr: 0.03 },
      { side: 'supply', ordinal: 0, apr: 0.01 },
      { side: 'supply', ordinal: 1, apr: 0.02 },
    ]);
  });

  it('drops a reserve with a broken number or a duplicate and says so, keeping the rest', async () => {
    const result = await store.save(
      snapshot([
        reserve(),
        reserve({ coinType: USDC, borrowApr: Number.NaN }),
        reserve({ supplied: 7 }),
        reserve({ marketId: '0xother', borrowIndex: Number.POSITIVE_INFINITY }),
      ]),
      { takenAt: T0, durationMs: 1 },
    );
    expect(result.samples).toBe(1);
    expect(result.problems).toEqual([
      expect.stringMatching(/usdc::USDC: borrowApr is not a finite number/),
      expect.stringMatching(/sui::SUI: listed twice/),
      expect.stringMatching(/sui::SUI: borrowIndex is not a finite number/),
    ]);
    const pass = (await db.query<any>('SELECT reserve_count, problems FROM collector_pass')).rows[0];
    expect(pass.reserve_count).toBe(1);
    expect(pass.problems).toHaveLength(3);
    expect((await db.query<any>('SELECT supplied FROM reserve_sample')).rows[0].supplied).toBe(1000);
  });

  it('updates a coin only when what people see has changed', async () => {
    await store.save(snapshot([reserve()]), { takenAt: T0, durationMs: 1 });
    await store.save(snapshot([reserve()]), { takenAt: T1, durationMs: 1 });
    expect((await db.query<any>(`SELECT updated_at FROM coin WHERE coin_type = $1`, [SUI])).rows[0].updated_at).toEqual(T0);

    const renamed = snapshot([reserve()]);
    renamed.coins[SUI] = { symbol: 'SUI', name: 'Sui Coin', decimals: 9, iconUrl: null };
    const later = new Date(T1.getTime() + 60_000);
    await store.save(renamed, { takenAt: later, durationMs: 1 });
    const coin = (await db.query<any>(`SELECT name, updated_at FROM coin WHERE coin_type = $1`, [SUI])).rows[0];
    expect(coin).toEqual({ name: 'Sui Coin', updated_at: later });
  });

  it('writes nothing when a pass fails midway, and recovers on the next one', async () => {
    await store.save(snapshot([reserve()]), { takenAt: T0, durationMs: 1 });
    // A reward on an unknown side breaks the last insert of the pass.
    const failing: Db = {
      query: db.query,
      transaction: (work) =>
        db.transaction((tx) =>
          work({
            ...tx,
            query: (text: string, params?: unknown[]) =>
              text.includes('INTO reward_sample') ? Promise.reject(new Error('disk full')) : tx.query(text, params),
          } as Db),
        ),
    };
    const broken = new SnapshotStore(failing);
    await expect(broken.save(snapshot([reserve({ coinType: USDC })]), { takenAt: T1, durationMs: 1 })).rejects.toThrow('disk full');
    expect(await count('collector_pass')).toBe(1);
    expect(await count('reserve')).toBe(1);
    expect(await count('reserve_sample')).toBe(1);

    const retry = await store.save(snapshot([reserve({ coinType: USDC })]), { takenAt: T1, durationMs: 1 });
    expect(retry).toMatchObject({ stored: true, samples: 1, newReserves: 1 });
    expect(await count('reserve')).toBe(2);
  });

  it('stores where the chain was during the pass', async () => {
    const chain = { epoch: 1335, checkpointStart: 353_868_944, checkpointEnd: 353_868_955 };
    await store.save(snapshot([reserve()], [], { chain }), { takenAt: T0, durationMs: 1 });
    const pass = (await db.query<any>('SELECT epoch, checkpoint_start, checkpoint_end FROM collector_pass')).rows[0];
    expect([pass.epoch, Number(pass.checkpoint_start), Number(pass.checkpoint_end)]).toEqual([1335, 353_868_944, 353_868_955]);
  });

  it('stores one row per market per pass and keeps unknown values as NULL', async () => {
    const markets = [
      market(),
      market({ marketId: '0xrewards', marketLabel: 'LP_REWARDS', outflowLimitUsd: null, outflowUsedUsd: null, outflowWindowSeconds: null }),
      market({ protocol: 'navi', marketId: '0xstorage', accountCount: 1_000_356, outflowLimitUsd: null, outflowUsedUsd: null, outflowWindowSeconds: null, badDebtUsd: null }),
      // The same market listed twice must not break the pass.
      market({ accountCount: 1 }),
    ];
    const result = await store.save(snapshot([], [], { markets }), { takenAt: T0, durationMs: 1 });
    expect(result.markets).toBe(3);
    await store.save(snapshot([], [], { markets: [market({ outflowUsedUsd: 99 })] }), { takenAt: T1, durationMs: 1 });

    const rows = (await db.query<any>('SELECT * FROM market_sample ORDER BY taken_at, protocol, market_id')).rows;
    expect(rows).toEqual([
      { taken_at: T0, protocol: 'navi', market_id: '0xstorage', market_label: 'MAIN', account_count: 1_000_356, outflow_limit_usd: null, outflow_used_usd: null, outflow_window_s: null, bad_debt_usd: null },
      { taken_at: T0, protocol: 'suilend', market_id: '0xmarket', market_label: 'MAIN', account_count: 150_000, outflow_limit_usd: 5_000_000, outflow_used_usd: 12_345.5, outflow_window_s: 3600, bad_debt_usd: 0 },
      { taken_at: T0, protocol: 'suilend', market_id: '0xrewards', market_label: 'LP_REWARDS', account_count: 150_000, outflow_limit_usd: null, outflow_used_usd: null, outflow_window_s: null, bad_debt_usd: 0 },
      { taken_at: T1, protocol: 'suilend', market_id: '0xmarket', market_label: 'MAIN', account_count: 150_000, outflow_limit_usd: 5_000_000, outflow_used_usd: 99, outflow_window_s: 3600, bad_debt_usd: 0 },
    ]);
  });

  it('writes a pair mode when it is first seen and again only when its terms change', async () => {
    const reverse = pairMode({ collateralCoinType: SUI, debtCoinType: USDC, openLtv: 0.8 });
    const save = (at: Date, pairModes: PairMode[]) => store.save(snapshot([], [], { pairModes }), { takenAt: at, durationMs: 1 });
    const T2 = new Date(T1.getTime() + 60_000);
    const T3 = new Date(T2.getTime() + 60_000);

    expect((await save(T0, [pairMode(), reverse])).pairModeChanges).toBe(2);
    expect((await save(T1, [pairMode(), reverse])).pairModeChanges).toBe(0);
    // A new process finds the stored terms and does not repeat them.
    store = new SnapshotStore(db);
    expect((await save(T2, [pairMode(), reverse])).pairModeChanges).toBe(0);
    expect((await save(T3, [pairMode({ active: false }), reverse, pairMode({ modeId: '2', openLtv: Number.NaN })])).pairModeChanges).toBe(1);

    const rows = (
      await db.query<any>('SELECT collateral_coin_type, valid_from, open_ltv, liquidation_threshold, liquidation_bonus, active FROM pair_mode ORDER BY valid_from, collateral_coin_type')
    ).rows;
    expect(rows).toEqual([
      { collateral_coin_type: SUI, valid_from: T0, open_ltv: 0.8, liquidation_threshold: 0.92, liquidation_bonus: 0.03, active: true },
      { collateral_coin_type: USDC, valid_from: T0, open_ltv: 0.9, liquidation_threshold: 0.92, liquidation_bonus: 0.03, active: true },
      { collateral_coin_type: USDC, valid_from: T3, open_ltv: 0.9, liquidation_threshold: 0.92, liquidation_bonus: 0.03, active: false },
    ]);
  });

  it('archives what the pass read, compressed, only when it is handed over', async () => {
    const rawObjects = new Map<string, unknown>([
      ['0xaaa', { id: '0xaaa', balance: '12345678901234567890', nested: [1, { deep: true }] }],
      ['0xbbb', { id: '0xbbb', name: 'Résumé ☃' }],
    ]);
    const result = await store.save(snapshot([reserve()]), { takenAt: T0, durationMs: 1, rawObjects });
    expect(result.archivedObjects).toBe(2);
    expect((await store.save(snapshot([reserve()]), { takenAt: T1, durationMs: 1 })).archivedObjects).toBe(0);

    const rows = (await db.query<any>('SELECT * FROM raw_archive')).rows;
    expect(rows).toHaveLength(1);
    const json = gunzipSync(rows[0].payload).toString('utf8');
    expect(JSON.parse(json)).toEqual(Object.fromEntries(rawObjects));
    expect(rows[0]).toMatchObject({ taken_at: T0, object_count: 2, json_bytes: Buffer.byteLength(json) });
  });

  it('stores an empty pass so a gap in the data is explained', async () => {
    const result = await store.save(snapshot([], ['suilend: node unreachable']), { takenAt: T0, durationMs: 9 });
    expect(result).toMatchObject({ stored: true, samples: 0, rewards: 0 });
    expect((await db.query<any>('SELECT reserve_count, problems FROM collector_pass')).rows[0]).toEqual({
      reserve_count: 0,
      problems: ['suilend: node unreachable'],
    });
  });
});
