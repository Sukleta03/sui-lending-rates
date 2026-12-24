import { coinTypeTail } from '../chain/coin-type.ts';
import { MAX_SLOW_PRICE_AGE_MS } from '../math/time.ts';
import type { ReserveSnapshot, RewardStream, Snapshot } from '../model.ts';
import { countedAprOf } from '../rewards/counted.ts';
import { coinKinds, tokenAprOf } from './coin-kind.ts';
import { dataLicense } from './license.ts';
import { managedMarkets } from './managed.ts';
import { sideMarkets, siteProtocolOf } from './markets.ts';
import { fairPrices } from './prices.ts';
import { MIN_ROOM_USD, MIN_SUPPLIED_USD, SMALLEST_SHOWN_APR } from './thresholds.ts';
import { toSiteVaults } from './vaults.ts';
import { uncountedApr } from './today.ts';
import type { SiteCoin, SiteCoinKind, SiteLeg, SiteOffer, SitePair, SiteProtocol, SiteRates, SiteReward } from './types.ts';

/**
 * What the site shows: every market (side markets as apps of their own), pools with a trusted
 * price and a meaningful size. When two coins share a symbol (native and bridged USDC), the larger
 * one is kept: a visitor cannot tell them apart by name.
 */
export function toSiteRates(snapshot: Snapshot): SiteRates {
  const symbolOf = (coinType: string) => snapshot.coins[coinType]?.symbol ?? coinTypeTail(coinType);
  const { kindOf: kindOfCoin, shares } = coinKinds(snapshot, symbolOf);
  const operatorPriced = new Set((snapshot.vaults ?? []).filter((vault) => vault.provider === 'ember').map((vault) => vault.shareCoinType));
  const managed = managedMarkets(snapshot.reserves);
  const growing = new Map(snapshot.tokenRates.filter((token) => kindOfCoin(token.coinType) === 'yield-dollar').map((token) => [token.coinType, token.rate]));
  const trusted = (reserve: ReserveSnapshot) => reserve.priceTrusted || isSlowPrice(reserve, growing.get(reserve.coinType), snapshot.takenAtMs);
  const listed = snapshot.reserves.filter(
    (reserve) =>
      siteProtocolOf(reserve) !== null &&
      // A managed vault built as a market is shown with the vaults (`toSiteVaults`).
      !managed.has(reserve.marketId) &&
      trusted(reserve) &&
      reserve.priceUsd > 0 &&
      reserve.supplied * reserve.priceUsd >= MIN_SUPPLIED_USD &&
      Number.isFinite(reserve.supplyApr + reserve.supplyRewardApr + reserve.borrowApr + reserve.borrowRewardApr),
  );

  // The coin type that stands for each symbol: the one with the most supplied across apps.
  const suppliedByCoinType = new Map<string, number>();
  for (const reserve of listed) {
    const supplied = reserve.supplied * reserve.priceUsd;
    suppliedByCoinType.set(reserve.coinType, (suppliedByCoinType.get(reserve.coinType) ?? 0) + supplied);
  }
  const coinTypeBySymbol = new Map<string, string>();
  for (const [coinType, supplied] of suppliedByCoinType) {
    const current = coinTypeBySymbol.get(symbolOf(coinType));
    if (current === undefined || supplied > suppliedByCoinType.get(current)!) coinTypeBySymbol.set(symbolOf(coinType), coinType);
  }
  const kept = new Set(coinTypeBySymbol.values());

  const legs: SiteLeg[] = [];
  const offersByCoinType = new Map<string, { offers: SiteOffer[]; priceUsd: number; largestUsd: number; largestProtocol: string }>();
  const seen = new Set<string>();
  const siteProtocolOfMarket = new Map<string, SiteProtocol>();
  const marketOfSiteProtocol = new Map<SiteProtocol, string>();
  for (const reserve of listed) {
    if (!kept.has(reserve.coinType)) continue;
    const protocol = siteProtocolOf(reserve)!;
    // Two markets whose names read the same would mix in one app: the first one read is shown.
    if ((marketOfSiteProtocol.get(protocol) ?? reserve.marketId) !== reserve.marketId) continue;
    marketOfSiteProtocol.set(protocol, reserve.marketId);
    // One reserve per coin and market: a market lists a coin once.
    const key = `${protocol}|${reserve.coinType}`;
    if (seen.has(key)) continue;
    seen.add(key);
    siteProtocolOfMarket.set(reserve.marketId, protocol);

    const symbol = symbolOf(reserve.coinType);
    const kind = kindOfCoin(reserve.coinType);
    const tokenApr = tokenAprOf(snapshot, reserve.coinType, kind, shares);
    const leg = toLeg(reserve, protocol, symbol, kind, tokenApr, symbolOf);
    legs.push({ ...leg, ...(operatorPriced.has(reserve.coinType) ? { priceByOperator: true } : {}) });

    const suppliedUsd = reserve.supplied * reserve.priceUsd;
    const roomUsd = reserve.depositCapacity === null ? null : reserve.depositCapacity * reserve.priceUsd;
    if (roomUsd !== null && !(roomUsd >= MIN_ROOM_USD)) continue;
    // Where the app itself pays nothing (collateral only, like hBTC on Fluid) a deposit earns
    // nothing more than holding the coin: no offer, only a loop leg. Less than the site can print
    // reads as 0.00% a year and is nothing to offer either.
    const paid = reserve.supplyApr + countedAprOf(reserve.supplyRewards);
    if (!(paid >= SMALLEST_SHOWN_APR)) continue;
    // A staking token, or a dollar token that earns by a rising price, earns it in the app too: shown as its own part.
    const growth = (kind === 'yield-dollar' || kind === 'staked-sui') && tokenApr !== undefined ? tokenApr : 0;
    const uncounted = uncountedApr(leg.rewards, 'supply');
    const entry = offersByCoinType.get(reserve.coinType) ?? { offers: [], priceUsd: reserve.priceUsd, largestUsd: 0, largestProtocol: protocol };
    entry.offers.push({
      protocol,
      interestApr: reserve.supplyApr,
      rewardApr: countedAprOf(reserve.supplyRewards),
      ...(growth === 0 ? {} : { tokenApr: growth }),
      totalApr: paid + growth,
      ...(uncounted === 0 ? {} : { todayApr: paid + growth + uncounted }),
      roomUsd,
      suppliedUsd,
    });
    if (suppliedUsd > entry.largestUsd) {
      entry.largestUsd = suppliedUsd;
      entry.priceUsd = reserve.priceUsd;
      entry.largestProtocol = protocol;
    }
    offersByCoinType.set(reserve.coinType, entry);
  }

  const priceOf = (marketId: string, coinType: string) => snapshot.reserves.find((reserve) => reserve.marketId === marketId && reserve.coinType === coinType)?.priceUsd ?? 0;
  const pairs: SitePair[] = snapshot.pairModes
    .map((mode) => ({ mode, protocol: siteProtocolOfMarket.get(mode.marketId) }))
    .filter(
      ({ mode, protocol }) =>
        mode.active &&
        protocol !== undefined &&
        seen.has(`${protocol}|${mode.collateralCoinType}`) &&
        seen.has(`${protocol}|${mode.debtCoinType}`),
    )
    .map(({ mode, protocol }) => ({
      protocol: protocol!,
      collateralCoinType: mode.collateralCoinType,
      debtCoinType: mode.debtCoinType,
      openLtv: mode.openLtv,
      liquidationThreshold: mode.liquidationThreshold,
      liquidationPenalty: round(mode.liquidationPenalty),
      ...(mode.loopOnly ? { loopOnly: true as const } : {}),
      ...(mode.borrowCapacity === undefined ? {} : { borrowRoomUsd: mode.borrowCapacity * priceOf(mode.marketId, mode.debtCoinType) }),
    }));

  // Staking tokens priced by the app at about SUI: what they are really worth per app dollar.
  const fair = fairPrices(legs, snapshot.tokenRates);
  for (const token of snapshot.tokenRates) {
    for (const leg of legs) {
      if (leg.coinType !== token.coinType || !(leg.priceUsd > 0)) continue;
      const ratio = (fair.get(leg.coinType) ?? leg.priceUsd) / leg.priceUsd;
      if (Math.abs(ratio - 1) > 0.001) leg.valueRatio = ratio;
    }
  }

  // Deposit offers in market dollars: a staking token's pool held at the app's SUI price would
  // look smaller than it is (or larger, for one worth less than SUI).
  const ratioOf = (protocol: string, coinType: string) =>
    legs.find((leg) => leg.protocol === protocol && leg.coinType === coinType)?.valueRatio ?? 1;
  const coins: SiteCoin[] = [...offersByCoinType].map(([coinType, entry]) => {
    const offers = entry.offers.map((offer) => {
      const ratio = ratioOf(offer.protocol, coinType);
      return { ...offer, suppliedUsd: offer.suppliedUsd * ratio, roomUsd: offer.roomUsd === null ? null : offer.roomUsd * ratio };
    });
    return {
      coinType,
      symbol: symbolOf(coinType),
      kind: kindOfCoin(coinType),
      priceUsd: entry.priceUsd * ratioOf(entry.largestProtocol, coinType),
      suppliedUsd: offers.reduce((sum, offer) => sum + offer.suppliedUsd, 0),
      offers: offers.sort((a, b) => b.totalApr - a.totalApr),
      ...(operatorPriced.has(coinType) ? { priceByOperator: true } : {}),
    };
  });

  return {
    license: dataLicense(),
    updatedAtMs: snapshot.takenAtMs,
    coins: coins.sort((a, b) => b.suppliedUsd - a.suppliedUsd),
    legs,
    pairs,
    vaults: toSiteVaults(snapshot),
    markets: sideMarkets(snapshot, siteProtocolOfMarket, symbolOf),
  };
}

