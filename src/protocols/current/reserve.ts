import { canonicalCoinType } from '../../chain/coin-type.ts';
import { describeError } from '../../chain/errors.ts';
import { decimalToNumber } from '../../math/fixed.ts';
import { aprToApyPerSecond, ratesFor } from '../../math/rates.ts';
import { MAX_PRICE_AGE_MS, MAX_SLOW_PRICE_AGE_MS, SECONDS_PER_YEAR } from '../../math/time.ts';
import type { MarketSnapshot, PairMode, RateModel, ReserveSnapshot, RewardStream } from '../../model.ts';
import { linearRewardEmission, type LinearProgram, type RewardCoin } from '../../rewards/emission.ts';
import { rewardLine, sumAprs } from '../../rewards/streams.ts';
import { CURRENT_DEFAULT_GROUP, CURRENT_PRICE_DECIMALS, CURRENT_SUI_BASE_TOKEN, CURRENT_USD_BASE_TOKEN } from './constants.ts';

/**
 * Current's lending state as raw integers, names after the Move structs. "Decimal" fields are
 * u256 scaled by 1e18, as in Suilend. Amounts are in the coin's smallest units.
 */
export interface CurrentReserveRaw {
  coinType: string;
  /** Debt owed to the reserve as of `indexUpdatedS`, Decimal. */
  debt: bigint;
  /** Interest and liquidation revenue the protocol keeps, Decimal. Part of `cash`. */
  cashReserve: bigint;
  /** Coins held by the reserve. */
  cash: bigint;
  /** Deposit receipts (cTokens) in existence. */
  totalSupply: bigint;
  /** Growth of debt since the reserve was created, Decimal. */
  borrowIndex: bigint;
  indexUpdatedS: number;
}

/** Borrow rate per second at four points of utilization, all Decimal. */
export interface CurrentInterestModelRaw {
  baseRatePerSec: bigint;
  midKink: bigint;
  rateOnMidKink: bigint;
  highKink: bigint;
  rateOnHighKink: bigint;
  maxRate: bigint;
}

export interface CurrentAssetConfigRaw {
  minBorrowAmount: bigint;
  /** Most debt the market may owe in this coin. */
  maxBorrowAmount: bigint;
  /** Most the reserve may hold for suppliers. */
  maxDepositAmount: bigint;
  /** Share of borrow interest the protocol keeps, Decimal. */
  repayFeeRate: bigint;
  /** Share of seized collateral the protocol keeps in a liquidation, Decimal. */
  liquidationFeeRate: bigint;
}

export interface CurrentAssetRaw {
  coinType: string;
  interestModel: CurrentInterestModelRaw;
  /** `null` when the asset has no config attached. */
  config: CurrentAssetConfigRaw | null;
  depositPaused: boolean;
  borrowPaused: boolean;
  withdrawPaused: boolean;
}

/**
 * Limits what may leave within a rolling window of `segments` slices of `segmentS` seconds.
 * Each slice remembers the index (time / `segmentS`) it was last written in.
 */
export interface CurrentLimiterRaw {
  limit: bigint;
  segmentS: number;
  segments: Array<{ index: number; value: bigint }>;
}

/** A coin's terms within one e-mode group. */
export interface CurrentEmodeAssetRaw {
  coinType: string;
  /** Decimal; 0 means the coin is no collateral in the group. */
  collateralFactor: bigint;
  liquidationFactor: bigint;
  /** Extra collateral seized per unit of debt repaid, Decimal. */
  liquidationIncentive: bigint;
  borrowWeight: bigint;
  /** Most the group may owe in this coin; 0 means it cannot be borrowed in the group. */
  maxBorrowAmount: bigint;
  /** `null` when the group sets no flash loan fee for the coin. */
  flashLoanFeeRate: bigint | null;
  /** Withdrawals and loans in the coin by positions of the group. */
  withdrawLimiter: CurrentLimiterRaw | null;
  borrowLimiter: CurrentLimiterRaw | null;
}

