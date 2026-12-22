import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canonicalCoinType } from '../src/chain/coin-type.ts';
import { MAX_PRICE_AGE_MS } from '../src/math/time.ts';
import { FP32_SCALE } from '../src/protocols/scallop/constants.ts';
import { assembleScallopAssets, parseScallopPriceField } from '../src/protocols/scallop/parse.ts';
import {
  ratePerSecToApr,
  scallopOutflowUsed,
  scallopRateModel,
  scallopSnapshots,
  type ScallopInterestModelRaw,
  type ScallopState,
} from '../src/protocols/scallop/reserve.ts';

const SUI = canonicalCoinType('0x2::sui::SUI');
const USDC = canonicalCoinType('0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC');
const MUSD = canonicalCoinType('0xe44df51c0b21a27ab915fa1fe2ca610cd3eaa6d9666fe5e62b988bf7f0bd8722::musd::MUSD');
const LOFI = canonicalCoinType('0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI');
const DECIMALS = new Map([[SUI, 9], [USDC, 6], [MUSD, 9], [LOFI, 9]]);

/** SUI, USDC, MUSD and LOFI entries of Scallop's tables, captured from mainnet on 2026-12-08. */
function fixture(): Record<string, any> {
  return JSON.parse(readFileSync(new URL('./fixtures/scallop-sample.json', import.meta.url), 'utf8'));
}

const NOW = fixture().capturedAtMs as number;

function state(json = fixture()): ScallopState {
  const { assets, problems } = assembleScallopAssets(json.tables);
  expect(problems).toEqual([]);
  return { marketId: '0xmarket', assets, prices: json.prices.map((field: unknown) => parseScallopPriceField(field)) };
}

function snapshots(scallop = state(), decimals: ReadonlyMap<string, number> = DECIMALS, nowMs = NOW) {
  const read = scallopSnapshots(scallop, decimals, nowMs);
  const byCoin = new Map(read.reserves.map((snapshot) => [snapshot.coinType, snapshot]));
  return { sui: byCoin.get(SUI)!, usdc: byCoin.get(USDC)!, musd: byCoin.get(MUSD)!, lofi: byCoin.get(LOFI)!, read };
}

function fp(fraction: number): bigint {
  return BigInt(Math.round(fraction * FP32_SCALE));
}

describe('assembleScallopAssets', () => {
  it('joins the per-coin tables into one record per coin', () => {
    const sui = state().assets.find((asset) => asset.coinType.endsWith('::sui::SUI'))!;
    expect(sui.cash).toBe(2_057_916_747_331_473n);
    expect(sui.debt).toBe(792_528_323_324_488n);
    expect(sui.revenue).toBe(9_954_006_708_885n);
    expect(sui.storedRatePerSec).toBe(91_845_768n);
    expect(sui.storedRateScale).toBe(10_000_000n);
    expect(sui.lastUpdatedSecs).toBe(1_796_768_838);
    expect(sui.model.baseRatePerSec).toBe(68_096_259n);
    expect(sui.model.midKink).toBe(3_435_973_836n);
    expect(sui.risk).toEqual({
      collateralFactor: 3_650_722_201n,
      liquidationFactor: 3_865_470_566n,
      liquidationDiscount: 85_899_345n,
      liquidationRevenueFactor: 128_849_019n,
      maxCollateralAmount: 100_000_000_000_000_000n,
    });
    expect(sui.supplyLimit).toBe(100_000_000_000_000_000n);
    expect(sui.borrowLimit).toBe(100_000_000_000_000_000n);
    expect(sui.borrowFee).toBe(12_884_901n);
    expect(sui.isolated).toBe(false);
    expect(sui.lendingActive).toBe(true);
    expect(sui.collateralActive).toBe(true);
  });

  it('keeps a coin that cannot be collateral, with no risk model', () => {
    const lofi = state().assets.find((asset) => asset.coinType.endsWith('::LOFI::LOFI'))!;
    expect(lofi.risk).toBeNull();
    expect(lofi.collateralActive).toBe(false);
    expect(lofi.isolated).toBe(true);
  });

  it('defaults settings a coin does not have', () => {
    const json = fixture();
    json.tables.supplyLimits = [];
    json.tables.borrowLimits = [];
    json.tables.borrowFees = [];
    json.tables.lendingActive = [];
    const sui = assembleScallopAssets(json.tables).assets.find((asset) => asset.coinType.endsWith('::sui::SUI'))!;
    expect(sui.supplyLimit).toBeNull();
    expect(sui.borrowLimit).toBeNull();
    expect(sui.borrowFee).toBe(0n);
    expect(sui.lendingActive).toBe(false);
  });

  it('reports and skips a coin without its rate data', () => {
    const json = fixture();
    json.tables.interestModels = json.tables.interestModels.filter((entry: any) => !entry.name.endsWith('::sui::SUI'));
    const { assets, problems } = assembleScallopAssets(json.tables);
    expect(assets).toHaveLength(3);
    expect(problems).toEqual([expect.stringMatching(/sui::SUI: no interest model/)]);
  });

  it('reports an unreadable entry with its path and keeps the rest', () => {
    const json = fixture();
    delete json.tables.riskModels[0].value.liquidation_factor;
    const { assets, problems } = assembleScallopAssets(json.tables);
    expect(assets).toHaveLength(4);
    expect(problems).toEqual([expect.stringMatching(/risk_model\.value\.liquidation_factor/)]);
  });

  it('reads a price entry', () => {
    const sui = state().prices.find((price) => price.coinType.endsWith('::sui::SUI'));
    expect(sui).toEqual({ coinType: SUI.slice(2), value: 593_110_960n, lastUpdatedSecs: 1_796_765_135 });
  });
});

