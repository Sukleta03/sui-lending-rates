import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ObjectError } from '@mysten/sui/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SuiGrpcClient } from '../src/chain/client.ts';
import type { VaultSnapshot } from '../src/model.ts';
import { swapCostAt, swapLimitOf } from '../src/site/swap-costs.ts';
import { forgetSwapQuotes, restoreSwapQuotes, swapQuotes } from '../src/site/swap-quotes.ts';
import type { SiteLeg, SiteSwap } from '../src/site/types.ts';
import { EMBER_ATOMIC_COIN as USDC, EMBER_ATOMIC_ID, EMBER_CONFIG_ID, emberAccountId, emberCollectedId, emberFieldId, readShareWays, type ShareWay } from '../src/swaps/ember.ts';
import type { SwapQuoter } from '../src/swaps/quotes.ts';

const EEARN = '0x34469c8accdd673df02600265cbbad3688577f0e716866e257f88d448d463492::eearn::EEARN';
const PPLUS = '0x42e5438786f4d40f9e29c79baa18a10fa646a1fbc52aefbb51861376b7e2f835::pplus::PPLUS';
const USDT = '0xb::usdt::USDT';
const id = (n: number) => `0x${String(n).padStart(64, '0')}`;
const [EARN_VAULT, PPLUS_VAULT, CONFIGS, OBLIGATION, MARKET] = [id(1), id(2), id(3), id(4), id(5)];
/** 2026-12-22 03:00 UTC, more than a day after the last sale counted below. */
const NOW = 1_797_908_400_000;

/** The objects as read from mainnet on 2026-12-22, cut to what the reader takes. */
function chain(): Map<string, unknown> {
  const vault = (rate: string, supply: string, accounts: string) => ({
    paused: false,
    max_tvl: accounts === id(11) ? '15000000000000' : '20000000000000',
    blacklisted: [],
    rate: { value: rate },
    receipt_token_treasury_cap: { total_supply: { value: supply } },
    accounts: { id: accounts },
  });
  const config = {
    whitelisted: true,
    fee_percentage: '2000000',
    holdback_percentage: '100000000',
    max_capacity_percentage: '500000000',
    max_utilization_percentage: '900000000',
    max_held_value_absolute: '5000000000000',
    min_swap_gross: '100000000',
    epoch_started_at: '1797442015363',
    epoch_used_amount: '112127011',
    fee_multiplier_curve: [
      { multiplier: '2500000000', threshold: '500000000' },
      { multiplier: '5000000000', threshold: '800000000' },
    ],
  };
  const strategy = (name: string) => emberFieldId(EMBER_ATOMIC_ID, `al_strategy_suilend_${name}`);
  const reserves = Array.from({ length: 8 }, () => ({}));
  reserves[7] = {
    available_amount: '11584728175449',
    borrowed_amount: { value: '14415463344518692619235702649826' },
    unclaimed_spread_fees: { value: '2264612495832096774058654517' },
    ctoken_supply: '23031503914591',
  };
  return new Map<string, unknown>([
    [EMBER_CONFIG_ID, { pause_non_admin_operations: false }],
    [EMBER_ATOMIC_ID, {
      paused_withdrawals: false,
      strategy_kind: 1,
      balance: '0',
      total_shares: '705157484225',
      rate: { value: '979291894' },
      ember_share_configs: { id: CONFIGS },
      redemption_active_sources: { contents: [EARN_VAULT, PPLUS_VAULT] },
    }],
    [EARN_VAULT, vault('935746060', '9112101378640', id(11))],
    [PPLUS_VAULT, vault('959756305', '6952349017768', id(12))],
    ['config of eEARN', { name: EARN_VAULT, value: { ...config } }],
    ['config of PPLUS', { name: PPLUS_VAULT, value: { ...config } }],
    [strategy('obligation_id'), { value: OBLIGATION }],
    [strategy('market_id'), { value: MARKET }],
    [strategy('reserve_idx'), { value: '7' }],
    [emberCollectedId(EARN_VAULT), { value: '0' }],
    [OBLIGATION, { deposits: [{ reserve_array_index: '7', deposited_ctoken_amount: '639588161924' }] }],
    [MARKET, { reserves }],
  ]);
}