/** A set of coins positions opt into together, with terms of its own. */
export interface CurrentEmodeGroupRaw {
  groupId: number;
  /** The oracle's base token prices are read in for this group. */
  baseToken: number;
  assets: CurrentEmodeAssetRaw[];
  /** Debt owed by positions of the group, by canonical coin type, Decimal. */
  borrowed: Map<string, bigint>;
}

export interface CurrentPoolRewardRaw extends LinearProgram {
  coinType: string;
}

/** Programs paying one side of one coin. */
export interface CurrentRewardManagerRaw {
  coinType: string;
  /** Deposit side: cTokens. Borrow side: debt in coin units as of each position's last update. */
  totalShares: bigint;
  poolRewards: CurrentPoolRewardRaw[];
  /** The table entry (field object) holding it, where it was read from the chain. */
  fieldId?: string;
}

export interface CurrentPriceRaw {
  coinType: string;
  spot: bigint;
  spotUpdatedS: number;
  ema: bigint;
}

export interface CurrentMarketRef {
  id: string;
  /** The market's marker type, e.g. `MainMarket`. */
  label: string;
}

export interface CurrentMarketRaw {
  market: CurrentMarketRef;
  reserves: CurrentReserveRaw[];
  assets: CurrentAssetRaw[];
  groups: CurrentEmodeGroupRaw[];
  depositRewards: CurrentRewardManagerRaw[];
  borrowRewards: CurrentRewardManagerRaw[];
  /** Positions ever opened. */
  obligationCount: number;
  /** The market's emergency stop. */
  circuitBreak: boolean;
  /** Share of a debt one liquidation may repay, Decimal. Absent when not read. */
  closeFactor?: bigint;
}

/** Prices by base token, then by canonical coin type. */
export type CurrentPrices = ReadonlyMap<number, ReadonlyMap<string, CurrentPriceRaw>>;

const SUI = canonicalCoinType('0x2::sui::SUI');
/**
 * Puts the coins the oracle prices in SUI (`suiPriced`, haSUI and other staking tokens) into the
 * dollar prices, as the contract's `get_usd_price` does: the price in SUI times SUI's own. The
 * dollar entry such a coin may still have is a leftover nobody updates. A rate older than
 * `MAX_SLOW_PRICE_AGE_MS` dates the price, which then counts as stale (the oracle often leaves one
 * for a day or two).
 */
export function priceInDollars(prices: Map<number, Map<string, CurrentPriceRaw>>, suiPriced: ReadonlySet<string>, nowMs: number): void {
  const dollars = prices.get(CURRENT_USD_BASE_TOKEN);
  const sui = dollars?.get(SUI);
  if (dollars === undefined) return;
  const unit = 10n ** BigInt(CURRENT_PRICE_DECIMALS);
  for (const coinType of suiPriced) {
    const rate = prices.get(CURRENT_SUI_BASE_TOKEN)?.get(coinType);
    if (rate === undefined || sui === undefined) {
      dollars.delete(coinType);
      continue;
    }
    const stale = nowMs - rate.spotUpdatedS * 1000 > MAX_SLOW_PRICE_AGE_MS;
    dollars.set(coinType, {
      coinType: rate.coinType,
      spot: (rate.spot * sui.spot) / unit,
      ema: (rate.ema * sui.ema) / unit,
      spotUpdatedS: stale ? rate.spotUpdatedS : sui.spotUpdatedS,
    });
  }
}

/** Names an e-mode group of a market. */
export function currentGroupKey(marketId: string, groupId: number): string {
  return `${marketId}:${groupId}`;
}

/** Whether anyone may open a position in the group: the default one, or one of `openGroups`. */
function isOpen(marketId: string, groupId: number, openGroups: ReadonlySet<string>): boolean {
  return groupId === CURRENT_DEFAULT_GROUP || openGroups.has(currentGroupKey(marketId, groupId));
}

