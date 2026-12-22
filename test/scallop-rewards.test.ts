import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canonicalCoinType } from '../src/chain/coin-type.ts';
import { assembleScallopAssets, parseScallopPriceField } from '../src/protocols/scallop/parse.ts';
import { scallopSnapshots } from '../src/protocols/scallop/reserve.ts';
import {
  assembleScallopRewards,
  scallopIncentivePointFieldIds,
  scallopTypeNameFieldId,
  type ScallopRewardsJson,
} from '../src/protocols/scallop/rewards-parse.ts';
import { scallopEmissionsAt, withScallopRewards, type ScallopRewardsLayout, type ScallopRewardsRaw } from '../src/protocols/scallop/rewards.ts';

const SUI = canonicalCoinType('0x2::sui::SUI');
const USDC = canonicalCoinType('0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC');
const MUSD = canonicalCoinType('0xe44df51c0b21a27ab915fa1fe2ca610cd3eaa6d9666fe5e62b988bf7f0bd8722::musd::MUSD');
const LOFI = canonicalCoinType('0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI');
const S_SUI = canonicalCoinType('0xaafc4f740de0dd0dde642a31148fb94517087052f19afb0f7bed1dc41a50c77b::scallop_sui::SCALLOP_SUI');
const S_SCA = canonicalCoinType('0x5ca17430c1d046fae9edeaa8fd76c7b4193a00d764a0ecfa9418d733ad27bc1e::scallop_sca::SCALLOP_SCA');
const DECIMALS = new Map([[SUI, 9], [USDC, 6], [MUSD, 9], [LOFI, 9]]);
const YEAR_S = 365 * 24 * 60 * 60;

/**
 * Both reward programs as on mainnet on 2026-12-09: the borrow-incentive pools of SUI, USDC,
 * haSUI, MUSD and LOFI with their reward coins, and the sSUI, sWUSDC and sCETUS spools.
 */
function rewardsFixture(): { capturedAtMs: number; rewards: Record<string, any> } {
  return JSON.parse(readFileSync(new URL('./fixtures/scallop-rewards-sample.json', import.meta.url), 'utf8'));
}

/** SUI, USDC, MUSD and LOFI reserves from the market fixture, captured a day earlier. */
function reserveFixture(): Record<string, any> {
  return JSON.parse(readFileSync(new URL('./fixtures/scallop-sample.json', import.meta.url), 'utf8'));
}

const NOW = reserveFixture().capturedAtMs as number;

function reserves(nowMs = NOW) {
  const json = reserveFixture();
  const { assets } = assembleScallopAssets(json.tables);
  const prices = json.prices.map((field: unknown) => parseScallopPriceField(field));
  return scallopSnapshots({ marketId: '0xmarket', assets, prices }, DECIMALS, nowMs).reserves;
}

function raw(json = rewardsFixture().rewards as ScallopRewardsJson): ScallopRewardsRaw {
  const { rewards, problems } = assembleScallopRewards(json);
  expect(problems).toEqual([]);
  return rewards;
}

/** The sCoins the fixture's programs pay in, as discovery finds them on chain. */
const S_COINS = new Map([
  [
    canonicalCoinType('0x5ca17430c1d046fae9edeaa8fd76c7b4193a00d764a0ecfa9418d733ad27bc1e::scallop_sca::SCALLOP_SCA'),
    canonicalCoinType('0x7016aae72cfc67f2fadf55769c0a7dd54291a583b63051a5ed71081cce836ac6::sca::SCA'),
  ],
  [
    canonicalCoinType('0xaafc4f740de0dd0dde642a31148fb94517087052f19afb0f7bed1dc41a50c77b::scallop_sui::SCALLOP_SUI'),
    canonicalCoinType('0x2::sui::SUI'),
  ],
]);

function apply(rewards: ScallopRewardsRaw = raw(), nowMs = NOW) {
  const read = withScallopRewards(reserves(nowMs), rewards, DECIMALS, nowMs, S_COINS);
  const byCoin = new Map(read.reserves.map((reserve) => [reserve.coinType, reserve]));
  return { sui: byCoin.get(SUI)!, usdc: byCoin.get(USDC)!, musd: byCoin.get(MUSD)!, lofi: byCoin.get(LOFI)!, problems: read.problems };
}

