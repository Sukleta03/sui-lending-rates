import { describe, expect, it } from 'vitest';
import { canonicalCoinType } from '../src/chain/coin-type.ts';
import { decimalToNumber, WAD } from '../src/math/fixed.ts';
import { MAX_PRICE_AGE_MS } from '../src/math/time.ts';
import {
  rewardCoinsOf,
  suilendMarketSnapshots,
  suilendMarketToSnapshots,
  suilendOutflowUsedUsd,
  suilendRateModel,
  suilendSnapshots,
  suilendReserveToSnapshot,
  type SuilendMarketContext,
  type SuilendMarketInfoRaw,
  type SuilendPoolRewardRaw,
  type SuilendReserveRaw,
} from '../src/protocols/suilend/reserve.ts';

const MARKET = { id: '0xmarket', label: 'TEST_POOL' };
const USDC = 10n ** 6n;
const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const USDC_COIN = canonicalCoinType('0xdba3::usdc::USDC');
const REWARD_COIN = canonicalCoinType('0xaa::reward::REWARD');
const MEME_COIN = canonicalCoinType('0xbb::meme::MEME');

/** A stablecoin-like reserve: 600k idle, 400k borrowed, 1k of unclaimed fees, no rewards. */
function usdcReserve(): SuilendReserveRaw {
  return {
    coinType: 'dba3::usdc::USDC',
    mintDecimals: 6,
    priceIdentifier: 'eaa020c61cc479712813461ce153894a96a6c00b21ed0cfc2798d1f9a9e9c94a',
    price: WAD,
    smoothedPrice: (WAD * 101n) / 100n,
    priceLastUpdateTimestampS: 1_799_999_990,
    availableAmount: 600_000n * USDC,
    // 999k supplied against 900k receipt tokens: one receipt token is worth 1.11 USDC.
    ctokenSupply: 900_000n * USDC,
    borrowedAmount: 400_000n * USDC * WAD,
    cumulativeBorrowRate: 2n * WAD,
    unclaimedSpreadFees: 1_000n * USDC * WAD,
    interestLastUpdateTimestampS: 1_800_000_000,
    config: {
      openLtvPct: 77,
      closeLtvPct: 80,
      borrowWeightBps: 10_000n,
      depositLimit: 2_000_000n * USDC,
      borrowLimit: 500_000n * USDC,
      liquidationBonusBps: 300n,
      protocolLiquidationFeeBps: 199n,
      depositLimitUsd: 1_500_000n,
      borrowLimitUsd: 450_000n,
      interestRateUtils: [0, 80, 100],
      interestRateAprs: [200n, 1_000n, 5_000n],
      borrowFeeBps: 10n,
      spreadFeeBps: 2_000n,
      isolated: false,
    },
    // Half of the receipt tokens earn rewards: 450k * 1.11 * $1 = $499,500.
    depositRewards: { totalShares: 450_000n * USDC, poolRewards: [] },
    // 200k debt shares at a borrow index of 2: $400,000.
    borrowRewards: { totalShares: 200_000n * USDC, poolRewards: [] },
  };
}

/** A program paying `tokens` reward coins (9 decimals) over ten days around NOW. */
function runningReward(tokens: bigint, coinType = REWARD_COIN): SuilendPoolRewardRaw {
  return {
    coinType,
    startTimeMs: NOW - 5 * DAY,
    endTimeMs: NOW + 5 * DAY,
    totalRewards: tokens * 10n ** 9n,
  };
}

/** The reward coin is worth $2. */
function context(): SuilendMarketContext {
  return { nowMs: NOW, rewardCoins: new Map([[REWARD_COIN, { decimals: 9, priceUsd: 2 }]]) };
}

function snapshotOf(raw: SuilendReserveRaw) {
  return suilendReserveToSnapshot(MARKET, raw, context());
}

