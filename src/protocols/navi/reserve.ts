import { canonicalCoinType } from '../../chain/coin-type.ts';
import { aprToApyPerSecond, ratesFor } from '../../math/rates.ts';
import { MAX_PRICE_AGE_MS, MS_PER_YEAR } from '../../math/time.ts';
import type { MarketSnapshot, PairMode, RateModel, RatePoint, ReserveSnapshot, RewardStream } from '../../model.ts';
import { rewardLine, sumAprs } from '../../rewards/streams.ts';
import { NAVI_BALANCE_DECIMALS, NAVI_MAIN_MARKET_LABEL, RAY } from './constants.ts';

const BALANCE_SCALE = 10 ** NAVI_BALANCE_DECIMALS;

/** The fields of an on-chain NAVI `ReserveData` the aggregator needs. "Ray" means scaled by 1e27. */
export interface NaviReserveRaw {
  assetId: number;
  /** Key of this reserve's price in the oracle table. */
  oracleId: number;
  coinType: string;
  isIsolated: boolean;
  /** Maximum total supply, in 9-decimal token units, ray. */
  supplyCapCeiling: bigint;
  /** Maximum total debt as a share of total supply, ray. */
  borrowCapCeiling: bigint;
  /** Supply before interest, 9-decimal token units. Multiply by the index to get the balance. */
  scaledSupply: bigint;
  scaledBorrow: bigint;
  /** Accounts with a supply or a borrow entry in this reserve. */
  supplierCount: number;
  borrowerCount: number;
  /** Growth of supply and debt since the reserve was created, ray. */
  supplyIndex: bigint;
  borrowIndex: bigint;
  /** Yearly rates as the protocol last computed them, ray. */
  currentSupplyRate: bigint;
  currentBorrowRate: bigint;
  lastUpdateTimestampMs: number;
  /** All ray. */
  ltv: bigint;
  liquidationThreshold: bigint;
  liquidationBonus: bigint;
  /** Share of the collateral's value one liquidation may take. */
  liquidationRatio: bigint;
  baseRate: bigint;
  multiplier: bigint;
  jumpRateMultiplier: bigint;
  optimalUtilization: bigint;
  reserveFactor: bigint;
}

export interface NaviPriceRaw {
  oracleId: number;
  /** Price in USD times 10^decimal. */
  value: bigint;
  decimal: number;
  timestampMs: number;
}

/** One incentive rule: a stream of reward coins shared by one side of one asset. */
export interface NaviRewardRuleRaw {
  assetId: number;
  side: 'supply' | 'borrow';
  enabled: boolean;
  rewardCoinType: string;
  /** Raw reward-coin units paid per millisecond, ray. */
  ratePerMs: bigint;
}

/** One asset's role and terms inside an e-mode pair. Values are ray. */
export interface NaviEmodeSideRaw {
  assetId: number;
  isCollateral: boolean;
  isDebt: boolean;
  ltv: bigint;
  liquidationThreshold: bigint;
  liquidationBonus: bigint;
}

/** An e-mode: two assets that get better terms when one backs a loan of the other. */
export interface NaviEmodePairRaw {
  modeId: string;
  active: boolean;
  assetA: NaviEmodeSideRaw;
  assetB: NaviEmodeSideRaw;
}

export interface NaviState {
  storageId: string;
  /** `MAIN` for NAVI's main market (the default), `PRIME_<n>` for a NAVI Prime isolated market. */
  marketLabel?: string;
  /**
   * The market's storage id where reward lines must name it: NAVI Prime's markets number their
   * assets from 0 like the main market, whose lines keep their old form.
   */
  lineMarket?: string;
  /**
   * Oracle ids of coins this market does not hold, by canonical coin type, to value reward coins
   * by (a Prime market pays rewards in coins only the main market lists).
   */
  rewardPriceOracles?: ReadonlyMap<string, number>;
  reserves: NaviReserveRaw[];
  prices: NaviPriceRaw[];
  rules: NaviRewardRuleRaw[];
  /** One-time fee on borrowed amounts, basis points. */
  borrowFeeBps: bigint;
  /**
   * Assets with their own borrow fee, which replaces `borrowFeeBps` for them (SUI and WBTC pay
   * none on 2026-12-09). Without it every asset is charged `borrowFeeBps`, which can only
   * overstate the cost.
   */
  assetBorrowFeeBps?: ReadonlyMap<number, bigint>;
  emodePairs?: NaviEmodePairRaw[];
  /** Accounts that have ever used the market. */
  accountCount?: number;
}