function pool(rewards: ScallopRewardsRaw, coin: string) {
  return rewards.incentivePools.find((candidate) => canonicalCoinType(candidate.coinType) === coin)!;
}

function point(rewards: ScallopRewardsRaw, coin: string, rewardCoin: string) {
  return pool(rewards, coin).points.find((candidate) => canonicalCoinType(candidate.rewardCoinType) === rewardCoin)!;
}

describe('assembleScallopRewards', () => {
  it('reads the incentive pools with their reward coins and the spools', () => {
    const rewards = raw();
    expect(rewards.borrowIncentiveEnabled).toBe(true);
    expect(rewards.incentivePools).toHaveLength(5);
    expect(pool(rewards, USDC).points.map((p) => p.rewardCoinType.split('::').at(-1))).toEqual([
      'SCA',
      'SUI',
      'SCALLOP_SUI',
      'SCALLOP_SCA',
    ]);
    expect(point(rewards, USDC, S_SCA)).toEqual({
      rewardCoinType: S_SCA.slice(2),
      pointsPerPeriod: 2_695_531_307n,
      periodSecs: 10,
      remainingPoints: 127_598_365_492_640n,
      distributedPoints: 16_756_554_785_731_532n,
      baseWeight: 250_000_000_000n,
      weightedAmount: 156_978_209_735n,
      lastUpdateSecs: 1_796_840_622,
      createdAtSecs: 1_734_372_782,
    });
    expect(pool(rewards, USDC).stakes).toBe(386_999_603_338n);
    expect(pool(rewards, USDC).minStakes).toBe(10_000n);

    const sSuiSpool = rewards.spools.find((spool) => canonicalCoinType(spool.coinType) === SUI)!;
    expect(sSuiSpool.rewardCoinType).toBe(SUI);
    expect(sSuiSpool.stakes).toBe(642_926_296_196_628n);
    expect(sSuiSpool.exchangeRateNumerator).toBe(1n);
    expect(rewards.spools).toHaveLength(3);
  });

  it('derives the entry ids of a table keyed by coin type', () => {
    const { rewards } = rewardsFixture();
    const usdcEntry = rewards.incentivePoolEntries.find((entry: any) => entry.name.endsWith('::usdc::USDC')) as any;
    expect(scallopTypeNameFieldId('0x44352e58e750bd7038b8e95878cee8264094deb8379f41b48cf31c1c24de5e04', usdcEntry.name)).toBe(
      usdcEntry.id,
    );
    const pointIds = new Set(rewards.incentivePointEntries.map((entry: any) => entry.id));
    for (const id of scallopIncentivePointFieldIds(usdcEntry)) expect(pointIds.has(id)).toBe(true);
  });

  it('reports an unreadable pool, a missing point entry and a mismatched spool and keeps the rest', () => {
    const { rewards: json } = rewardsFixture();
    delete json.incentivePoolEntries[0].value.stakes;
    json.incentivePointEntries = json.incentivePointEntries.filter((entry: any) => !entry.name.endsWith('::mpoints::MPOINTS'));
    json.spools[0].rewardsPool.spool_id = '0xother';
    const { rewards, problems } = assembleScallopRewards(json as ScallopRewardsJson);
    expect(problems).toEqual([
      expect.stringMatching(/incentive_pool\.value\.stakes/),
      expect.stringMatching(/incentive point 0x[0-9a-f]+ was not read/),
      expect.stringMatching(/belongs to spool 0xother/),
    ]);
    expect(rewards.incentivePools).toHaveLength(3);
    expect(rewards.spools).toHaveLength(2);
  });

  it('treats an unreadable config as a switched-off program', () => {
    const { rewards: json } = rewardsFixture();
    delete json.incentiveConfig.enabled;
    const { rewards, problems } = assembleScallopRewards(json as ScallopRewardsJson);
    expect(rewards.borrowIncentiveEnabled).toBe(false);
    expect(problems).toEqual([expect.stringMatching(/incentive_config\.enabled/)]);
  });
});

