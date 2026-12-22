import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Snapshot, TokenRate } from '../src/model.ts';
import type { Db } from '../src/storage/db.ts';
import { migrate } from '../src/storage/migrations.ts';
import { SnapshotStore } from '../src/storage/store.ts';
import { haedalRate, rateOf, springRate } from '../src/tokens/rates.ts';
import { openTestDb } from './helpers/pglite.ts';

/** Real state of Spring's sSUI and Haedal's haSUI, captured from mainnet on 2026-12-08. */
function fixture(): Record<string, any> {
  return JSON.parse(readFileSync(new URL('./fixtures/staking-tokens.json', import.meta.url), 'utf8'));
}

describe('exchange rates from chain state', () => {
  it('computes the sSUI rate: SUI backing over token supply', () => {
    const parts = springRate(fixture().spring);
    expect(parts).toEqual({ base: 62_579_407_779_322_400n, tokens: 60_216_603_215_585_723n, refreshEpoch: 1335 });
    // The market priced sSUI at 1.041 SUI that day.
    expect(rateOf(parts)).toBeCloseTo(1.039238423251, 11);
  });

  it('takes fees not yet withdrawn out of the sSUI backing', () => {
    const json = fixture().spring;
    json.accrued_spread_fees = '579407779322400';
    expect(springRate(json).base).toBe(62_000_000_000_000_000n);
  });

  it('computes the haSUI rate net of unstaked amounts and protocol fees', () => {
    const parts = haedalRate(fixture().haedal);
    expect(parts.tokens).toBe(30_775_256_871_668_508n);
    expect(parts.refreshEpoch).toBeNull();
    expect(parts.base).toBe(
      469_873_908_909_055_221n + 2_713_198_096_795_212n - 439_043_805_536_178_392n - 83_828_492_729_546n - 71_319_721_145_024n,
    );
    // The market priced haSUI at 1.0852 SUI that day.
    expect(rateOf(parts)).toBeCloseTo(1.08490250447, 10);
  });

  it('names the path of a missing field', () => {
    const json = fixture();
    delete json.spring.storage.total_sui_supply;
    delete json.haedal.total_unstaked;
    expect(() => springRate(json.spring)).toThrow(/spring\.storage\.total_sui_supply/);
    expect(() => haedalRate(json.haedal)).toThrow(/haedal\.total_unstaked/);
  });

  it('rejects a state that does not describe a sane rate', () => {
    expect(() => rateOf({ base: 10n, tokens: 0n })).toThrow(/is not a rate/);
    expect(() => rateOf({ base: -5n, tokens: 10n })).toThrow(/is not a rate/);
    expect(() => rateOf({ base: 9n, tokens: 10n })).toThrow(/outside 1\.\.2/);
    expect(() => rateOf({ base: 30n, tokens: 10n })).toThrow(/outside 1\.\.2/);
    expect(rateOf({ base: 11n, tokens: 10n })).toBe(1.1);
  });
});

describe('token rate history', () => {
  const SSUI = '0xspring::spring_sui::SPRING_SUI';
  const HASUI = '0xhaedal::hasui::HASUI';
  const SUI = '0x2::sui::SUI';
  const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);

  let db: Db & { close(): Promise<void> };
  let store: SnapshotStore;
  beforeAll(async () => {
    db = await openTestDb();
  });
  afterAll(() => db.close());
  beforeEach(async () => {
    await db.query('DROP SCHEMA public CASCADE');
    await db.query('CREATE SCHEMA public');
    await migrate(db, { timescale: 'skip' });
    store = new SnapshotStore(db);
  });

  const pass = (atMs: number, tokenRates: TokenRate[]) => {
    const snapshot: Snapshot = {
      takenAtMs: atMs,
      reserves: [],
      coins: {},
      tokenRates,
      markets: [],
      pairModes: [],
      chain: null,
      problems: [],
    };
    return store.save(snapshot, { takenAt: new Date(atMs), durationMs: 1 });
  };
  const rate = (coinType: string, value: number): TokenRate => ({
    coinType,
    baseCoinType: SUI,
    rate: value,
    apr: null,
    aprFromMs: null,
    aprToMs: null,
  });
  const rows = async () =>
    (await db.query<any>('SELECT coin_type, valid_from, base_coin_type, rate FROM token_rate ORDER BY coin_type, valid_from')).rows;

  it('writes a rate when it is first seen and again only when it changes', async () => {
    expect((await pass(T0, [rate(SSUI, 1.03), rate(HASUI, 1.08)])).tokenRateChanges).toBe(2);
    expect((await pass(T0 + 60_000, [rate(SSUI, 1.03), rate(HASUI, 1.08)])).tokenRateChanges).toBe(0);
    expect((await pass(T0 + 120_000, [rate(SSUI, 1.0301), rate(HASUI, 1.08)])).tokenRateChanges).toBe(1);
    expect(await rows()).toEqual([
      { coin_type: HASUI, valid_from: new Date(T0), base_coin_type: SUI, rate: 1.08 },
      { coin_type: SSUI, valid_from: new Date(T0), base_coin_type: SUI, rate: 1.03 },
      { coin_type: SSUI, valid_from: new Date(T0 + 120_000), base_coin_type: SUI, rate: 1.0301 },
    ]);
  });

  it('remembers the last stored rate across a restart', async () => {
    await pass(T0, [rate(SSUI, 1.03)]);
    store = new SnapshotStore(db);
    expect((await pass(T0 + 60_000, [rate(SSUI, 1.03)])).tokenRateChanges).toBe(0);
    expect(await rows()).toHaveLength(1);
  });
});