describe('scallopSnapshots on real data', () => {
  it('counts supply as cash plus debt minus the protocol revenue', () => {
    const { sui, usdc } = snapshots();
    expect(sui.borrowed).toBeCloseTo(792_528.323324488, 6);
    expect(sui.available).toBeCloseTo(2_057_916.747331473 - 9_954.006708885, 6);
    expect(sui.supplied).toBeCloseTo(sui.borrowed + sui.available, 6);
    // USDC has 6 decimals.
    expect(usdc.borrowed).toBeCloseTo(455_348.506061, 6);
    expect(usdc.supplied).toBeCloseTo(1_081_519.440436 + 455_348.506061 - 4_499.226647, 6);
  });

  it('reproduces the borrow rate the protocol stored', () => {
    const scallop = state();
    const { sui, usdc, musd } = snapshots(scallop);
    const stored = (coin: string) => {
      const asset = scallop.assets.find((candidate) => candidate.coinType.endsWith(coin))!;
      return ratePerSecToApr(asset.storedRatePerSec, asset.storedRateScale);
    };
    expect(sui.utilization).toBeCloseTo(0.279, 3);
    expect(sui.borrowApr).toBeCloseTo(0.0674, 4);
    expect(sui.borrowApr).toBeCloseTo(stored('::sui::SUI'), 7);
    expect(usdc.borrowApr).toBeCloseTo(stored('::usdc::USDC'), 7);
    expect(musd.borrowApr).toBeCloseTo(stored('::musd::MUSD'), 7);
    // Suppliers get the interest minus the protocol's 20%.
    expect(sui.supplyApr).toBeCloseTo(sui.borrowApr * sui.utilization * 0.8, 9);
  });

  it('reads prices from the oracle table', () => {
    const { sui, usdc } = snapshots();
    expect(sui.priceUsd).toBe(0.59311096);
    expect(sui.priceTrusted).toBe(true);
    expect(sui.priceUpdatedAtMs).toBe(1_796_765_135_000);
    expect(usdc.priceUsd).toBe(0.99986938);
  });

  it('does not trust prices the oracle has not refreshed for a day', () => {
    // MUSD was last priced three days before the capture, LOFI more than a year before.
    const { musd, lofi, sui } = snapshots();
    expect(musd.priceTrusted).toBe(false);
    expect(lofi.priceTrusted).toBe(false);
    expect(snapshots(state(), DECIMALS, sui.priceUpdatedAtMs + MAX_PRICE_AGE_MS + 1).sui.priceTrusted).toBe(false);
  });

  it('derives capacities from the supply and borrow limits', () => {
    const { sui, usdc, musd } = snapshots();
    expect(sui.depositCapacity).toBeCloseTo(100_000_000 - sui.supplied, 3);
    // 100M SUI of debt is allowed; the idle liquidity binds first.
    expect(sui.borrowCapacity).toBeCloseTo(sui.available, 6);
    expect(usdc.depositCapacity).toBeCloseTo(70_000_000 - usdc.supplied, 3);
    // Limits of zero close a coin: MUSD takes no new deposits or loans.
    expect(musd.depositCapacity).toBe(0);
    expect(musd.borrowCapacity).toBe(0);
  });

  it('has no cap where no limit is set and nothing where lending is switched off', () => {
    const open = state();
    for (const asset of open.assets) {
      asset.supplyLimit = null;
      asset.borrowLimit = null;
    }
    const uncapped = snapshots(open).sui;
    expect(uncapped.depositCapacity).toBeNull();
    expect(uncapped.borrowCapacity).toBeCloseTo(uncapped.available, 6);

    const off = state();
    for (const asset of off.assets) asset.lendingActive = false;
    const closed = snapshots(off).sui;
    expect(closed.depositCapacity).toBe(0);
    expect(closed.borrowCapacity).toBe(0);
  });

  it('converts risk parameters and fees', () => {
    const { sui, lofi, usdc } = snapshots();
    expect(sui.openLtv).toBeCloseTo(0.85, 9);
    expect(sui.liquidationThreshold).toBeCloseTo(0.9, 9);
    expect(sui.liquidationBonus).toBeCloseTo(0.02, 9);
    expect(sui.borrowWeight).toBe(1);
    expect(sui.borrowFee).toBeCloseTo(0.003, 9);
    expect(usdc.borrowFee).toBeCloseTo(0.003, 9);
    expect(sui.isolated).toBe(false);
    expect(sui.collateralEarnsInterest).toBe(false);
    expect(sui.protocol).toBe('scallop');
    expect(sui.marketId).toBe('0xmarket');
    expect(sui.stateUpdatedAtMs).toBe(1_796_768_838_000);
    // LOFI cannot be collateral, is isolated and weighs 1.25 as a debt.
    expect(lofi.openLtv).toBe(0);
    expect(lofi.liquidationThreshold).toBe(0);
    expect(lofi.isolated).toBe(true);
    expect(lofi.borrowWeight).toBe(1.25);
    expect(lofi.borrowFee).toBeCloseTo(0.02, 9);
  });

  it('gives no collateral value to a coin whose collateral use is switched off', () => {
    const scallop = state();
    for (const asset of scallop.assets) asset.collateralActive = false;
    expect(snapshots(scallop).sui.openLtv).toBe(0);
  });

  it('reports and skips a coin whose decimals are unknown', () => {
    const { read } = snapshots(state(), new Map([[SUI, 9]]));
    expect(read.reserves.map((reserve) => reserve.coinType)).toEqual([SUI]);
    expect(read.problems).toHaveLength(3);
    expect(read.problems[0]).toMatch(/coin decimals unknown/);
  });

  it('marks a coin without an oracle entry as unpriced', () => {
    const scallop = state();
    scallop.prices = [];
    const { sui } = snapshots(scallop);
    expect(sui.priceUsd).toBe(0);
    expect(sui.priceTrusted).toBe(false);
  });
});