describe('suilendReserveToSnapshot', () => {
  it('scales balances and derives supply net of unclaimed fees', () => {
    const snapshot = snapshotOf(usdcReserve());
    expect(snapshot.available).toBe(600_000);
    expect(snapshot.borrowed).toBe(400_000);
    expect(snapshot.supplied).toBe(999_000);
    expect(snapshot.priceUsd).toBe(1);
    expect(snapshot.priceTrusted).toBe(true);
  });

  it('computes utilization and rates from the curve', () => {
    const snapshot = snapshotOf(usdcReserve());
    expect(snapshot.utilization).toBeCloseTo(0.4, 12);
    expect(snapshot.borrowApr).toBeCloseTo(0.06, 12);
    expect(snapshot.supplyApr).toBeCloseTo(0.06 * 0.4 * 0.8, 12);
    expect(snapshot.borrowApy).toBeGreaterThan(snapshot.borrowApr);
    expect(snapshot.supplyApy).toBeGreaterThan(snapshot.supplyApr);
  });

  it('takes the tighter of the token cap and the USD cap at the upper price', () => {
    const snapshot = snapshotOf(usdcReserve());
    // USD caps bind: 1.5M / 1.01 - 999k supplied, 450k / 1.01 - 400k borrowed.
    expect(snapshot.depositCapacity).toBeCloseTo(1_500_000 / 1.01 - 999_000, 4);
    expect(snapshot.borrowCapacity).toBeCloseTo(450_000 / 1.01 - 400_000, 4);
  });

  it('limits borrow capacity by idle liquidity when caps are loose', () => {
    const raw = usdcReserve();
    raw.config.borrowLimit = 10_000_000n * USDC;
    raw.config.borrowLimitUsd = 10_000_000n;
    expect(snapshotOf(raw).borrowCapacity).toBe(600_000);
  });

  it('reports zero capacity once a cap is exceeded', () => {
    const raw = usdcReserve();
    raw.config.depositLimit = 500_000n * USDC;
    expect(snapshotOf(raw).depositCapacity).toBe(0);
  });

  it('converts risk parameters to fractions', () => {
    const snapshot = snapshotOf(usdcReserve());
    expect(snapshot.openLtv).toBe(0.77);
    expect(snapshot.liquidationThreshold).toBe(0.8);
    expect(snapshot.liquidationBonus).toBe(0.03);
    expect(snapshot.borrowWeight).toBe(1);
    expect(snapshot.priceSource).toBe('pyth:eaa020c61cc479712813461ce153894a96a6c00b21ed0cfc2798d1f9a9e9c94a');
    expect(snapshot.borrowFee).toBe(0.001);
    expect(snapshot.isolated).toBe(false);
  });

  it('names no price source for a reserve that is closed, or is never collateral or debt', () => {
    const closed = usdcReserve();
    closed.config.depositLimit = 0n;
    expect(snapshotOf(closed)).not.toHaveProperty('priceSource');
    const rewardsOnly = usdcReserve();
    rewardsOnly.config.closeLtvPct = 0;
    rewardsOnly.config.borrowLimit = 0n;
    expect(snapshotOf(rewardsOnly)).not.toHaveProperty('priceSource');
  });

  it('does not trust the price of a reserve whose deposit cap is zero', () => {
    const raw = usdcReserve();
    raw.config.depositLimitUsd = 0n;
    const snapshot = snapshotOf(raw);
    expect(snapshot.priceTrusted).toBe(false);
    expect(snapshot.depositCapacity).toBe(0);
  });

  it('does not trust a price older than a day, nor value rewards with it', () => {
    const raw = usdcReserve();
    raw.depositRewards.poolRewards = [runningReward(1_000n)];
    raw.priceLastUpdateTimestampS = (NOW - MAX_PRICE_AGE_MS - 1_000) / 1000;
    const snapshot = snapshotOf(raw);
    expect(snapshot.priceTrusted).toBe(false);
    expect(snapshot.supplyRewards[0]!.apr).toBeNull();
    expect(snapshot.supplyRewardApr).toBe(0);
  });

  it('carries identity and the update timestamps', () => {
    const snapshot = snapshotOf(usdcReserve());
    expect(snapshot.protocol).toBe('suilend');
    expect(snapshot.marketId).toBe('0xmarket');
    expect(snapshot.marketLabel).toBe('TEST_POOL');
    expect(snapshot.coinType).toBe(USDC_COIN);
    expect(snapshot.stateUpdatedAtMs).toBe(1_800_000_000_000);
    expect(snapshot.priceUpdatedAtMs).toBe(1_799_999_990_000);
  });

  it('handles an empty reserve', () => {
    const raw = usdcReserve();
    raw.availableAmount = 0n;
    raw.borrowedAmount = 0n;
    raw.unclaimedSpreadFees = 0n;
    raw.ctokenSupply = 0n;
    const snapshot = snapshotOf(raw);
    expect(snapshot.utilization).toBe(0);
    expect(snapshot.supplyApr).toBe(0);
    expect(snapshot.borrowApr).toBeCloseTo(0.02, 12);
    expect(snapshot.borrowCapacity).toBe(0);
  });
});