function client(objects: Map<string, unknown>): SuiGrpcClient {
  return {
    getObjects: async ({ objectIds }: { objectIds: string[] }) => ({
      objects: objectIds.map((objectId) => (objects.has(objectId) ? { json: objects.get(objectId) } : new ObjectError('notExists', `object ${objectId} not found`, { reason: 'notFound' }))),
    }),
    listDynamicFields: async () => ({
      dynamicFields: ['config of eEARN', 'config of PPLUS'].map((fieldId) => ({ fieldId, name: { type: '0x2::object::ID' } })),
      hasNextPage: false,
      cursor: null,
    }),
  } as unknown as SuiGrpcClient;
}

const share = (vaultId: string, shareCoinType: string) => ({ provider: 'ember', vaultId, depositCoinType: USDC, shareCoinType }) as VaultSnapshot;
const vaults = [share(EARN_VAULT, EEARN), share(PPLUS_VAULT, PPLUS)];
const decimals = async (types: string[]) => new Map(types.map((type) => [type, 6]));
const read = (objects: Map<string, unknown>) => readShareWays(client(objects), vaults, new Set([EEARN, PPLUS]), decimals, NOW);
const change = (objects: Map<string, unknown>, objectId: string, fields: object) => objects.set(objectId, { ...(objects.get(objectId) as object), ...fields });

describe('Ember mint and Atomic reader', () => {
  it('finds the room to mint and the largest sale Atomic takes now', async () => {
    const { ways, problems } = await read(chain());
    expect(problems).toEqual([]);
    const [earn, pplus] = ways;
    // 15M cap less 9,112,101.38 eEARN at 0.935746060 shares a USDC.
    expect(earn!.mintRoom).toBeCloseTo(5_262_207, 0);
    expect(pplus!.mintRoom).toBeCloseTo(12_756_131, 0);
    for (const way of ways) {
      // 90% of 705,157.48 shares at 0.979291894: the reserve's cash, 721,966, is above what it pays.
      expect(way.atomic!.max).toBeCloseTo(648_061.87, 1);
      expect(way.atomic!.holdback).toBe(0.1);
      expect(way.atomic!.min).toBe(100);
      expect(way.atomic!.tiers.map((tier) => tier.fee)).toEqual([0.002, 0.005, 0.01]);
      expect(way.atomic!.tiers[1]!.from).toBeCloseTo(360_034.37, 1);
      expect(way.atomic!.tiers[2]!.from).toBeCloseTo(576_055, 0);
    }
  });

  it('reads nothing when no market lists a share', async () => {
    const none = await readShareWays({} as SuiGrpcClient, vaults, new Set([USDC]), decimals, NOW);
    expect(none).toEqual({ ways: [], problems: [] });
  });

  it('takes the shares Atomic holds and waits to redeem off the limit, and starts the fee higher', async () => {
    const objects = chain();
    // 200,000 eEARN bought and 100,000 more queued in the source vault.
    objects.set(emberCollectedId(EARN_VAULT), { value: '200000000000' });
    objects.set(emberAccountId(id(11), EMBER_ATOMIC_ID), { value: { total_pending_withdrawal_shares: '100000000000' } });
    const earn = (await read(objects)).ways[0]!.atomic!;
    const held = 300_000 / 0.93574606;
    expect(earn.max).toBeCloseTo(648_061.87 - held, 0);
    expect(earn.tiers[1]!.from).toBeCloseTo(360_034.37 - held, 0);
  });

  it('keeps the day’s sales under their part of the source vault', async () => {
    const objects = chain();
    const field = objects.get('config of eEARN') as { value: object };
    // 2% of the source vault's 9,737,792 USDC is 194,756; 50,000 of it is used up since an hour ago.
    objects.set('config of eEARN', { ...field, value: { ...field.value, max_capacity_percentage: '20000000', epoch_started_at: String(NOW - 3_600_000), epoch_used_amount: '50000000000' } });
    expect((await read(objects)).ways[0]!.atomic!.max).toBeCloseTo(144_756, 0);
  });

  it('pays no more at once than the reserve has in cash', async () => {
    const objects = chain();
    // A fifth of the cTokens: about 144,393 USDC, all of it at the lowest fee.
    change(objects, OBLIGATION, { deposits: [{ reserve_array_index: '7', deposited_ctoken_amount: '127917632385' }] });
    const way = (await read(objects)).ways[0]!.atomic!;
    expect(way.max * 0.898).toBeCloseTo(144_393, 0);
    expect(way.tiers).toEqual([{ from: 0, fee: 0.002 }]);
  });

  it('closes the mint on a pause, a deposit list or a full vault, and leaves Atomic be', async () => {
    for (const closed of [
      (objects: Map<string, unknown>) => objects.set(emberFieldId(EARN_VAULT, 'paused_deposits'), { value: true }),
      (objects: Map<string, unknown>) => objects.set(emberFieldId(EARN_VAULT, 'deposit_user_list'), { value: [id(9)] }),
      (objects: Map<string, unknown>) => change(objects, EARN_VAULT, { max_tvl: '1000000' }),
    ]) {
      const objects = chain();
      closed(objects);
      const [earn, pplus] = (await read(objects)).ways;
      expect(earn!.mintRoom).toBe(0);
      expect(earn!.atomic).not.toBeNull();
      expect(pplus!.mintRoom).toBeGreaterThan(0);
    }
  });

  it('sells nothing to a paused Atomic, or from a source vault that cannot be redeemed', async () => {
    const paused = chain();
    change(paused, EMBER_ATOMIC_ID, { paused_withdrawals: true });
    expect((await read(paused)).ways.map((way) => [way.atomic, way.mintRoom > 0])).toEqual([[null, true], [null, true]]);

    const source = chain();
    source.set(emberFieldId(EARN_VAULT, 'paused_withdrawals'), { value: true });
    expect((await read(source)).ways.map((way) => way.atomic === null)).toEqual([true, false]);

    const protocol = chain();
    protocol.set(EMBER_CONFIG_ID, { pause_non_admin_operations: true });
    expect((await read(protocol)).ways.map((way) => [way.atomic, way.mintRoom])).toEqual([[null, 0], [null, 0]]);
  });

  it('reports a reserve it cannot read and keeps the mint', async () => {
    const objects = chain();
    objects.delete(MARKET);
    const { ways, problems } = await read(objects);
    expect(problems).toEqual([expect.stringMatching(/ember atomic not read: .*not found/)]);
    expect(ways.map((way) => [way.atomic, way.mintRoom > 0])).toEqual([[null, true], [null, true]]);
  });
});

