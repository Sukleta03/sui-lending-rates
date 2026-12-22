import { describeError } from '../../chain/errors.ts';
import { aprToApyPerSecond, ratesFor } from '../../math/rates.ts';
import { MAX_PRICE_AGE_MS, MS_PER_YEAR } from '../../math/time.ts';
import type { MarketSnapshot, RateModel, ReserveSnapshot, RewardStream } from '../../model.ts';
import { canonicalCoinType } from '../../chain/coin-type.ts';
import { decimalToNumber } from '../../math/fixed.ts';
import { linearRewardEmission, type LinearProgram, type RewardCoin } from '../../rewards/emission.ts';
import { rewardLine, sumAprs } from '../../rewards/streams.ts';
import { SUILEND_CLOSE_FACTOR } from './constants.ts';

/**
 * The fields of an on-chain Suilend `Reserve` that the aggregator needs, as raw integers.
 * Names follow the Move struct. `Decimal` fields are u256 scaled by 1e18.
 */
export interface SuilendReserveRaw {
  /** Move `TypeName`, with or without the leading `0x`. */
  coinType: string;
  mintDecimals: number;
  /** USD price, Decimal. */
  price: bigint;
  /** Pyth price feed id the reserve is priced from, hex. */
  priceIdentifier: string;
  /** USD EMA price, Decimal. */
  smoothedPrice: bigint;
  priceLastUpdateTimestampS: number;
  /** Raw token units. */
  availableAmount: bigint;
  /** Raw units of the deposit receipt token. */
  ctokenSupply: bigint;
  /** Raw token units, Decimal. */
  borrowedAmount: bigint;
  /** Growth index of debt since the reserve was created, Decimal. */
  cumulativeBorrowRate: bigint;
  /** Raw token units, Decimal. */
  unclaimedSpreadFees: bigint;
  interestLastUpdateTimestampS: number;
  config: SuilendReserveConfigRaw;
  depositRewards: SuilendRewardManagerRaw;
  borrowRewards: SuilendRewardManagerRaw;
}

export interface SuilendReserveConfigRaw {
  openLtvPct: number;
  closeLtvPct: number;
  borrowWeightBps: bigint;
  /** Raw token units. */
  depositLimit: bigint;
  /** Raw token units. */
  borrowLimit: bigint;
  liquidationBonusBps: bigint;
  /** The protocol's own cut of a liquidation, on top of the liquidator's bonus. */
  protocolLiquidationFeeBps: bigint;
  /** Whole US dollars. */
  depositLimitUsd: bigint;
  /** Whole US dollars. */
  borrowLimitUsd: bigint;
  /** Utilization breakpoints in percent, first 0, last 100. */
  interestRateUtils: number[];
  /** Borrow APR at each breakpoint, in basis points. */
  interestRateAprs: bigint[];
  borrowFeeBps: bigint;
  spreadFeeBps: bigint;
  isolated: boolean;
}

export interface SuilendRewardManagerRaw {
  /**
   * Positions earning rewards. Deposit side: raw receipt-token units.
   * Borrow side: raw debt units divided by the cumulative borrow rate.
   */
  totalShares: bigint;
  /** Every program ever created that still has a slot, including finished ones. */
  poolRewards: SuilendPoolRewardRaw[];
}

export interface SuilendPoolRewardRaw extends LinearProgram {
  coinType: string;
}

/** A lending market: its object id and the short name taken from its type. */
export interface SuilendMarketRef {
  id: string;
  label: string;
}

/** What a reserve needs to know about the rest of its market. */
export interface SuilendMarketContext {
  /** Wall-clock time used to decide which reward programs are running. */
  nowMs: number;
  /** Coins whose price can be trusted for valuing rewards, by canonical coin type. */
  rewardCoins: ReadonlyMap<string, RewardCoin>;
}

export interface SuilendMarketRaw {
  market: SuilendMarketRef;
  reserves: SuilendReserveRaw[];
  info?: SuilendMarketInfoRaw;
}

/** Market-wide state. */
export interface SuilendMarketInfoRaw {
  /** Positions ever opened in the market. */
  obligationCount: number;
  /** USD, Decimal. */
  badDebtUsd: bigint;
  rateLimiter: SuilendRateLimiterRaw;
}

/**
 * Limits the value leaving a market. Outflow is counted in two adjacent windows; the previous
 * one fades out linearly as the current one fills.
 */
export interface SuilendRateLimiterRaw {
  /** Whole US dollars per window. */
  maxOutflowUsd: bigint;
  windowDurationS: number;
  /** USD, Decimal. */
  prevQty: bigint;
  curQty: bigint;
  windowStartS: number;
}