describe('scallopRateModel', () => {
  function model(overrides: Partial<ScallopInterestModelRaw> = {}): ScallopInterestModelRaw {
    return { ...state().assets.find((asset) => asset.coinType.endsWith('::sui::SUI'))!.model, ...overrides };
  }

  it('builds base, two kinks and full utilization', () => {
    // SUI: 5% at zero, 10% at 80%, 30% at 90%, 150% at 100%.
    const { points, reserveFactor } = scallopRateModel(model());
    expect(points.map((point) => point.utilization)).toEqual([0, expect.closeTo(0.8, 9), expect.closeTo(0.9, 9), 1]);
    expect(points[0]!.borrowApr).toBeCloseTo(0.05, 6);
    expect(points[1]!.borrowApr).toBeCloseTo(0.1, 6);
    expect(points[2]!.borrowApr).toBeCloseTo(0.3, 6);
    expect(points[3]!.borrowApr).toBeCloseTo(1.5, 6);
    expect(reserveFactor).toBeCloseTo(0.2, 9);
  });

  it('drops kinks that add no segment', () => {
    const flat = scallopRateModel(model({ midKink: 0n, highKink: fp(1) }));
    expect(flat.points.map((point) => point.utilization)).toEqual([0, 1]);
    const equal = scallopRateModel(model({ midKink: fp(0.5), highKink: fp(0.5) }));
    expect(equal.points.map((point) => point.utilization)).toEqual([0, 0.5, 1]);
  });

  it('treats a zero rate scale as no interest', () => {
    expect(ratePerSecToApr(123n, 0n)).toBe(0);
  });
});