/** Borrow APR at each kink: the per-second rates of the contract times the seconds of a year. */
export function currentRateModel(model: CurrentInterestModelRaw, repayFeeRate: bigint): RateModel {
  const apr = (perSecond: bigint) => decimalToNumber(perSecond) * SECONDS_PER_YEAR;
  return {
    points: [
      { utilization: 0, borrowApr: apr(model.baseRatePerSec) },
      { utilization: decimalToNumber(model.midKink), borrowApr: apr(model.rateOnMidKink) },
      { utilization: decimalToNumber(model.highKink), borrowApr: apr(model.rateOnHighKink) },
      { utilization: 1, borrowApr: apr(model.maxRate) },
    ],
    reserveFactor: decimalToNumber(repayFeeRate),
  };
}

/** What has left through a limiter within its window ending at `nowS`, counted as the contract counts it. */
export function currentLimiterUsed(limiter: CurrentLimiterRaw, nowS: number): bigint {
  if (limiter.segmentS <= 0) return 0n;
  const current = Math.floor(nowS / limiter.segmentS);
  const oldest = current - limiter.segments.length + 1;
  return limiter.segments.reduce((sum, segment) => (segment.index >= oldest ? sum + segment.value : sum), 0n);
}

/**
 * The liquidator's bonus and the borrower's loss per unit of debt repaid: the contract seizes
 * collateral worth the debt times 1 + incentive and keeps its fee share of what it seized.
 */
export function currentLiquidationTerms(incentive: bigint, feeRate: bigint): { bonus: number; penalty: number } {
  const penalty = decimalToNumber(incentive);
  return { penalty, bonus: (1 + penalty) * (1 - decimalToNumber(feeRate)) - 1 };
}

/**
 * A coin's price in USD, trusted when it is fresh and kept in dollars (not in another coin).
 * `usable`: old, but not too old for a coin that grows slowly. The site lists such a reserve when
 * the coin is one (`isSlowPrice` in `src/site/export.ts`), and then needs its rewards' rates.
 */
function currentPricing(
  price: CurrentPriceRaw | undefined,
  baseToken: number,
  nowMs: number,
): { usd: number; smoothedUsd: number | null; trusted: boolean; usable: boolean; updatedAtMs: number } {
  if (price === undefined) return { usd: 0, smoothedUsd: null, trusted: false, usable: false, updatedAtMs: 0 };
  const scale = 10 ** CURRENT_PRICE_DECIMALS;
  const usd = Number(price.spot) / scale;
  const updatedAtMs = price.spotUpdatedS * 1000;
  const within = (ageMs: number) => baseToken === CURRENT_USD_BASE_TOKEN && usd > 0 && nowMs - updatedAtMs <= ageMs;
  return { usd, smoothedUsd: Number(price.ema) / scale, trusted: within(MAX_PRICE_AGE_MS), usable: within(MAX_SLOW_PRICE_AGE_MS), updatedAtMs };
}

/** Lines of one side of a reserve, by reward coin. */
function currentRewardLine(marketId: string, coinType: string, side: 'supply' | 'borrow'): (rewardCoinType: string) => string {
  const coin = canonicalCoinType(coinType);
  return (rewardCoinType) => rewardLine('current', marketId, coin, side, canonicalCoinType(rewardCoinType));
}

/** Every line's emission at `atMs` from the given reward managers. */
export function currentEmissionsAt(
  managers: ReadonlyArray<{ marketId: string; side: 'supply' | 'borrow'; manager: CurrentRewardManagerRaw }>,
  atMs: number,
): Map<string, number> {
  const lines = new Map<string, number>();
  for (const { marketId, side, manager } of managers) {
    const lineOf = currentRewardLine(marketId, manager.coinType, side);
    for (const reward of manager.poolRewards) {
      const emission = linearRewardEmission(reward, atMs);
      if (emission === 0) continue;
      const line = lineOf(reward.coinType);
      lines.set(line, (lines.get(line) ?? 0) + emission);
    }
  }
  return lines;
}