/** Market-wide facts of every market that was read with them. */
export function suilendMarketSnapshots(markets: SuilendMarketRaw[], nowMs: number): MarketSnapshot[] {
  return markets.flatMap(({ market, info }) =>
    info === undefined
      ? []
      : [
          {
            protocol: 'suilend' as const,
            marketId: market.id,
            marketLabel: market.label,
            accountCount: info.obligationCount,
            ...outflowOf(info.rateLimiter, nowMs),
            badDebtUsd: decimalToNumber(info.badDebtUsd),
          },
        ],
  );
}

/** A limit set to the largest possible number means the market has no outflow limit. */
const NO_LIMIT = 2n ** 63n;

function outflowOf(
  limiter: SuilendRateLimiterRaw,
  nowMs: number,
): Pick<MarketSnapshot, 'outflowLimitUsd' | 'outflowUsedUsd' | 'outflowWindowSeconds'> {
  if (limiter.maxOutflowUsd >= NO_LIMIT) {
    return { outflowLimitUsd: null, outflowUsedUsd: null, outflowWindowSeconds: null };
  }
  return {
    outflowLimitUsd: Number(limiter.maxOutflowUsd),
    outflowUsedUsd: suilendOutflowUsedUsd(limiter, Math.floor(nowMs / 1000)),
    outflowWindowSeconds: limiter.windowDurationS,
  };
}

/** Outflow the limiter counts at `nowS`, the way the protocol would after rolling its windows. */
export function suilendOutflowUsedUsd(limiter: SuilendRateLimiterRaw, nowS: number): number {
  const window = limiter.windowDurationS;
  if (window <= 0) return 0;
  let previous = decimalToNumber(limiter.prevQty);
  let current = decimalToNumber(limiter.curQty);
  let start = limiter.windowStartS;
  if (nowS >= start + 2 * window) return 0;
  if (nowS >= start + window) {
    previous = current;
    current = 0;
    start += window;
  }
  const elapsed = Math.max(0, nowS - start);
  return previous * (1 - elapsed / window) + current;
}

/** The reserves mapped, and those that could not be, in plain words. */
export interface SuilendSnapshots {
  reserves: ReserveSnapshot[];
  problems: string[];
}

/**
 * Snapshots for every reserve of every market. Markets are processed together because a
 * market often pays rewards in a coin that only another market lists (sSUI rewards in the
 * Ember market are priced by the sSUI reserve of the main market).
 */
export function suilendSnapshots(markets: SuilendMarketRaw[], nowMs: number): SuilendSnapshots {
  const protocolCoins = rewardCoinsOf(markets.flatMap((entry) => entry.reserves), nowMs);
  const read = markets.map((entry) => suilendMarketToSnapshots(entry.market, entry.reserves, nowMs, protocolCoins));
  return { reserves: read.flatMap((market) => market.reserves), problems: read.flatMap((market) => market.problems) };
}

/**
 * Snapshots for every reserve of one market. A reward coin is priced by its reserve in this
 * market when there is one, otherwise by `fallbackCoins`. A reserve that cannot be mapped (a
 * malformed rate curve) is reported and left out.
 */
export function suilendMarketToSnapshots(
  market: SuilendMarketRef,
  reserves: SuilendReserveRaw[],
  nowMs: number,
  fallbackCoins: ReadonlyMap<string, RewardCoin> = new Map(),
): SuilendSnapshots {
  const rewardCoins = new Map([...fallbackCoins, ...rewardCoinsOf(reserves, nowMs)]);
  const context: SuilendMarketContext = { nowMs, rewardCoins };
  const snapshots: ReserveSnapshot[] = [];
  const problems: string[] = [];
  for (const raw of reserves) {
    try {
      snapshots.push(suilendReserveToSnapshot(market, raw, context));
    } catch (error) {
      problems.push(`suilend ${market.label} ${raw.coinType}: ${describeError(error)}`);
    }
  }
  return { reserves: snapshots, problems };
}

/**
 * Reward coins are priced by their own reserve in the same market, but only while that reserve
 * accepts deposits and its price is fresh. Wound-down reserves keep a placeholder price feed (a
 * meme coin showing $1), so their prices must not be used. When several reserves list the same
 * coin, the largest wins.
 */
export function rewardCoinsOf(reserves: SuilendReserveRaw[], nowMs: number): Map<string, RewardCoin> {
  const best = new Map<string, { coin: RewardCoin; poolUsd: number }>();
  for (const raw of reserves) {
    if (!priceTrusted(raw, nowMs)) continue;
    const priceUsd = decimalToNumber(raw.price);
    const poolTokens =
      (Number(raw.availableAmount) + decimalToNumber(raw.borrowedAmount)) / 10 ** raw.mintDecimals;
    const poolUsd = poolTokens * priceUsd;
    const coinType = canonicalCoinType(raw.coinType);
    const current = best.get(coinType);
    if (current === undefined || poolUsd > current.poolUsd) {
      best.set(coinType, { coin: { decimals: raw.mintDecimals, priceUsd }, poolUsd });
    }
  }
  return new Map([...best].map(([coinType, entry]) => [coinType, entry.coin]));
}