function leg(overrides: Partial<SiteLeg>): SiteLeg {
  return {
    protocol: 'suilend',
    coinType: USDC,
    symbol: 'USDC',
    kind: 'stablecoin',
    priceUsd: 1,
    supplyApr: 0.02,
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
const rates = {
  legs: [leg({}), leg({ coinType: USDT, symbol: 'USDT' }), leg({ coinType: EEARN, symbol: 'eEARN', kind: 'yield-dollar', tokenApr: 0.1, supplyApr: 0, borrowRoomUsd: 0 })],
  pairs: [],
};
const tokenRates = [{ coinType: EEARN, baseCoinType: USDC, rate: 1, apr: 0.1, aprFromMs: null, aprToMs: null }];
/** eEARN is sold for 1% less on the DEX than it is worth and has no route above $5,000; other swaps cost 0.04%. */
const quoter: SwapQuoter = {
  async quote(from, to, amountIn) {
    if (from !== EEARN && to !== EEARN) return (amountIn * 9996n) / 10_000n;
    return amountIn > 5_000_000_000n ? null : (amountIn * 99n) / 100n;
  },
};
const way = (overrides: Partial<ShareWay> = {}): ShareWay => ({
  shareCoinType: EEARN,
  depositCoinType: USDC,
  mintRoom: 5_000_000,
  atomic: { holdback: 0.1, tiers: [{ from: 0, fee: 0.002 }, { from: 360_000, fee: 0.005 }], min: 100, max: 600_000, cash: 720_000 },
  ...overrides,
});
const quotes = async (ways: ShareWay[]) => {
  const { swaps } = await swapQuotes(rates, () => 6, tokenRates, quoter, 1_000, Infinity, ways);
  return (from: string, to: string) => swaps!.find((swap) => swap.fromCoinType === from && swap.toCoinType === to)!;
};

describe('swaps by a share’s own way', () => {
  beforeEach(() => forgetSwapQuotes());

  it('mints for nothing up to the room, over the DEX quote', async () => {
    const swap = (await quotes([way()]))(USDC, EEARN);
    expect(swap.via).toBe('mint');
    expect(swap.paidAtOnce).toBeUndefined();
    expect(swapLimitOf(swap)).toBe(5_000_000);
    expect(swap.noRouteUsd).toBe(5_000_001);
    expect(swapCostAt(swap, 4_000_000)).toBe(0);
    expect(swap.dex!.costs.length).toBeGreaterThan(0);
    expect(swap.dex!.noRouteUsd).not.toBeNull();
  });

  it('sells to Atomic in dollars paid at once, at the fee of the step reached', async () => {
    const swap = (await quotes([way()]))(EEARN, USDC);
    expect(swap.via).toBe('atomic');
    expect(swap.reserveUsd).toBeGreaterThan(swap.costs.at(-1)![0]);
    expect(swap.paidAtOnce).toBeCloseTo(0.898, 12);
    expect(swap.minUsd).toBeCloseTo(100, 9);
    // 600,000 at 89.5% paid at once.
    expect(swapLimitOf(swap)).toBeCloseTo(537_000, -1);
    // The first step ends at 360,000 sold, 323,280 paid.
    expect(swapCostAt(swap, 323_000)).toBeCloseTo(0.002 / 0.898, 12);
    expect(swapCostAt(swap, 324_000)).toBeCloseTo(0.005 / 0.895, 12);
    expect(swap.dex!.noRouteUsd).not.toBeNull();
  });

  it('adds the DEX leg to or from another coin, and its limit', async () => {
    const of = await quotes([way()]);
    const bridge = of(USDC, USDT).costs[0]![1];
    expect(bridge).toBeGreaterThan(0);
    const into = of(USDT, EEARN);
    expect(into.via).toBe('mint');
    expect(swapCostAt(into, 1_000)).toBeCloseTo(of(USDT, USDC).costs[0]![1], 12);
    // The stablecoin swap is quoted to $10M, the mint takes $5M.
    expect(swapLimitOf(into)).toBe(5_000_000);
    const out = of(EEARN, USDT);
    expect(out.via).toBe('atomic');
    expect(swapCostAt(out, 1_000)).toBeCloseTo(0.002 / 0.898 + bridge, 12);
  });

  it('keeps the DEX quote alone where the way is closed or takes under $1,000', async () => {
    const closed = await quotes([way({ mintRoom: 0, atomic: null })]);
    expect(closed(USDC, EEARN).via).toBeUndefined();
    expect(closed(EEARN, USDC).via).toBeUndefined();
    forgetSwapQuotes();
    const small = await quotes([way({ mintRoom: 999, atomic: { holdback: 0.1, tiers: [{ from: 0, fee: 0.002 }], min: 100, max: 1_100, cash: 1_100 } })]);
    expect(small(USDC, EEARN).via).toBeUndefined();
    expect(small(EEARN, USDC).via).toBeUndefined();
  });

  it('leaves the DEX quote alone where a DEX takes more', async () => {
    const drained = await quotes([way({ mintRoom: 1_500, atomic: { holdback: 0.1, tiers: [{ from: 0, fee: 0.002 }], min: 100, max: 2_000, cash: 2_000 } })]);
    expect(drained(USDC, EEARN).via).toBeUndefined();
    expect(swapLimitOf(drained(EEARN, USDC))).toBeGreaterThan(2_000);
  });

  it('takes the DEX quote back out of a written file after a restart', async () => {
    const of = await quotes([way()]);
    const written: SiteSwap[] = [of(USDC, EEARN), of(EEARN, USDC)];
    const folder = mkdtempSync(join(tmpdir(), 'ember-ways-'));
    try {
      const path = join(folder, 'rates.json');
      writeFileSync(path, JSON.stringify({ swaps: written }));
      forgetSwapQuotes();
      restoreSwapQuotes(path, 2_000);
      const { swaps } = await swapQuotes(rates, () => 6, tokenRates, quoter, 2_000, 0);
      expect(swaps).toEqual(written.map((swap) => ({ fromCoinType: swap.fromCoinType, toCoinType: swap.toCoinType, ...swap.dex, quotedAtMs: 1_000 })));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