/** How far a slow dollar token's stored price may sit from what its own rate says it is worth, a fraction. */
const MAX_SLOW_PRICE_GAP = 0.02;

/**
 * Whether an app's price too old to be trusted by itself still tells what the coin is worth: the coin
 * is a dollar token whose rate is read (eEARN, sUSN), and the price agrees with that rate, `rate`
 * dollars (for sUSN the rate is this very price: only its age is limited). Current keeps the price of its last user, so a market few people touch shows one
 * a day or two old; such a token moves by about 0.2% in a week, and the app sets the price anew in
 * every transaction that needs it. The other apps' keepers write their prices around the clock, and
 * Suilend's closed reserves are untrusted for another reason than age: none of them is let in here.
 */
function isSlowPrice(reserve: ReserveSnapshot, rate: number | undefined, nowMs: number): boolean {
  if (reserve.protocol !== 'current' || rate === undefined || !(nowMs - reserve.priceUpdatedAtMs <= MAX_SLOW_PRICE_AGE_MS)) return false;
  return Math.abs(reserve.priceUsd / rate - 1) <= MAX_SLOW_PRICE_GAP;
}

/**
 * Reward APRs on the site are the counted ones (`src/rewards/counted.ts`): a short promotion
 * counts for the part of a month it is backed by, not as a yearly return.
 */