function depositsClosed(config: SuilendReserveConfigRaw): boolean {
  return config.depositLimit === 0n || config.depositLimitUsd === 0n;
}

/**
 * A reserve wound down by a zero deposit cap keeps a placeholder price feed. A price moves only when
 * someone refreshes the reserve, so an old one may be far off.
 */
function priceTrusted(raw: SuilendReserveRaw, nowMs: number): boolean {
  const fresh = nowMs - raw.priceLastUpdateTimestampS * 1000 <= MAX_PRICE_AGE_MS;
  return !depositsClosed(raw.config) && fresh && decimalToNumber(raw.price) > 0;
}

export function suilendRateModel(config: SuilendReserveConfigRaw): RateModel {
  const { interestRateUtils: utils, interestRateAprs: aprs } = config;
  if (utils.length === 0 || utils.length !== aprs.length) {
    throw new Error(`suilend rate curve is malformed: ${utils.length} utils, ${aprs.length} aprs`);
  }
  return {
    points: utils.map((util, i) => ({ utilization: util / 100, borrowApr: bpsToFraction(aprs[i]!) })),
    reserveFactor: bpsToFraction(config.spreadFeeBps),
  };
}

export function suilendReserveToSnapshot(
  market: SuilendMarketRef,
  raw: SuilendReserveRaw,
  context: SuilendMarketContext,
): ReserveSnapshot {
  const { config } = raw;
  const scale = 10 ** raw.mintDecimals;

  const available = Number(raw.availableAmount) / scale;
  const borrowed = decimalToNumber(raw.borrowedAmount) / scale;
  const fees = decimalToNumber(raw.unclaimedSpreadFees) / scale;
  const supplied = Math.max(0, available + borrowed - fees);

  const priceUsd = decimalToNumber(raw.price);
  const trusted = priceTrusted(raw, context.nowMs);
  // Limits are checked on-chain against the higher of the spot and smoothed price.
  const priceUpperUsd = Math.max(priceUsd, decimalToNumber(raw.smoothedPrice));

  const rateModel = suilendRateModel(config);
  const rates = ratesFor(rateModel, { borrowed, available });

  const depositCapacity = headroom(
    supplied,
    Number(config.depositLimit) / scale,
    Number(config.depositLimitUsd),
    priceUpperUsd,
  );
  const borrowCapHeadroom = headroom(
    borrowed,
    Number(config.borrowLimit) / scale,
    Number(config.borrowLimitUsd),
    priceUpperUsd,
  );

  // Value of the positions that share each side's rewards. An untrusted own price values
  // nothing, so the reward APR is unknown rather than computed from a placeholder or old price.
  const receiptTokens = Number(raw.ctokenSupply) / scale;
  const tokensPerReceipt = receiptTokens > 0 ? supplied / receiptTokens : 1;
  const stakePriceUsd = trusted ? priceUsd : 0;
  const depositStakedUsd = (Number(raw.depositRewards.totalShares) / scale) * tokensPerReceipt * stakePriceUsd;
  const borrowStakedUsd =
    (Number(raw.borrowRewards.totalShares) / scale) * decimalToNumber(raw.cumulativeBorrowRate) * stakePriceUsd;
  const supplyRewards = rewardStreams(raw.depositRewards, depositStakedUsd, context, suilendRewardLine(market.id, raw, 'supply'));
  const borrowRewards = rewardStreams(raw.borrowRewards, borrowStakedUsd, context, suilendRewardLine(market.id, raw, 'borrow'));

  return {
    protocol: 'suilend',
    marketId: market.id,
    marketLabel: market.label,
    coinType: canonicalCoinType(raw.coinType),
    priceUsd,
    priceTrusted: trusted,
    priceUpdatedAtMs: raw.priceLastUpdateTimestampS * 1000,
    priceSmoothedUsd: decimalToNumber(raw.smoothedPrice),
    borrowed,
    available,
    supplied,
    utilization: rates.utilization,
    borrowApr: rates.borrowApr,
    supplyApr: rates.supplyApr,
    borrowApy: aprToApyPerSecond(rates.borrowApr),
    supplyApy: aprToApyPerSecond(rates.supplyApr),
    rateModel,
    borrowIndex: decimalToNumber(raw.cumulativeBorrowRate),
    // What one receipt token redeems for; it only grows.
    supplyIndex: tokensPerReceipt,
    supplyRewards,
    borrowRewards,
    supplyRewardApr: sumAprs(supplyRewards),
    borrowRewardApr: sumAprs(borrowRewards),
    depositCapacity,
    borrowCapacity: Math.min(borrowCapHeadroom, available),
    supplyCap: Number(config.depositLimit) / scale,
    borrowCap: Number(config.borrowLimit) / scale,
    supplyCapUsd: Number(config.depositLimitUsd),
    borrowCapUsd: Number(config.borrowLimitUsd),
    // Suilend limits outflow per market, not per reserve.
    outflowLimit: null,
    outflowUsed: null,
    outflowWindowSeconds: null,
    openLtv: config.openLtvPct / 100,
    liquidationThreshold: config.closeLtvPct / 100,
    liquidationBonus: bpsToFraction(config.liquidationBonusBps),
    liquidationPenalty: bpsToFraction(config.liquidationBonusBps + config.protocolLiquidationFeeBps),
    liquidationTakes: { share: SUILEND_CLOSE_FACTOR, of: 'debt' },
    // Only for a reserve in use: a closed one may sit on a stand-in feed (FUD and SEND on USDC/USD),
    // and a coin that is neither collateral nor debt moves no position.
    ...(config.depositLimit > 0n && (config.closeLtvPct > 0 || config.borrowLimit > 0n) ? { priceSource: `pyth:${raw.priceIdentifier}` } : {}),
    collateralDeposited: null,
    collateralCap: null,
    collateralEarnsInterest: true,
    borrowWeight: bpsToFraction(config.borrowWeightBps),
    borrowFee: bpsToFraction(config.borrowFeeBps),
    flashLoanFee: null,
    protocolFees: fees,
    supplierCount: null,
    borrowerCount: null,
    isolated: config.isolated,
    stateUpdatedAtMs: raw.interestLastUpdateTimestampS * 1000,
  };
}

