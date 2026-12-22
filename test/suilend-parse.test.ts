import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MoveJsonError } from '../src/chain/json.ts';
import { parseSuilendMarketInfo, parseSuilendMarketReserves, parseSuilendReserve } from '../src/protocols/suilend/parse.ts';
import { suilendReserveToSnapshot, type SuilendMarketContext } from '../src/protocols/suilend/reserve.ts';

/** The SUI reserve of the Suilend main market, captured from mainnet over gRPC on 2026-12-08. */
function suiReserveJson(): Record<string, any> {
  return JSON.parse(readFileSync(new URL('./fixtures/suilend-reserve-sui.json', import.meta.url), 'utf8'));
}

const MARKET = { id: '0xmarket', label: 'MAIN_POOL' };
const SSUI = '0x83556891f4a0f233ce7b05cfe7f957d4020492a34f5405b2cb9377d060bef4bf::spring_sui::SPRING_SUI';

/** Market state around the fixture at capture time: sSUI, the reward coin, was priced like SUI. */
const CAPTURE: SuilendMarketContext = {
  nowMs: 1_796_766_853_034,
  rewardCoins: new Map([[SSUI, { decimals: 9, priceUsd: 0.59146674 }]]),
};

describe('parseSuilendReserve', () => {
  it('reads the fields of a real reserve', () => {
    const raw = parseSuilendReserve(suiReserveJson());
    expect(raw.coinType).toBe('0000000000000000000000000000000000000000000000000000000000000002::sui::SUI');
    expect(raw.mintDecimals).toBe(9);
    expect(raw.price).toBe(591_466_740_000_000_000n);
    expect(raw.smoothedPrice).toBe(592_395_660_000_000_000n);
    expect(raw.availableAmount).toBe(22_252_826_899_000_239n);
    expect(raw.borrowedAmount).toBe(27_429_515_920_595_800_211_677_093_559_523_369n);
    expect(raw.unclaimedSpreadFees).toBe(1_500_682_526_193_761_087_628_431_490_854n);
    expect(raw.interestLastUpdateTimestampS).toBe(1_796_766_853);
    expect(raw.priceLastUpdateTimestampS).toBe(1_796_766_853);
  });

  it('reads the config, decoding the base64 utilization breakpoints', () => {
    const { config } = parseSuilendReserve(suiReserveJson());
    expect(config.interestRateUtils).toEqual([0, 75, 85, 100]);
    expect(config.interestRateAprs).toEqual([100n, 300n, 1_800n, 30_000n]);
    expect(config.openLtvPct).toBe(70);
    expect(config.closeLtvPct).toBe(75);
    expect(config.borrowWeightBps).toBe(10_000n);
    expect(config.depositLimit).toBe(100_000_000_000_000_000n);
    expect(config.borrowLimit).toBe(80_000_000_000_000_000n);
    expect(config.depositLimitUsd).toBe(600_000_000n);
    expect(config.borrowLimitUsd).toBe(190_000_000n);
    expect(config.liquidationBonusBps).toBe(300n);
    expect(config.borrowFeeBps).toBe(1n);
    expect(config.spreadFeeBps).toBe(2_000n);
    expect(config.isolated).toBe(false);
  });

  it('reads the reward managers, dropping closed slots', () => {
    const raw = parseSuilendReserve(suiReserveJson());
    expect(raw.ctokenSupply).toBe(47_191_547_858_726_683n);
    expect(raw.cumulativeBorrowRate).toBe(1_169_296_103_858_056_935n);
    expect(raw.depositRewards.totalShares).toBe(46_735_385_267_603_703n);
    expect(raw.borrowRewards.totalShares).toBe(23_457_948_062_770_939n);
    // The fixture holds a finished program, a closed slot (null) and the running program.
    expect(raw.depositRewards.poolRewards).toEqual([
      { coinType: SSUI.slice(2), startTimeMs: 1_780_963_200_000, endTimeMs: 1_782_172_800_000, totalRewards: 13_550_662_080_000n },
      { coinType: SSUI.slice(2), startTimeMs: 1_796_688_000_000, endTimeMs: 1_797_897_600_000, totalRewards: 6_628_571_162_000n },
    ]);
    expect(raw.borrowRewards.poolRewards).toHaveLength(2);
    expect(raw.borrowRewards.poolRewards[1]!.totalRewards).toBe(20_133_615_850_000n);
  });

  it('values the running reward programs of the real reserve', () => {
    const snapshot = suilendReserveToSnapshot(MARKET, parseSuilendReserve(suiReserveJson()), CAPTURE);
    // Both programs pay sSUI for 14 days; sSUI was priced like SUI, at $0.59146674.
    const supplied = 22_252_826.899 + 27_429_515.9206 - 1_500.6825;
    const depositStakedUsd = 46_735_385.2676 * (supplied / 47_191_547.8587) * 0.59146674;
    const borrowStakedUsd = 23_457_948.0628 * 1.169296103858 * 0.59146674;
    const supplyRewardApr = ((6_628.571162 / 14) * 365 * 0.59146674) / depositStakedUsd;
    const borrowRewardApr = ((20_133.61585 / 14) * 365 * 0.59146674) / borrowStakedUsd;

    expect(snapshot.supplyRewards).toEqual([
      {
        coinType: SSUI,
        apr: expect.any(Number),
        startsAtMs: 1_796_688_000_000,
        endsAtMs: 1_797_897_600_000,
        // 6,628.57 sSUI over 14 days, in raw units per year.
        emissionRawPerYear: expect.closeTo((6_628_571_162_000 / 14) * 365, 0),
        budgetRaw: 6_628_571_162_000,
        line: `suilend|${MARKET.id}|${snapshot.coinType}|supply|${SSUI}`,
      },
    ]);
    expect(snapshot.supplyRewardApr).toBeCloseTo(supplyRewardApr, 8);
    expect(snapshot.borrowRewardApr).toBeCloseTo(borrowRewardApr, 8);
    // suilend.fi showed 1.44% supply and 0.56% borrow for SUI at the time of the capture.
    expect(snapshot.supplyApr + snapshot.supplyRewardApr).toBeCloseTo(0.0144, 4);
    expect(snapshot.borrowApr - snapshot.borrowRewardApr).toBeCloseTo(0.0056, 4);
  });

  it('produces the expected snapshot for the real reserve', () => {
    const snapshot = suilendReserveToSnapshot(MARKET, parseSuilendReserve(suiReserveJson()), CAPTURE);
    expect(snapshot.coinType).toBe(
      '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI',
    );
    expect(snapshot.priceUsd).toBeCloseTo(0.59146674, 10);
    expect(snapshot.available).toBeCloseTo(22_252_826.899, 3);
    expect(snapshot.borrowed).toBeCloseTo(27_429_515.9206, 3);
    expect(snapshot.supplied).toBeCloseTo(22_252_826.899 + 27_429_515.9206 - 1_500.6825, 2);
    // utilization 0.5521 sits on the first curve segment: 1% + u / 0.75 * 2%.
    const utilization = 27_429_515.9206 / (27_429_515.9206 + 22_252_826.899);
    expect(snapshot.utilization).toBeCloseTo(utilization, 9);
    expect(snapshot.borrowApr).toBeCloseTo(0.01 + (utilization / 0.75) * 0.02, 9);
    expect(snapshot.supplyApr).toBeCloseTo((0.01 + (utilization / 0.75) * 0.02) * utilization * 0.8, 9);
    // Caps: 100M SUI and $600M to deposit, 80M SUI and $190M to borrow; idle liquidity binds.
    expect(snapshot.depositCapacity).toBeCloseTo(100_000_000 - snapshot.supplied, 2);
    expect(snapshot.borrowCapacity).toBeCloseTo(22_252_826.899, 3);
    expect(snapshot.supplyCap).toBe(100_000_000);
    expect(snapshot.borrowCap).toBe(80_000_000);
    expect(snapshot.supplyCapUsd).toBe(600_000_000);
    expect(snapshot.borrowCapUsd).toBe(190_000_000);
    // The borrower loses the liquidator's 3% and the protocol's 3.99%.
    expect(snapshot.liquidationBonus).toBeCloseTo(0.03, 12);
    expect(snapshot.liquidationPenalty).toBeCloseTo(0.0699, 12);
    expect(snapshot.liquidationTakes).toEqual({ share: 0.2, of: 'debt' });
    // SUI/USD's Pyth feed id.
    expect(snapshot.priceSource).toBe('pyth:23d7315113f5b1d3ba7a83604c44b94d79f4fd69af77f804fc7f920a6dc65744');
    expect(snapshot.borrowIndex).toBeCloseTo(1.169296103858, 9);
    expect(snapshot.supplyIndex).toBeCloseTo(snapshot.supplied / 47_191_547.8587, 9);
    expect(snapshot.protocolFees).toBeCloseTo(1_500.6825, 3);
    expect(snapshot.priceSmoothedUsd).toBeGreaterThan(0.5);
  });

  it('ignores fields it does not use', () => {
    const json = suiReserveJson();
    json.some_future_field = { nested: true };
    json.config.element.another_new_knob = '7';
    expect(() => parseSuilendReserve(json)).not.toThrow();
  });

  it('names the path of a missing field', () => {
    const json = suiReserveJson();
    delete json.config.element.spread_fee_bps;
    expect(() => parseSuilendReserve(json)).toThrow(MoveJsonError);
    expect(() => parseSuilendReserve(json)).toThrow(/reserve\.config\.element\.spread_fee_bps/);
  });

  it('refuses a retyped field', () => {
    const json = suiReserveJson();
    json.available_amount = '-5';
    expect(() => parseSuilendReserve(json)).toThrow(/available_amount: expected unsigned integer/);
  });

  it('names the path of a broken reward slot', () => {
    const json = suiReserveJson();
    delete json.borrows_pool_reward_manager.pool_rewards[2].total_rewards;
    expect(() => parseSuilendReserve(json)).toThrow(
      /reserve\.borrows_pool_reward_manager\.pool_rewards\[2\]\.total_rewards/,
    );
  });

  it('refuses an empty config cell', () => {
    const json = suiReserveJson();
    json.config.element = null;
    expect(() => parseSuilendReserve(json)).toThrow(/config\.element: expected object, got null/);
  });
});