describe('extra reserve facts', () => {
  const SUI_KEY = { type: SUI.slice(2) };
  const SEGMENT = Math.floor(NOW / 1000 / 1800);

  /** The fixture plus the optional tables for SUI: collateral, outflow limiter, flash loan fee. */
  function withExtras(): Record<string, any> {
    const json = fixture();
    json.tables.collateralStats = [{ name: SUI_KEY, value: { amount: '544807000000000' } }];
    json.tables.limiters = [
      {
        name: SUI_KEY,
        value: {
          outflow_limit: '1000000000000000',
          outflow_cycle_duration: 86_400,
          outflow_segment_duration: 1800,
          outflow_segments: [
            { index: String(SEGMENT), value: '6000000000000' },
            { index: String(SEGMENT - 47), value: '800000000000' },
            // A day old: outside the cycle.
            { index: String(SEGMENT - 48), value: '99999000000000' },
            // A slot not yet reused holds a stale value under a future index.
            { index: String(SEGMENT + 1), value: '1000000000' },
          ],
        },
      },
    ];
    json.tables.flashLoanFees = [{ name: SUI_KEY, value: '0' }];
    return json;
  }

  it('sums the outflow of the segments inside the running cycle', () => {
    const { sui, usdc } = snapshots(state(withExtras()));
    expect(sui.outflowLimit).toBe(1_000_000);
    expect(sui.outflowUsed).toBe(6_800);
    expect(sui.outflowWindowSeconds).toBe(86_400);
    expect(usdc.outflowLimit).toBeNull();
    expect(usdc.outflowUsed).toBeNull();
    expect(scallopOutflowUsed({ outflowLimit: 1n, cycleDurationS: 86_400, segmentDurationS: 0, segments: [{ index: 1, value: 5n }] }, 100)).toBe(0n);
  });

  it('reports collateral, its cap and the fees the protocol holds', () => {
    const { sui, usdc, lofi } = snapshots(state(withExtras()));
    expect(sui.collateralDeposited).toBe(544_807);
    expect(sui.collateralCap).toBe(100_000_000);
    expect(sui.flashLoanFee).toBe(0);
    // A liquidated borrower loses 5%; the liquidator gets 2% of it.
    expect(sui.liquidationPenalty).toBeCloseTo(0.05, 9);
    expect(sui.liquidationBonus).toBeCloseTo(0.02, 9);
    expect(sui.liquidationTakes).toEqual({ share: 0.2, of: 'debt' });
    // The protocol's share sits in the pool's cash but is not owed to suppliers.
    const raw = state().assets.find((asset) => asset.coinType === SUI.slice(2))!;
    expect(sui.protocolFees).toBeCloseTo(Number(raw.revenue) / 1e9, 6);
    expect(sui.supplied + sui.protocolFees!).toBeCloseTo(Number(raw.cash + raw.debt) / 1e9, 3);
    // Without the optional tables: no collateral recorded, fee unknown.
    expect(usdc.collateralDeposited).toBe(0);
    expect(usdc.flashLoanFee).toBeNull();
    // A coin that cannot be collateral has no room for any.
    expect(lofi.collateralCap).toBe(0);
    expect(lofi.liquidationPenalty).toBe(0);
  });

  it('reports the debt index and the value of one deposit token', () => {
    const { usdc, musd } = snapshots();
    expect(usdc.borrowIndex).toBeCloseTo(1.267411528, 12);
    // 13,753.8 deposit tokens stand for everything owed to MUSD suppliers.
    expect(musd.supplyIndex).toBeCloseTo(musd.supplied / 13_753.816451814, 9);
    expect(musd.supplyIndex).toBeGreaterThan(1);
  });

  it('reports a broken optional entry and keeps the reserve', () => {
    const json = withExtras();
    delete json.tables.limiters[0].value.outflow_limit;
    const { assets, problems } = assembleScallopAssets(json.tables);
    expect(problems).toEqual([expect.stringMatching(/limiter\.value\.outflow_limit/)]);
    expect(assets.find((asset) => asset.coinType === SUI.slice(2))!.limiter).toBeNull();
  });
});