/** Everything about the markets a snapshot needs from outside them. */
export interface CurrentContext {
  nowMs: number;
  prices: CurrentPrices;
  /** Decimals by canonical coin type, for every reserve and reward coin. */
  decimals: ReadonlyMap<string, number>;
  /** E-mode groups open to all besides the default one, as `currentGroupKey`s. */
  openGroups: ReadonlySet<string>;
}

/**
 * Snapshots of every reserve of every market, on the terms of the default e-mode group: those
 * are the terms of a position that opts into no group. A reserve whose coin has no asset entry
 * or no known decimals is reported and skipped.
 */
export function currentSnapshots(markets: CurrentMarketRaw[], context: CurrentContext): { reserves: ReserveSnapshot[]; problems: string[] } {
  const problems: string[] = [];
  const reserves: ReserveSnapshot[] = [];
  // Reward coins are priced by their reserve in the same market, else by any market's.
  const everywhere = rewardCoinsOf(markets, context);
  for (const entry of markets) {
    const own = rewardCoinsOf([entry], context);
    const rewardCoins = new Map([...everywhere, ...own]);
    for (const raw of entry.reserves) {
      try {
        reserves.push(currentReserveToSnapshot(entry, raw, rewardCoins, context));
      } catch (error) {
        problems.push(`current ${entry.market.label} ${raw.coinType}: ${describeError(error)}`);
      }
    }
  }
  return { reserves, problems };
}

function defaultGroup(entry: CurrentMarketRaw): CurrentEmodeGroupRaw | undefined {
  return entry.groups.find((group) => group.groupId === CURRENT_DEFAULT_GROUP);
}

/** Coins with a trusted price in the given markets, for valuing rewards. The largest pool wins. */
function rewardCoinsOf(markets: CurrentMarketRaw[], context: CurrentContext): Map<string, RewardCoin> {
  const best = new Map<string, { coin: RewardCoin; poolUsd: number }>();
  for (const entry of markets) {
    const baseToken = defaultGroup(entry)?.baseToken ?? CURRENT_USD_BASE_TOKEN;
    for (const raw of entry.reserves) {
      const coinType = canonicalCoinType(raw.coinType);
      const decimals = context.decimals.get(coinType);
      const price = currentPricing(context.prices.get(baseToken)?.get(coinType), baseToken, context.nowMs);
      if (decimals === undefined || !price.trusted) continue;
      const poolUsd = (suppliedRaw(raw) / 10 ** decimals) * price.usd;
      const current = best.get(coinType);
      if (current === undefined || poolUsd > current.poolUsd) best.set(coinType, { coin: { decimals, priceUsd: price.usd }, poolUsd });
    }
  }
  return new Map([...best].map(([coinType, entry]) => [coinType, entry.coin]));
}

/** Coins owed to suppliers: what the reserve holds and is owed, less the protocol's share. */
function suppliedRaw(raw: CurrentReserveRaw): number {
  return Math.max(0, Number(raw.cash) + decimalToNumber(raw.debt) - decimalToNumber(raw.cashReserve));
}