/** Programs paying right now, each valued against the positions that share it. */
function rewardStreams(
  manager: SuilendRewardManagerRaw,
  stakedUsd: number,
  context: SuilendMarketContext,
  lineOf: (rewardCoinType: string) => string,
): RewardStream[] {
  const streams: RewardStream[] = [];
  for (const reward of manager.poolRewards) {
    const durationMs = reward.endTimeMs - reward.startTimeMs;
    if (linearRewardEmission(reward, context.nowMs) === 0) continue;

    const coinType = canonicalCoinType(reward.coinType);
    const coin = context.rewardCoins.get(coinType);
    let apr: number | null = null;
    if (coin !== undefined && stakedUsd > 0) {
      const tokensPerYear = (Number(reward.totalRewards) / 10 ** coin.decimals / durationMs) * MS_PER_YEAR;
      apr = (tokensPerYear * coin.priceUsd) / stakedUsd;
    }
    streams.push({
      coinType,
      apr,
      endsAtMs: reward.endTimeMs,
      startsAtMs: reward.startTimeMs,
      emissionRawPerYear: linearRewardEmission(reward, context.nowMs),
      budgetRaw: Number(reward.totalRewards),
      line: lineOf(coinType),
    });
  }
  return streams;
}

/** Lines of one side of a reserve, by reward coin. */
function suilendRewardLine(
  marketId: string,
  raw: Pick<SuilendReserveRaw, 'coinType'>,
  side: 'supply' | 'borrow',
): (rewardCoinType: string) => string {
  const coin = canonicalCoinType(raw.coinType);
  return (rewardCoinType) => rewardLine('suilend', marketId, coin, side, canonicalCoinType(rewardCoinType));
}

/** Every line's emission at `atMs` across the given markets' reserves. */
export function suilendEmissionsAt(
  markets: ReadonlyArray<{ marketId: string; reserves: SuilendReserveRaw[] }>,
  atMs: number,
): Map<string, number> {
  const lines = new Map<string, number>();
  for (const { marketId, reserves } of markets) {
    for (const raw of reserves) {
      for (const [side, manager] of [['supply', raw.depositRewards], ['borrow', raw.borrowRewards]] as const) {
        const lineOf = suilendRewardLine(marketId, raw, side);
        for (const reward of manager.poolRewards) {
          const emission = linearRewardEmission(reward, atMs);
          if (emission === 0) continue;
          const line = lineOf(reward.coinType);
          lines.set(line, (lines.get(line) ?? 0) + emission);
        }
      }
    }
  }
  return lines;
}

/** Tokens left before either the token cap or the USD cap is reached. */
function headroom(current: number, limitTokens: number, limitUsd: number, priceUsd: number): number {
  const byTokens = limitTokens - current;
  const byUsd = priceUsd > 0 ? limitUsd / priceUsd - current : Infinity;
  return Math.max(0, Math.min(byTokens, byUsd));
}

function bpsToFraction(bps: bigint): number {
  return Number(bps) / 10_000;
}