describe('withScallopRewards on real data', () => {
  it('pays borrowers of SUI and USDC in sSCA until the budget runs out, and suppliers nothing', () => {
    const { sui, usdc, musd, lofi, problems } = apply();
    expect(problems).toEqual([]);
    // Every spool has finished or pays at a zero rate.
    for (const reserve of [sui, usdc, musd, lofi]) {
      expect(reserve.supplyRewards).toEqual([]);
      expect(reserve.supplyRewardApr).toBe(0);
    }
    // Only the sSCA stream still has points left; the SCA, SUI and sSUI ones are spent.
    expect(usdc.borrowRewards).toHaveLength(1);
    const stream = usdc.borrowRewards[0]!;
    expect(stream.coinType).toBe(S_SCA);
    expect(stream.emissionRawPerYear).toBeCloseTo((2_695_531_307 / 10) * YEAR_S, 0);
    expect(stream.endsAtMs).toBeCloseTo((1_796_840_622 + 127_598_365_492_640 / 269_553_130.7) * 1000, -3);
    expect(stream.startsAtMs).toBe(1_734_372_782_000);
    expect(stream.budgetRaw).toBe(16_756_554_785_731_532 + 127_598_365_492_640);
    // SCA is not among the sample's reserves, so sSCA has no price here.
    expect(stream.apr).toBeNull();
    expect(usdc.borrowRewardApr).toBe(0);
    expect(sui.borrowRewards.map((reward) => reward.coinType)).toEqual([S_SCA]);
    // MUSD's streams are spent; LOFI's pool has less staked than its minimum.
    expect(musd.borrowRewards).toEqual([]);
    expect(lofi.borrowRewards).toEqual([]);
  });

  it('values an sCoin reward at its coin price times the supply index, unboosted', () => {
    const rewards = raw();
    const sSui = point(rewards, USDC, S_SUI);
    sSui.remainingPoints = 10n ** 15n;
    const { usdc, sui } = apply(rewards);
    const stream = usdc.borrowRewards.find((reward) => reward.coinType === S_SUI)!;

    const sSuiUsd = sui.priceUsd * sui.supplyIndex;
    const rewardUsdPerYear = ((7_384_998 / 10) * YEAR_S * sSuiUsd) / 1e9;
    const weightedDebtUsd = (158_915_528_747 / 1e6) * usdc.priceUsd;
    // A borrower without veSCA counts a quarter of the debt.
    expect(stream.apr).toBeCloseTo((rewardUsdPerYear * 0.25) / weightedDebtUsd, 12);
    expect(stream.apr).toBeGreaterThan(0);
    expect(usdc.borrowRewardApr).toBeCloseTo(stream.apr!, 12);
    // A new plain debt joins at that quarter weight: the pot is shared by four times the weighted debt.
    expect(stream.sharedByUsd).toBeCloseTo(weightedDebtUsd / 0.25, 6);
  });

  it('values a spool by the coins its staked market coins redeem for', () => {
    const rewards = raw();
    const spool = rewards.spools.find((candidate) => canonicalCoinType(candidate.coinType) === SUI)!;
    spool.pointsPerPeriod = 1_000_000_000n;
    spool.maxPoints = spool.distributedPoints + 10n ** 18n;
    const { sui } = apply(rewards);
    expect(sui.supplyRewards).toHaveLength(1);
    const stream = sui.supplyRewards[0]!;
    expect(stream.coinType).toBe(SUI);
    expect(stream.emissionRawPerYear).toBeCloseTo(1e8 * YEAR_S, 0);
    // Paid in SUI on staked sSUI: the price cancels, the supply index does not.
    expect(stream.apr).toBeCloseTo((0.1 * YEAR_S) / ((642_926_296_196_628 / 1e9) * sui.supplyIndex), 9);
    expect(stream.endsAtMs).toBeCloseTo((spool.lastUpdateSecs + 1e18 / 1e8) * 1000, -3);
    expect(stream.budgetRaw).toBe(Number(spool.maxPoints));
    expect(sui.supplyRewardApr).toBe(stream.apr);
    // Shared only by what is staked in the spool.
    expect(stream.sharedByUsd).toBeCloseTo((642_926_296_196_628 / 1e9) * sui.supplyIndex * sui.priceUsd, 3);
  });

  it('pays the reward pool exchange rate per point', () => {
    const rewards = raw();
    const spool = rewards.spools.find((candidate) => canonicalCoinType(candidate.coinType) === SUI)!;
    spool.pointsPerPeriod = 1_000_000_000n;
    spool.maxPoints = spool.distributedPoints + 10n ** 18n;
    const plain = apply(rewards).sui.supplyRewards[0]!;
    spool.exchangeRateNumerator = 3n;
    spool.exchangeRateDenominator = 2n;
    const scaled = apply(rewards).sui.supplyRewards[0]!;
    expect(scaled.emissionRawPerYear).toBeCloseTo(plain.emissionRawPerYear! * 1.5, 0);
    expect(scaled.apr).toBeCloseTo(plain.apr! * 1.5, 12);
  });

  it('pays nothing once a program has ended, is switched off or has no rate', () => {
    const ended = apply(raw(), 1_797_400_000_000);
    expect(ended.usdc.borrowRewards).toEqual([]);

    const off = raw();
    off.borrowIncentiveEnabled = false;
    expect(apply(off).usdc.borrowRewards).toEqual([]);

    const zero = raw();
    point(zero, USDC, S_SCA).pointsPerPeriod = 0n;
    expect(apply(zero).usdc.borrowRewards).toEqual([]);
  });

  it('keeps the stream but no APR when nobody is earning it or the debt is unpriced', () => {
    const empty = raw();
    const sSui = point(empty, USDC, S_SUI);
    sSui.remainingPoints = 10n ** 15n;
    sSui.weightedAmount = 0n;
    const stream = apply(empty).usdc.borrowRewards.find((reward) => reward.coinType === S_SUI)!;
    expect(stream.apr).toBeNull();
    expect(stream.emissionRawPerYear).toBeGreaterThan(0);

    // The market fixture's MUSD price is three days old.
    const unpriced = raw();
    const musdPoint = point(unpriced, MUSD, S_SUI);
    musdPoint.remainingPoints = 10n ** 15n;
    const { musd } = apply(unpriced);
    expect(musd.priceTrusted).toBe(false);
    expect(musd.borrowRewards.map((reward) => reward.apr)).toEqual([null]);
  });

  it('reports a running program for a coin with no reserve', () => {
    const rewards = raw();
    const spool = rewards.spools.find((candidate) => candidate.coinType.endsWith('::cetus::CETUS'))!;
    spool.maxPoints = spool.distributedPoints + 10n ** 15n;
    const { problems } = apply(rewards);
    expect(problems).toEqual([expect.stringMatching(/cetus::CETUS has no reserve/)]);
  });
});