function currentReserveToSnapshot(
  entry: CurrentMarketRaw,
  raw: CurrentReserveRaw,
  rewardCoins: ReadonlyMap<string, RewardCoin>,
  context: CurrentContext,
): ReserveSnapshot {
  const coinType = canonicalCoinType(raw.coinType);
  const asset = entry.assets.find((candidate) => canonicalCoinType(candidate.coinType) === coinType);
  if (asset === undefined) throw new Error('no asset entry for the reserve');
  if (asset.config === null) throw new Error('no asset config for the reserve');
  const decimals = context.decimals.get(coinType);
  if (decimals === undefined) throw new Error('coin decimals unknown');
  const scale = 10 ** decimals;
  const group = defaultGroup(entry);
  const terms = group?.assets.find((candidate) => canonicalCoinType(candidate.coinType) === coinType);
  const baseToken = group?.baseToken ?? CURRENT_USD_BASE_TOKEN;
  const price = currentPricing(context.prices.get(baseToken)?.get(coinType), baseToken, context.nowMs);
  const nowS = Math.floor(context.nowMs / 1000);

  const { cashReserve, borrowed, available } = lentOf(raw, scale);
  const supplied = suppliedRaw(raw) / scale;
  const rateModel = currentRateModel(asset.interestModel, asset.config.repayFeeRate);
  const rates = ratesFor(rateModel, { borrowed, available });
  const tokensPerReceipt = raw.totalSupply > 0n ? suppliedRaw(raw) / Number(raw.totalSupply) : 1;

  const supplyCap = Number(asset.config.maxDepositAmount) / scale;
  const borrowCap = Number(asset.config.maxBorrowAmount) / scale;
  const closed = entry.circuitBreak;
  // A coin that only restricted groups take is closed to visitors (a vault's own receipt).
  const takesDeposits = entry.groups.some(
    (candidate) =>
      isOpen(entry.market.id, candidate.groupId, context.openGroups) && candidate.assets.some((item) => canonicalCoinType(item.coinType) === coinType),
  );
  const depositCapacity = closed || asset.depositPaused || !takesDeposits ? 0 : Math.max(0, supplyCap - supplied);
  const borrowCapacity = closed || asset.borrowPaused || terms === undefined ? 0 : groupBorrowRoom(group!, terms, borrowCap - borrowed, available, scale, nowS);

  const withdraw = terms?.withdrawLimiter ?? null;
  // A coin that is no collateral is never seized.
  const liquidation =
    terms === undefined || terms.collateralFactor === 0n
      ? { bonus: 0, penalty: 0 }
      : currentLiquidationTerms(terms.liquidationIncentive, asset.config.liquidationFeeRate);

  const sideRewards = (managers: CurrentRewardManagerRaw[], side: 'supply' | 'borrow', tokensPerShare: number) => {
    const manager = managers.find((candidate) => canonicalCoinType(candidate.coinType) === coinType);
    if (manager === undefined) return [];
    const stakedUsd = price.usable ? (Number(manager.totalShares) / scale) * tokensPerShare * price.usd : 0;
    return rewardStreams(manager, stakedUsd, rewardCoins, context.nowMs, currentRewardLine(entry.market.id, coinType, side));
  };
  const supplyRewards = sideRewards(entry.depositRewards, 'supply', tokensPerReceipt);
  const borrowRewards = sideRewards(entry.borrowRewards, 'borrow', 1);

  return {
    protocol: 'current',
    marketId: entry.market.id,
    marketLabel: entry.market.label,
    coinType,
    priceUsd: price.usd,
    priceTrusted: price.trusted,
    priceUpdatedAtMs: price.updatedAtMs,
    priceSmoothedUsd: price.smoothedUsd,
    borrowed,
    available,
    supplied,
    utilization: rates.utilization,
    borrowApr: rates.borrowApr,
    supplyApr: rates.supplyApr,
    borrowApy: aprToApyPerSecond(rates.borrowApr),
    supplyApy: aprToApyPerSecond(rates.supplyApr),
    rateModel,
    borrowIndex: decimalToNumber(raw.borrowIndex),
    supplyIndex: tokensPerReceipt,
    supplyRewards,
    borrowRewards,
    supplyRewardApr: sumAprs(supplyRewards),
    borrowRewardApr: sumAprs(borrowRewards),
    depositCapacity,
    borrowCapacity,
    supplyCap,
    borrowCap,
    supplyCapUsd: null,
    borrowCapUsd: null,
    outflowLimit: withdraw === null ? null : Number(withdraw.limit) / scale,
    outflowUsed: withdraw === null ? null : Number(currentLimiterUsed(withdraw, nowS)) / scale,
    outflowWindowSeconds: withdraw === null ? null : withdraw.segmentS * withdraw.segments.length,
    ...(closed || asset.withdrawPaused ? { withdrawPaused: true as const } : {}),
    openLtv: terms === undefined ? 0 : decimalToNumber(terms.collateralFactor),
    liquidationThreshold: terms === undefined ? 0 : decimalToNumber(terms.liquidationFactor),
    liquidationBonus: liquidation.bonus,
    liquidationPenalty: liquidation.penalty,
    ...(entry.closeFactor === undefined ? {} : { liquidationTakes: { share: decimalToNumber(entry.closeFactor), of: 'debt' as const } }),
    collateralDeposited: null,
    collateralCap: null,
    collateralEarnsInterest: true,
    borrowWeight: terms === undefined ? 1 : decimalToNumber(terms.borrowWeight),
    borrowFee: 0,
    flashLoanFee: terms?.flashLoanFeeRate == null ? null : decimalToNumber(terms.flashLoanFeeRate),
    protocolFees: cashReserve,
    supplierCount: null,
    borrowerCount: null,
    isolated: false,
    stateUpdatedAtMs: raw.indexUpdatedS * 1000,
  };
}