/** Market-wide facts NAVI exposes: the number of accounts. */
export function naviMarketSnapshot(state: NaviState): MarketSnapshot[] {
  if (state.accountCount === undefined) return [];
  return [
    {
      protocol: 'navi',
      marketId: state.storageId,
      marketLabel: state.marketLabel ?? NAVI_MAIN_MARKET_LABEL,
      accountCount: state.accountCount,
      outflowLimitUsd: null,
      outflowUsedUsd: null,
      outflowWindowSeconds: null,
      badDebtUsd: null,
    },
  ];
}

/**
 * E-mode pairs as (collateral, debt) terms. A pair lists two assets, each flagged as usable
 * for collateral, for debt or both; the collateral side carries the LTV and threshold.
 * A pair that names an asset the market does not have is skipped.
 */
export function naviPairModes(state: NaviState): PairMode[] {
  const coinTypes = new Map(state.reserves.map((reserve) => [reserve.assetId, canonicalCoinType(reserve.coinType)]));
  const modes: PairMode[] = [];
  for (const pair of state.emodePairs ?? []) {
    for (const [collateral, debt] of [
      [pair.assetA, pair.assetB],
      [pair.assetB, pair.assetA],
    ] as const) {
      const collateralCoinType = coinTypes.get(collateral.assetId);
      const debtCoinType = coinTypes.get(debt.assetId);
      if (!collateral.isCollateral || !debt.isDebt) continue;
      if (collateralCoinType === undefined || debtCoinType === undefined) continue;
      modes.push({
        protocol: 'navi',
        marketId: state.storageId,
        modeId: pair.modeId,
        collateralCoinType,
        debtCoinType,
        openLtv: rayToNumber(collateral.ltv),
        liquidationThreshold: rayToNumber(collateral.liquidationThreshold),
        liquidationBonus: rayToNumber(collateral.liquidationBonus),
        liquidationPenalty: rayToNumber(collateral.liquidationBonus),
        active: pair.active,
      });
    }
  }
  return modes;
}

/**
 * NAVI prices a liquid staking token set by `oracle::set_composite` as its own feed times a
 * redemption-rate feed; `composites` maps the token's oracle id to the rate's. Worked out as the
 * contract's `get_token_price` does: the token's entry times the rate entry over 10^(rate's
 * decimal), in the token's decimal, as fresh as the older of the two. A token whose rate entry is
 * missing is left unpriced, as the contract aborts on it.
 */
export function composeNaviPrices(prices: NaviPriceRaw[], composites: ReadonlyMap<number, number>): NaviPriceRaw[] {
  if (composites.size === 0) return prices;
  const byId = new Map(prices.map((price) => [price.oracleId, price]));
  return prices.flatMap((price) => {
    const ratioId = composites.get(price.oracleId);
    if (ratioId === undefined) return [price];
    const ratio = byId.get(ratioId);
    if (ratio === undefined) return [];
    return [
      {
        oracleId: price.oracleId,
        value: (price.value * ratio.value) / 10n ** BigInt(ratio.decimal),
        decimal: price.decimal,
        timestampMs: Math.min(price.timestampMs, ratio.timestampMs),
      },
    ];
  });
}

/**
 * Snapshots for every NAVI reserve. `coinDecimals` gives the real decimals of reward coins by
 * canonical coin type; they are not stored in the lending state.
 */