describe('rewards', () => {
  it('reports no rewards when no program exists', () => {
    const snapshot = snapshotOf(usdcReserve());
    expect(snapshot.supplyRewards).toEqual([]);
    expect(snapshot.borrowRewards).toEqual([]);
    expect(snapshot.supplyRewardApr).toBe(0);
    expect(snapshot.borrowRewardApr).toBe(0);
  });

  it('values a supply program against the deposits that earn it', () => {
    const raw = usdcReserve();
    raw.depositRewards.poolRewards = [runningReward(1_000n)];
    const snapshot = snapshotOf(raw);
    // 1,000 tokens in 10 days = 36,500 a year = $73,000, shared by $499,500 of deposits.
    expect(snapshot.supplyRewards).toHaveLength(1);
    expect(snapshot.supplyRewards[0]!.coinType).toBe(REWARD_COIN);
    expect(snapshot.supplyRewards[0]!.startsAtMs).toBe(NOW - 5 * DAY);
    expect(snapshot.supplyRewards[0]!.endsAtMs).toBe(NOW + 5 * DAY);
    // 1,000 tokens of 9 decimals in 10 days, as raw units per year.
    expect(snapshot.supplyRewards[0]!.emissionRawPerYear).toBeCloseTo(36_500e9, 0);
    expect(snapshot.supplyRewards[0]!.budgetRaw).toBe(1_000e9);
    expect(snapshot.supplyRewards[0]!.apr).toBeCloseTo(73_000 / 499_500, 12);
    expect(snapshot.supplyRewardApr).toBeCloseTo(73_000 / 499_500, 12);
    expect(snapshot.borrowRewardApr).toBe(0);
  });

  it('values a borrow program against the debt that earns it', () => {
    const raw = usdcReserve();
    raw.borrowRewards.poolRewards = [runningReward(500n)];
    const snapshot = snapshotOf(raw);
    // 500 tokens in 10 days = 18,250 a year = $36,500, shared by $400,000 of debt.
    expect(snapshot.borrowRewards[0]!.apr).toBeCloseTo(36_500 / 400_000, 12);
    expect(snapshot.borrowRewardApr).toBeCloseTo(0.09125, 12);
    expect(snapshot.supplyRewardApr).toBe(0);
  });

  it('adds up several running programs', () => {
    const raw = usdcReserve();
    raw.depositRewards.poolRewards = [runningReward(1_000n), runningReward(500n)];
    const snapshot = snapshotOf(raw);
    expect(snapshot.supplyRewards).toHaveLength(2);
    expect(snapshot.supplyRewardApr).toBeCloseTo(109_500 / 499_500, 12);
  });

  it('skips programs that ended, have not started or pay nothing', () => {
    const raw = usdcReserve();
    const ended = { ...runningReward(1_000n), startTimeMs: NOW - 20 * DAY, endTimeMs: NOW };
    const future = { ...runningReward(1_000n), startTimeMs: NOW + 1, endTimeMs: NOW + 10 * DAY };
    const empty = runningReward(0n);
    raw.depositRewards.poolRewards = [ended, future, empty];
    const snapshot = snapshotOf(raw);
    expect(snapshot.supplyRewards).toEqual([]);
    expect(snapshot.supplyRewardApr).toBe(0);
  });

  it('counts a program from its first millisecond', () => {
    const raw = usdcReserve();
    raw.depositRewards.poolRewards = [{ ...runningReward(1_000n), startTimeMs: NOW, endTimeMs: NOW + 10 * DAY }];
    expect(snapshotOf(raw).supplyRewards).toHaveLength(1);
  });

  it('lists a program paid in an unpriced coin without an APR', () => {
    const raw = usdcReserve();
    raw.depositRewards.poolRewards = [runningReward(1_000n), runningReward(1_000n, '0xbb::meme::MEME')];
    const snapshot = snapshotOf(raw);
    expect(snapshot.supplyRewards.map((reward) => reward.apr)).toEqual([expect.any(Number), null]);
    expect(snapshot.supplyRewards[1]!.coinType).toBe(MEME_COIN);
    // The total counts only what could be valued.
    expect(snapshot.supplyRewardApr).toBeCloseTo(73_000 / 499_500, 12);
  });

  it('gives no APR when nobody earns the program yet', () => {
    const raw = usdcReserve();
    raw.depositRewards = { totalShares: 0n, poolRewards: [runningReward(1_000n)] };
    const snapshot = snapshotOf(raw);
    expect(snapshot.supplyRewards[0]!.apr).toBeNull();
    expect(snapshot.supplyRewardApr).toBe(0);
  });

  it('matches reward coins however the protocol spells the type', () => {
    const raw = usdcReserve();
    raw.depositRewards.poolRewards = [runningReward(1_000n, 'aa::reward::REWARD')];
    expect(snapshotOf(raw).supplyRewards[0]!.apr).toBeCloseTo(73_000 / 499_500, 12);
  });
});