describe('scallopEmissionsAt', () => {
  /** The fixture's borrow incentives as past states: the config, each pool entry and its points. */
  function pastBorrowState() {
    const { rewards } = rewardsFixture();
    const objects = new Map<string, unknown>([['0xconfig', rewards.incentiveConfig]]);
    const points: ScallopRewardsLayout['points'] = [];
    for (const entry of rewards.incentivePoolEntries as any[]) {
      objects.set(entry.id, entry);
      for (const entryId of scallopIncentivePointFieldIds(entry)) points.push({ entryId, debtCoinType: entry.value.pool_type, poolEntryId: entry.id });
    }
    for (const entry of rewards.incentivePointEntries as any[]) objects.set(entry.id, entry);
    const layout: ScallopRewardsLayout = { spools: [], points, configId: '0xconfig' };
    return { rewards, objects, layout, usdcEntry: (rewards.incentivePoolEntries as any[]).find((entry) => entry.name.endsWith('::usdc::USDC')) };
  }
  const usdcLines = (lines: Map<string, number>) => [...lines.keys()].filter((line) => line.startsWith(`scallop|${USDC}|borrow`));

  it('counts a borrow incentive on the days it paid, by the rules of today', () => {
    const { rewards, objects, layout, usdcEntry } = pastBorrowState();
    const atMs = rewardsFixture().capturedAtMs;
    expect(usdcLines(scallopEmissionsAt(layout, objects, atMs)).length).toBeGreaterThan(0);

    // Below the pool's minimum stakes nothing is paid.
    objects.set(usdcEntry.id, { ...usdcEntry, value: { ...usdcEntry.value, stakes: '1', min_stakes: '10000' } });
    expect(usdcLines(scallopEmissionsAt(layout, objects, atMs))).toEqual([]);

    // The switch off: no borrow incentive anywhere.
    const { objects: all, layout: same } = pastBorrowState();
    all.set('0xconfig', { ...rewards.incentiveConfig, enabled: false });
    expect([...scallopEmissionsAt(same, all, atMs).keys()].filter((line) => line.includes('|borrow|'))).toEqual([]);
  });
});