/**
 * Coins a position of the group can still borrow: the least of the idle coins, the market's
 * debt cap, the group's own cap and its rolling loan limit.
 */
function groupBorrowRoom(
  group: CurrentEmodeGroupRaw,
  terms: CurrentEmodeAssetRaw,
  marketCapRoom: number,
  available: number,
  scale: number,
  nowS: number,
): number {
  const groupBorrowed = decimalToNumber(group.borrowed.get(canonicalCoinType(terms.coinType)) ?? 0n) / scale;
  const groupRoom = Number(terms.maxBorrowAmount) / scale - groupBorrowed;
  const limiter = terms.borrowLimiter;
  const limiterRoom = limiter === null ? Infinity : Number(limiter.limit - currentLimiterUsed(limiter, nowS)) / scale;
  return Math.max(0, Math.min(available, marketCapRoom, groupRoom, limiterRoom));
}

/** Programs paying right now, each valued against the positions that share it. */
function rewardStreams(
  manager: CurrentRewardManagerRaw,
  stakedUsd: number,
  rewardCoins: ReadonlyMap<string, RewardCoin>,
  nowMs: number,
  lineOf: (rewardCoinType: string) => string,
): RewardStream[] {
  const streams: RewardStream[] = [];
  for (const reward of manager.poolRewards) {
    const emissionRawPerYear = linearRewardEmission(reward, nowMs);
    if (emissionRawPerYear === 0) continue;
    const coinType = canonicalCoinType(reward.coinType);
    const coin = rewardCoins.get(coinType);
    const apr = coin !== undefined && stakedUsd > 0 ? ((emissionRawPerYear / 10 ** coin.decimals) * coin.priceUsd) / stakedUsd : null;
    streams.push({
      coinType,
      apr,
      endsAtMs: reward.endTimeMs,
      startsAtMs: reward.startTimeMs,
      emissionRawPerYear,
      budgetRaw: Number(reward.totalRewards),
      line: lineOf(coinType),
    });
  }
  return streams;
}

/** Market-wide facts. Current limits outflow per coin and group, not per market. */
export function currentMarketSnapshots(markets: CurrentMarketRaw[]): MarketSnapshot[] {
  return markets.map((entry) => ({
    protocol: 'current' as const,
    marketId: entry.market.id,
    marketLabel: entry.market.label,
    accountCount: entry.obligationCount,
    outflowLimitUsd: null,
    outflowUsedUsd: null,
    outflowWindowSeconds: null,
    badDebtUsd: null,
  }));
}