describe('rewardCoinsOf', () => {
  it('prices coins by their own open reserve', () => {
    const coins = rewardCoinsOf([usdcReserve()], NOW);
    expect(coins.get(USDC_COIN)).toEqual({ decimals: 6, priceUsd: 1 });
  });

  it('leaves out reserves closed to deposits, whose prices are placeholders', () => {
    const byTokens = usdcReserve();
    byTokens.config.depositLimit = 0n;
    const byUsd = usdcReserve();
    byUsd.config.depositLimitUsd = 0n;
    expect(rewardCoinsOf([byTokens], NOW).size).toBe(0);
    expect(rewardCoinsOf([byUsd], NOW).size).toBe(0);
  });

  it('leaves out reserves whose price is older than a day', () => {
    const raw = usdcReserve();
    expect(rewardCoinsOf([raw], raw.priceLastUpdateTimestampS * 1000 + MAX_PRICE_AGE_MS).size).toBe(1);
    expect(rewardCoinsOf([raw], raw.priceLastUpdateTimestampS * 1000 + MAX_PRICE_AGE_MS + 1).size).toBe(0);
  });

  it('leaves out reserves without a price', () => {
    const raw = usdcReserve();
    raw.price = 0n;
    expect(rewardCoinsOf([raw], NOW).size).toBe(0);
  });
});

describe('rewardCoinsOf with several reserves of one coin', () => {
  it('takes the price of the largest pool', () => {
    const small = usdcReserve();
    small.availableAmount = 1_000n * USDC;
    small.borrowedAmount = 0n;
    small.price = 3n * WAD;
    const large = usdcReserve();
    large.price = 2n * WAD;
    expect(rewardCoinsOf([small, large], NOW).get(USDC_COIN)).toEqual({ decimals: 6, priceUsd: 2 });
    expect(rewardCoinsOf([large, small], NOW).get(USDC_COIN)).toEqual({ decimals: 6, priceUsd: 2 });
  });
});