export function naviSnapshots(
  state: NaviState,
  coinDecimals: ReadonlyMap<string, number>,
  nowMs: number,
): ReserveSnapshot[] {
  const prices = new Map(state.prices.map((price) => [price.oracleId, price]));
  const priced = state.reserves.map((raw) => ({ raw, price: pricing(prices.get(raw.oracleId), nowMs) }));

  // A reward coin is valued by NAVI's own fresh oracle price of that coin.
  const rewardPrices = new Map<string, number>();
  for (const { raw, price } of priced) {
    if (price.trusted) rewardPrices.set(canonicalCoinType(raw.coinType), price.usd);
  }
  for (const [coinType, oracleId] of state.rewardPriceOracles ?? []) {
    const price = pricing(prices.get(oracleId), nowMs);
    if (!rewardPrices.has(coinType) && price.trusted) rewardPrices.set(coinType, price.usd);
  }

  return priced.map(({ raw, price }) => {
    const supplied = balance(raw.scaledSupply, raw.supplyIndex);
    const borrowed = balance(raw.scaledBorrow, raw.borrowIndex);
    const available = Math.max(0, supplied - borrowed);

    const rateModel = naviRateModel(raw);
    const rates = ratesFor(rateModel, { borrowed, available });

    const supplyCap = Number(raw.supplyCapCeiling / RAY) / BALANCE_SCALE;
    const borrowCap = rayToNumber(raw.borrowCapCeiling) * supplied;

    const rulesOf = (side: NaviRewardRuleRaw['side'], sideUsd: number): RewardStream[] =>
      state.rules
        .filter((rule) => rule.assetId === raw.assetId && rule.side === side)
        .flatMap((rule) => rewardStream(rule, sideUsd, rewardPrices, coinDecimals, state.lineMarket));
    // An untrusted own price values nothing: the reward APR is then unknown, not computed from an old price.
    const sideUsdPrice = price.trusted ? price.usd : 0;
    const supplyRewards = rulesOf('supply', supplied * sideUsdPrice);
    const borrowRewards = rulesOf('borrow', borrowed * sideUsdPrice);

    return {
      protocol: 'navi',
      marketId: state.storageId,
      marketLabel: state.marketLabel ?? NAVI_MAIN_MARKET_LABEL,
      coinType: canonicalCoinType(raw.coinType),
      priceUsd: price.usd,
      priceTrusted: price.trusted,
      priceUpdatedAtMs: price.updatedAtMs,
      priceSmoothedUsd: null,
      borrowed,
      available,
      supplied,
      utilization: rates.utilization,
      borrowApr: rates.borrowApr,
      supplyApr: rates.supplyApr,
      borrowApy: aprToApyPerSecond(rates.borrowApr),
      supplyApy: aprToApyPerSecond(rates.supplyApr),
      rateModel,
      borrowIndex: rayToNumber(raw.borrowIndex),
      supplyIndex: rayToNumber(raw.supplyIndex),
      supplyRewards,
      borrowRewards,
      supplyRewardApr: sumAprs(supplyRewards),
      borrowRewardApr: sumAprs(borrowRewards),
      depositCapacity: Math.max(0, supplyCap - supplied),
      borrowCapacity: Math.max(0, Math.min(available, borrowCap - borrowed)),
      supplyCap,
      // NAVI caps debt as a share of supply, so this cap moves with deposits.
      borrowCap,
      supplyCapUsd: null,
      borrowCapUsd: null,
      outflowLimit: null,
      outflowUsed: null,
      outflowWindowSeconds: null,
      openLtv: rayToNumber(raw.ltv),
      liquidationThreshold: rayToNumber(raw.liquidationThreshold),
      liquidationBonus: rayToNumber(raw.liquidationBonus),
      // NAVI states one bonus; the treasury's share comes out of it, not on top.
      liquidationPenalty: rayToNumber(raw.liquidationBonus),
      liquidationTakes: { share: rayToNumber(raw.liquidationRatio), of: 'collateral' },
      collateralDeposited: null,
      collateralCap: null,
      collateralEarnsInterest: true,
      borrowWeight: 1,
      borrowFee: Number(state.assetBorrowFeeBps?.get(raw.assetId) ?? state.borrowFeeBps) / 10_000,
      flashLoanFee: null,
      protocolFees: null,
      supplierCount: raw.supplierCount,
      borrowerCount: raw.borrowerCount,
      isolated: raw.isIsolated,
      stateUpdatedAtMs: raw.lastUpdateTimestampMs,
    } satisfies ReserveSnapshot;
  });
}