/** What a pool has lent and can still lend, in whole coins. */
function lentOf(raw: CurrentReserveRaw, scale: number): { cashReserve: number; borrowed: number; available: number } {
  const cashReserve = decimalToNumber(raw.cashReserve) / scale;
  // The protocol's share sits in the cash and may not be lent.
  return { cashReserve, borrowed: decimalToNumber(raw.debt) / scale, available: Math.max(0, Number(raw.cash) / scale - cashReserve) };
}

/**
 * Terms of the e-mode groups other than the default one, as (collateral, debt) pairs: a position
 * in the group may borrow the debt coin against the collateral coin at these terms. The borrow
 * weight of the debt coin is folded into the LTVs, so they compare with other apps' pairs. Only a
 * group in `openGroups` is active, and only for a loop: visitors enter it through Current's
 * leverage app, whose positions cannot simply borrow. The others are for approved addresses. Each group has a debt
 * cap and a rolling loan limit of its own (`borrowCapacity`).
 */
export function currentPairModes(markets: CurrentMarketRaw[], context: Pick<CurrentContext, 'nowMs' | 'decimals' | 'openGroups'>): PairMode[] {
  const modes: PairMode[] = [];
  const nowS = Math.floor(context.nowMs / 1000);
  for (const entry of markets) {
    const assets = new Map(entry.assets.map((asset) => [canonicalCoinType(asset.coinType), asset]));
    const reserves = new Map(entry.reserves.map((raw) => [canonicalCoinType(raw.coinType), raw]));
    for (const group of entry.groups) {
      if (group.groupId === CURRENT_DEFAULT_GROUP) continue;
      for (const collateral of group.assets) {
        if (collateral.collateralFactor === 0n) continue;
        const collateralCoinType = canonicalCoinType(collateral.coinType);
        const asset = assets.get(collateralCoinType);
        if (!reserves.has(collateralCoinType) || asset?.config == null) continue;
        const liquidation = currentLiquidationTerms(collateral.liquidationIncentive, asset.config.liquidationFeeRate);
        for (const debt of group.assets) {
          const debtCoinType = canonicalCoinType(debt.coinType);
          const reserve = reserves.get(debtCoinType);
          if (debtCoinType === collateralCoinType || reserve === undefined || !borrowable(debt)) continue;
          const weight = decimalToNumber(debt.borrowWeight) || 1;
          // Usable only while the debt coin may be borrowed and the collateral coin deposited,
          // as the reserve snapshots count them; an unknown debt asset counts as paused.
          const debtAsset = assets.get(debtCoinType);
          const paused = debtAsset === undefined || debtAsset.borrowPaused || asset.depositPaused;
          const decimals = context.decimals.get(debtCoinType);
          const scale = 10 ** (decimals ?? 0);
          const { borrowed, available } = lentOf(reserve, scale);
          const capRoom = debtAsset?.config == null ? 0 : Number(debtAsset.config.maxBorrowAmount) / scale - borrowed;
          modes.push({
            protocol: 'current',
            marketId: entry.market.id,
            modeId: String(group.groupId),
            collateralCoinType,
            debtCoinType,
            openLtv: decimalToNumber(collateral.collateralFactor) / weight,
            liquidationThreshold: decimalToNumber(collateral.liquidationFactor) / weight,
            liquidationBonus: liquidation.bonus,
            liquidationPenalty: liquidation.penalty,
            active: isOpen(entry.market.id, group.groupId, context.openGroups) && !entry.circuitBreak && !paused,
            loopOnly: true,
            borrowCapacity: decimals === undefined ? 0 : groupBorrowRoom(group, debt, capRoom, available, scale, nowS),
          });
        }
      }
    }
  }
  return modes;
}

/** Whether a position of the group may borrow the coin at all. */
function borrowable(terms: CurrentEmodeAssetRaw): boolean {
  return terms.maxBorrowAmount > 0n && (terms.borrowLimiter === null || terms.borrowLimiter.limit > 0n);
}