describe('suilendSnapshots', () => {
  function rewardReserve(priceUsd: bigint): SuilendReserveRaw {
    const raw = usdcReserve();
    raw.coinType = 'aa::reward::REWARD';
    raw.mintDecimals = 9;
    raw.price = priceUsd * WAD;
    return raw;
  }

  it('prices a reward by the reward coin reserve of another market', () => {
    const paying = usdcReserve();
    paying.depositRewards.poolRewards = [runningReward(1_000n)];
    const { reserves: snapshots } = suilendSnapshots(
      [
        { market: { id: '0xa', label: 'SIDE' }, reserves: [paying] },
        { market: { id: '0xb', label: 'MAIN' }, reserves: [rewardReserve(2n)] },
      ],
      NOW,
    );
    expect(snapshots.map((snapshot) => snapshot.marketLabel)).toEqual(['SIDE', 'MAIN']);
    expect(snapshots[0]!.supplyRewardApr).toBeCloseTo(73_000 / 499_500, 12);
  });

  it('prefers the reward coin reserve of the same market', () => {
    const paying = usdcReserve();
    paying.depositRewards.poolRewards = [runningReward(1_000n)];
    const { reserves: snapshots } = suilendSnapshots(
      [
        { market: { id: '0xa', label: 'SIDE' }, reserves: [paying, rewardReserve(4n)] },
        { market: { id: '0xb', label: 'MAIN' }, reserves: [rewardReserve(2n)] },
      ],
      NOW,
    );
    // Twice the price, twice the APR.
    expect(snapshots[0]!.supplyRewardApr).toBeCloseTo(146_000 / 499_500, 12);
  });

  it('reports a reserve with a malformed rate curve and keeps the other reserves and markets', () => {
    const broken = usdcReserve();
    broken.config.interestRateAprs = [200n];
    const { reserves, problems } = suilendSnapshots(
      [
        { market: { id: '0xa', label: 'SIDE' }, reserves: [broken, rewardReserve(1n)] },
        { market: { id: '0xb', label: 'MAIN' }, reserves: [usdcReserve()] },
      ],
      NOW,
    );
    expect(reserves.map((reserve) => reserve.marketLabel)).toEqual(['SIDE', 'MAIN']);
    expect(problems).toEqual(['suilend SIDE dba3::usdc::USDC: suilend rate curve is malformed: 3 utils, 1 aprs']);
  });
});

describe('suilendMarketToSnapshots', () => {
  it('values rewards with the price of the reward coin reserve in the same market', () => {
    const paying = usdcReserve();
    const rewardReserve = usdcReserve();
    rewardReserve.coinType = REWARD_COIN.slice(2);
    rewardReserve.mintDecimals = 9;
    rewardReserve.price = 2n * WAD;
    paying.depositRewards.poolRewards = [runningReward(1_000n)];

    const [first, second] = suilendMarketToSnapshots(MARKET, [paying, rewardReserve], NOW).reserves;
    expect(first!.supplyRewardApr).toBeCloseTo(73_000 / 499_500, 12);
    expect(second!.coinType).toBe(REWARD_COIN);
    expect(second!.supplyRewards).toEqual([]);
  });

  it('does not value rewards with the stale price of the reward coin reserve', () => {
    const paying = usdcReserve();
    const rewardReserve = usdcReserve();
    rewardReserve.coinType = REWARD_COIN.slice(2);
    rewardReserve.mintDecimals = 9;
    rewardReserve.price = 2n * WAD;
    rewardReserve.priceLastUpdateTimestampS = (NOW - 2 * DAY) / 1000;
    paying.depositRewards.poolRewards = [runningReward(1_000n)];

    const [first, second] = suilendMarketToSnapshots(MARKET, [paying, rewardReserve], NOW).reserves;
    expect(first!.supplyRewards[0]!.apr).toBeNull();
    expect(second!.priceTrusted).toBe(false);
  });

  it('does not value rewards with the price of a closed reserve', () => {
    const paying = usdcReserve();
    const rewardReserve = usdcReserve();
    rewardReserve.coinType = REWARD_COIN.slice(2);
    rewardReserve.config.depositLimit = 0n;
    paying.depositRewards.poolRewards = [runningReward(1_000n)];

    const [first] = suilendMarketToSnapshots(MARKET, [paying, rewardReserve], NOW).reserves;
    expect(first!.supplyRewards[0]!.apr).toBeNull();
    expect(first!.supplyRewardApr).toBe(0);
  });
});

describe('suilendRateModel', () => {
  it('maps percent breakpoints and bps rates to fractions', () => {
    const model = suilendRateModel(usdcReserve().config);
    expect(model.points).toEqual([
      { utilization: 0, borrowApr: 0.02 },
      { utilization: 0.8, borrowApr: 0.1 },
      { utilization: 1, borrowApr: 0.5 },
    ]);
    expect(model.reserveFactor).toBe(0.2);
  });

  it('refuses a curve whose arrays differ in length', () => {
    const config = usdcReserve().config;
    config.interestRateAprs = [200n];
    expect(() => suilendRateModel(config)).toThrow(/malformed/);
  });
});