/**
 * NAVI's kinked curve as points: the base rate at zero, a gentle slope up to the optimal
 * utilization and a steep one after it. Both slopes are per unit of utilization.
 */
export function naviRateModel(raw: NaviReserveRaw): RateModel {
  const base = rayToNumber(raw.baseRate);
  const optimal = Math.min(1, Math.max(0, rayToNumber(raw.optimalUtilization)));
  const atOptimal = base + optimal * rayToNumber(raw.multiplier);
  const atFull = atOptimal + (1 - optimal) * rayToNumber(raw.jumpRateMultiplier);

  const points: RatePoint[] = [{ utilization: 0, borrowApr: base }];
  if (optimal > 0 && optimal < 1) points.push({ utilization: optimal, borrowApr: atOptimal });
  points.push({ utilization: 1, borrowApr: atFull });
  return { points, reserveFactor: rayToNumber(raw.reserveFactor) };
}

function pricing(price: NaviPriceRaw | undefined, nowMs: number): { usd: number; trusted: boolean; updatedAtMs: number } {
  if (price === undefined) return { usd: 0, trusted: false, updatedAtMs: 0 };
  const usd = Number(price.value) / 10 ** price.decimal;
  const fresh = nowMs - price.timestampMs <= MAX_PRICE_AGE_MS;
  return { usd, trusted: fresh && usd > 0, updatedAtMs: price.timestampMs };
}

/** Rules that pay right now. NAVI rules have no end date: they pay until the rate is changed. */
function rewardStream(
  rule: NaviRewardRuleRaw,
  sideUsd: number,
  rewardPrices: ReadonlyMap<string, number>,
  coinDecimals: ReadonlyMap<string, number>,
  lineMarket: string | undefined,
): RewardStream[] {
  const emissionRawPerYear = naviRuleEmission(rule);
  if (emissionRawPerYear === 0) return [];
  const coinType = canonicalCoinType(rule.rewardCoinType);
  const priceUsd = rewardPrices.get(coinType);
  const decimals = coinDecimals.get(coinType);
  let apr: number | null = null;
  if (priceUsd !== undefined && decimals !== undefined && sideUsd > 0) {
    apr = ((emissionRawPerYear / 10 ** decimals) * priceUsd) / sideUsd;
  }
  return [{ coinType, apr, endsAtMs: null, startsAtMs: null, emissionRawPerYear, budgetRaw: null, line: naviRewardLine(rule, lineMarket) }];
}

/** Reward coins a rule pays per year, raw units; 0 when it is switched off. */
export function naviRuleEmission(rule: NaviRewardRuleRaw): number {
  return rule.enabled && rule.ratePerMs > 0n ? rayToNumber(rule.ratePerMs) * MS_PER_YEAR : 0;
}

/**
 * The line of a rule: rules for the same asset, side and reward coin follow one another. A NAVI
 * Prime market's lines also name the market.
 */
export function naviRewardLine(rule: NaviRewardRuleRaw, market?: string): string {
  const asset = [rule.assetId, rule.side, canonicalCoinType(rule.rewardCoinType)];
  return market === undefined ? rewardLine('navi', ...asset) : rewardLine('navi', market, ...asset);
}

/** Balance in tokens: the stored amount grown by its index. */
function balance(scaled: bigint, index: bigint): number {
  return Number((scaled * index) / RAY) / BALANCE_SCALE;
}

/**
 * A ray value as a number. 1e27 is not exact in floating point, so the last nine digits are
 * dropped first: 0.75 in ray then comes out as exactly 0.75.
 */
function rayToNumber(value: bigint): number {
  return Number(value / 1_000_000_000n) / 1e18;
}