describe('parseSuilendMarketReserves', () => {
  it('parses every reserve and reports the index of a broken one', () => {
    const market = { reserves: [suiReserveJson(), suiReserveJson()] };
    expect(parseSuilendMarketReserves(market)).toHaveLength(2);
    delete (market.reserves[1] as Record<string, unknown>).price;
    expect(() => parseSuilendMarketReserves(market)).toThrow(/market\.reserves\[1\]\.price/);
  });

  it('refuses a market without a reserves array', () => {
    expect(() => parseSuilendMarketReserves({})).toThrow(/market\.reserves: expected array/);
  });
});

describe('parseSuilendMarketInfo', () => {
  const marketJson = () => ({
    reserves: [],
    obligations: { id: '0x1', size: '150609' },
    bad_debt_usd: { value: '2500000000000000000' },
    rate_limiter: {
      config: { max_outflow: '5000000', window_duration: '3600' },
      prev_qty: { value: '100000000000000000000' },
      cur_qty: { value: '0' },
      window_start: '1796766000',
    },
  });

  it('reads the position count, the bad debt and the outflow limiter', () => {
    expect(parseSuilendMarketInfo(marketJson())).toEqual({
      obligationCount: 150_609,
      badDebtUsd: 2_500_000_000_000_000_000n,
      rateLimiter: {
        maxOutflowUsd: 5_000_000n,
        windowDurationS: 3600,
        prevQty: 100_000_000_000_000_000_000n,
        curQty: 0n,
        windowStartS: 1_796_766_000,
      },
    });
  });

  it('names the path of a missing field', () => {
    const json: Record<string, any> = marketJson();
    delete json.rate_limiter.config.max_outflow;
    expect(() => parseSuilendMarketInfo(json)).toThrow(/market\.rate_limiter\.config\.max_outflow/);
  });
});