describe('helpers', () => {
  it('decimalToNumber keeps the fractional part', () => {
    expect(decimalToNumber((WAD * 5n) / 2n)).toBe(2.5);
    expect(decimalToNumber(0n)).toBe(0);
  });

});

describe('extra reserve facts', () => {
  it('reports caps, indexes, fees and the full liquidation penalty', () => {
    const snapshot = snapshotOf(usdcReserve());
    expect(snapshot.priceSmoothedUsd).toBeCloseTo(1.01, 12);
    expect(snapshot.supplyCap).toBe(2_000_000);
    expect(snapshot.borrowCap).toBe(500_000);
    expect(snapshot.supplyCapUsd).toBe(1_500_000);
    expect(snapshot.borrowCapUsd).toBe(450_000);
    expect(snapshot.borrowIndex).toBe(2);
    // 999k owed to suppliers against 900k receipt tokens.
    expect(snapshot.supplyIndex).toBeCloseTo(1.11, 12);
    expect(snapshot.protocolFees).toBe(1_000);
    // 3% to the liquidator plus 1.99% to the protocol.
    expect(snapshot.liquidationBonus).toBeCloseTo(0.03, 12);
    expect(snapshot.liquidationPenalty).toBeCloseTo(0.0499, 12);
    // Suilend has no per-reserve outflow limit and does not count users per reserve.
    expect(snapshot.outflowLimit).toBeNull();
    expect(snapshot.supplierCount).toBeNull();
    expect(snapshot.collateralDeposited).toBeNull();
  });
});

describe('market-wide state', () => {
  const NOW_S = NOW / 1000;
  function info(overrides: Partial<SuilendMarketInfoRaw['rateLimiter']> = {}): SuilendMarketInfoRaw {
    return {
      obligationCount: 150_609,
      badDebtUsd: 12n * WAD,
      rateLimiter: {
        maxOutflowUsd: 5_000_000n,
        windowDurationS: 3600,
        prevQty: 100n * WAD,
        curQty: 40n * WAD,
        windowStartS: NOW_S - 900,
        ...overrides,
      },
    };
  }

  it('fades the previous window out as the current one fills', () => {
    // A quarter of the window has passed: three quarters of the previous window still count.
    expect(suilendOutflowUsedUsd(info().rateLimiter, NOW_S)).toBeCloseTo(100 * 0.75 + 40, 9);
    expect(suilendOutflowUsedUsd(info().rateLimiter, NOW_S - 900)).toBeCloseTo(140, 9);
  });

  it('rolls the windows the way the protocol will on its next use', () => {
    // One full window later the current window has become the previous one.
    expect(suilendOutflowUsedUsd(info({ windowStartS: NOW_S - 3600 - 900 }).rateLimiter, NOW_S)).toBeCloseTo(40 * 0.75, 9);
    // Two windows later nothing counts any more.
    expect(suilendOutflowUsedUsd(info({ windowStartS: NOW_S - 7200 }).rateLimiter, NOW_S)).toBe(0);
    expect(suilendOutflowUsedUsd(info({ windowDurationS: 0 }).rateLimiter, NOW_S)).toBe(0);
  });

  it('describes each market that was read with its state', () => {
    const rows = suilendMarketSnapshots(
      [
        { market: MARKET, reserves: [], info: info() },
        { market: { id: '0xold', label: 'OLD_POOL' }, reserves: [] },
      ],
      NOW,
    );
    expect(rows).toEqual([
      {
        protocol: 'suilend',
        marketId: '0xmarket',
        marketLabel: 'TEST_POOL',
        accountCount: 150_609,
        outflowLimitUsd: 5_000_000,
        outflowUsedUsd: expect.closeTo(115, 9),
        outflowWindowSeconds: 3600,
        badDebtUsd: 12,
      },
    ]);
  });

  it('reads the largest possible limit as no limit', () => {
    const unlimited = info({ maxOutflowUsd: 2n ** 64n - 1n, windowDurationS: 1 });
    expect(suilendMarketSnapshots([{ market: MARKET, reserves: [], info: unlimited }], NOW)[0]).toMatchObject({
      outflowLimitUsd: null,
      outflowUsedUsd: null,
      outflowWindowSeconds: null,
      accountCount: 150_609,
    });
  });
});