function toLeg(
  reserve: ReserveSnapshot,
  protocol: SiteProtocol,
  symbol: string,
  kind: SiteCoinKind,
  tokenApr: number | undefined,
  symbolOf: (coinType: string) => string,
): SiteLeg {
  const rewards = [
    ...reserve.supplyRewards.map((stream) => siteReward('supply', stream, symbolOf)),
    ...reserve.borrowRewards.map((stream) => siteReward('borrow', stream, symbolOf)),
  ];
  return {
    protocol,
    coinType: reserve.coinType,
    symbol,
    kind,
    priceUsd: reserve.priceUsd,
    supplyApr: reserve.supplyApr,
    supplyRewardApr: countedAprOf(reserve.supplyRewards),
    collateralEarns: reserve.collateralEarnsInterest,
    borrowApr: reserve.borrowApr,
    borrowRewardApr: countedAprOf(reserve.borrowRewards),
    // An isolated coin cannot back the mixed positions a loop needs.
    openLtv: reserve.isolated ? 0 : round(reserve.openLtv),
    liquidationThreshold: round(reserve.liquidationThreshold),
    // A coin that backs no debt is never taken in a liquidation.
    ...(reserve.liquidationThreshold > 0 ? { liquidationPenalty: round(reserve.liquidationPenalty) } : {}),
    ...(reserve.liquidationThreshold > 0 && reserve.liquidationTakes !== undefined
      ? { liquidationTakes: { share: round(reserve.liquidationTakes.share), of: reserve.liquidationTakes.of } }
      : {}),
    ...(reserve.priceSource === undefined ? {} : { priceSource: reserve.priceSource }),
    borrowFee: round(reserve.borrowFee),
    depositRoomUsd: reserve.depositCapacity === null ? null : reserve.depositCapacity * reserve.priceUsd,
    borrowRoomUsd: reserve.borrowCapacity * reserve.priceUsd,
    ...(reserve.collateralEarnsInterest || reserve.collateralCap === null
      ? {}
      : { collateralRoomUsd: Math.max(0, reserve.collateralCap - (reserve.collateralDeposited ?? 0)) * reserve.priceUsd }),
    borrowWeight: round(reserve.borrowWeight > 0 ? reserve.borrowWeight : 1),
    ...(tokenApr === undefined ? {} : { tokenApr }),
    pool: {
      suppliedUsd: reserve.supplied * reserve.priceUsd,
      borrowedUsd: reserve.borrowed * reserve.priceUsd,
      curve: reserve.rateModel.points.map((point) => [round(point.utilization), round(point.borrowApr)]),
      reserveFactor: round(reserve.rateModel.reserveFactor),
    },
    ...(rewards.length === 0 ? {} : { rewards }),
  };
}

function siteReward(side: SiteReward['side'], stream: RewardStream, symbolOf: (coinType: string) => string): SiteReward {
  return {
    side,
    symbol: symbolOf(stream.coinType),
    todayApr: stream.apr,
    countedApr: (stream.countedApr === undefined ? stream.apr : stream.countedApr) ?? null,
    endsAtMs: stream.endsAtMs,
    ...(stream.sharedByUsd === undefined ? {} : { sharedByUsd: Math.round(stream.sharedByUsd) }),
  };
}

/** Risk parameters are short decimals on chain; drop the noise of their fixed-point encoding. */
function round(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
