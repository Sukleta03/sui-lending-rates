import { describe, expect, it } from 'vitest';
import { positionFor, strategiesFor, strategyAt, type Strategy } from '../src/site/loops.ts';
import { legRatesAtSize } from '../src/site/pool-rates.ts';
import { UNQUOTED_SWAP_COST } from '../src/site/thresholds.ts';
import type { SiteLeg, SitePair, SitePool, SiteRates } from '../src/site/types.ts';

const USDC = '0xa::usdc::USDC';
const USDT = '0xb::usdt::USDT';
const SUI = '0x2::sui::SUI';

/** A stablecoin on NAVI: lends at 10% + 2% rewards, borrows at 15%, 80% / 85% terms. */
function leg(overrides: Partial<SiteLeg>): SiteLeg {
  return {
    protocol: 'navi',
    coinType: USDC,
    symbol: 'USDC',
    kind: 'stablecoin',
    priceUsd: 1,
    supplyApr: 0.1,
    supplyRewardApr: 0.02,
    collateralEarns: true,
    borrowApr: 0.15,
    borrowRewardApr: 0,
    openLtv: 0.8,
    liquidationThreshold: 0.85,
    borrowFee: 0.003,
    depositRoomUsd: 1_000_000,
    borrowRoomUsd: 500_000,
    ...overrides,
  };
}

const usdt = (overrides: Partial<SiteLeg> = {}) =>
  leg({ coinType: USDT, symbol: 'USDT', supplyApr: 0.02, supplyRewardApr: 0, borrowApr: 0.06, ...overrides });

function rates(legs: SiteLeg[], pairs: SitePair[] = []): Pick<SiteRates, 'legs' | 'pairs'> {
  return { legs, pairs };
}

function only(list: Strategy[], kind: Strategy['kind']): Strategy {
  const found = list.filter((strategy) => strategy.kind === kind);
  expect(found).toHaveLength(1);
  return found[0]!;
}

describe('positionFor', () => {
  it('keeps the chosen buffer below the liquidation threshold', () => {
    const position = positionFor(leg({}), usdt(), [], 'careful')!;
    expect(position.borrowShare).toBeCloseTo(0.85 * 0.75, 12);
    expect(position.buffer).toBeCloseTo(0.25, 12);
    expect(position.pairMode).toBe(false);
  });

  it('never borrows more than the app lets a position open with', () => {
    const position = positionFor(leg({}), usdt(), [], 'bold')!;
    // 95% of the threshold would be 0.8075; the open limit is 0.8.
    expect(position.borrowShare).toBeCloseTo(0.8 * 0.98, 12);
    expect(position.buffer).toBeCloseTo(1 - 0.784 / 0.85, 12);
  });

  it("takes a pair mode's terms over the collateral's own", () => {
    const pair: SitePair = { protocol: 'navi', collateralCoinType: USDC, debtCoinType: USDT, openLtv: 0.9, liquidationThreshold: 0.92 };
    const position = positionFor(leg({}), usdt(), [pair], 'careful')!;
    expect(position.borrowShare).toBeCloseTo(0.69, 12);
    expect(position.liquidationThreshold).toBe(0.92);
    expect(position.pairMode).toBe(true);
    // The mode is for this direction only.
    expect(positionFor(usdt(), leg({}), [pair], 'careful')!.pairMode).toBe(false);
  });

  it('gives the terms of a mode that only the app\u2019s leverage tool opens to loops, not to loans lent on elsewhere', () => {
    const pair: SitePair = { protocol: 'navi', collateralCoinType: USDC, debtCoinType: USDT, openLtv: 0.9, liquidationThreshold: 0.92, loopOnly: true };
    const lent = rates([leg({}), usdt(), usdt({ protocol: 'suilend' })], [pair]);
    expect(strategyAt('loop:navi.USDC:navi.USDT', lent, 1)!.risks[0]).toMatchObject({ liquidationThreshold: 0.92, pairMode: true, loopOnly: true });
    const relay = strategyAt('relay:navi.USDC:navi.USDT:suilend.USDT', lent, 1)!;
    expect(relay.risks[0]).toMatchObject({ liquidationThreshold: leg({}).liquidationThreshold, pairMode: false });
  });

  it('limits a loop by the room of its mode where the mode has its own', () => {
    const pair = (borrowRoomUsd: number): SitePair => ({ protocol: 'navi', collateralCoinType: USDC, debtCoinType: USDT, openLtv: 0.9, liquidationThreshold: 0.92, loopOnly: true, borrowRoomUsd });
    const sized = strategyAt('loop:navi.USDC:navi.USDT', rates([leg({}), usdt()], [pair(20_000)]), 1)!;
    const debt = sized.holdings.find((held) => held.side === 'debt')!;
    expect(sized.roomLimitUsd).toBeCloseTo(20_000 / debt.multiple, 6);
    expect(strategyAt('loop:navi.USDC:navi.USDT', rates([leg({}), usdt()], [pair(10)]), 1)).toBeNull();
  });

  it('refuses pairs that cannot be opened', () => {
    const sui = leg({ coinType: SUI, symbol: 'SUI', kind: 'sui' });
    expect(positionFor(leg({}), sui, [], 'careful')).toBeNull(); // prices can part
    expect(positionFor(leg({ openLtv: 0 }), usdt(), [], 'careful')).toBeNull(); // not collateral
    expect(positionFor(leg({}), usdt({ borrowRoomUsd: 0 }), [], 'careful')).toBeNull(); // nothing to borrow
    expect(positionFor(leg({ depositRoomUsd: 0 }), usdt(), [], 'careful')).toBeNull(); // pool full
    expect(positionFor(leg({}), usdt({ protocol: 'suilend' }), [], 'careful')).toBeNull(); // two apps
  });

  it('refuses one coin on both sides: NAVI pays bonuses on the deposit less the loan only, the others do not take it', () => {
    for (const protocol of ['navi', 'suilend', 'scallop', 'current'] as const) expect(positionFor(leg({ protocol }), leg({ protocol }), [], 1)).toBeNull();
    const rewarded = leg({ supplyRewardApr: 0.12, borrowRewardApr: 0.05 });
    expect(strategyAt('loop:navi.USDC:navi.USDC', rates([rewarded]), 1)).toBeNull();
    expect(strategyAt('relay:navi.USDC:navi.USDC:suilend.USDC', rates([rewarded, leg({ protocol: 'suilend' })]), 1)).toBeNull();
  });
});

describe('strategiesFor', () => {
  it('prices a loop as leveraged deposits minus the debt', () => {
    const pair: SitePair = { protocol: 'navi', collateralCoinType: USDC, debtCoinType: USDT, openLtv: 0.9, liquidationThreshold: 0.92 };
    const loop = only(strategiesFor(USDC, rates([leg({}), usdt()], [pair]), 'careful'), 'loop');
    const deposits = 1 / (1 - 0.69);
    const debt = deposits - 1;
    expect(loop.id).toBe('loop:navi.USDC:navi.USDT');
    expect(loop.holdings.map((held) => [held.side, held.symbol])).toEqual([
      ['deposit', 'USDC'],
      ['debt', 'USDT'],
    ]);
    expect(loop.holdings[0]!.multiple).toBeCloseTo(deposits, 10);
    expect(loop.holdings[1]!.multiple).toBeCloseTo(debt, 10);
    expect(loop.leverage).toBeCloseTo(deposits, 10);
    expect(loop.interestEarned).toBeCloseTo(deposits * 0.1, 10);
    expect(loop.rewards).toBeCloseTo(deposits * 0.02, 10);
    expect(loop.interestPaid).toBeCloseTo(debt * 0.06, 10);
    // No coin here grows by itself.
    expect(loop.growthEarned).toBe(0);
    expect(loop.growthPaid).toBe(0);
    expect(loop.netApr).toBeCloseTo(deposits * 0.12 - debt * 0.06, 10);
    expect(loop.openCost).toBeCloseTo(debt * 0.003, 10);
    // The USDT left to borrow runs out first: 500,000 / 2.2258.
    expect(loop.maxSizeUsd).toBeCloseTo(500_000 / debt, 4);
    expect(loop.swaps).toHaveLength(1);
    expect(loop.swaps[0]).toMatchObject({ fromSymbol: 'USDT', toSymbol: 'USDC', cost: null, limitUsd: null });
    expect(loop.swapCost).toBe(0);
    expect(loop.protocols).toEqual(['navi']);
  });

  it('counts rewards paid to borrowers', () => {
    const usdc = leg({ supplyApr: 0.016, supplyRewardApr: 0.003, openLtv: 0.8, liquidationThreshold: 0.85 });
    const debt = usdt({ borrowApr: 0.025, borrowRewardApr: 0.015 });
    const loop = strategyAt('loop:navi.USDC:navi.USDT', rates([usdc, debt]), 'careful')!;
    const deposits = 1 / (1 - 0.85 * 0.75);
    expect(loop.rewards).toBeCloseTo(deposits * 0.003 + (deposits - 1) * 0.015, 10);
    expect(loop.netApr).toBeCloseTo(deposits * 0.019 - (deposits - 1) * 0.01, 10);
  });

  it('prices lending a loan in a second app', () => {
    const list = strategiesFor(
      USDC,
      rates([
        leg({ protocol: 'suilend', supplyApr: 0.04, supplyRewardApr: 0, borrowApr: 0.2 }),
        usdt({ protocol: 'suilend', borrowApr: 0.05 }),
        usdt({ protocol: 'navi', supplyApr: 0.09, openLtv: 0 }),
      ]),
      'careful',
    );
    const relay = only(list, 'relay');
    const share = 0.85 * 0.75;
    expect(relay.id).toBe('relay:suilend.USDC:suilend.USDT:navi.USDT');
    expect(relay.holdings.map((held) => held.multiple)).toEqual([1, share, share]);
    expect(relay.netApr).toBeCloseTo(0.04 + share * (0.09 - 0.05), 10);
    expect(relay.leverage).toBeCloseTo(1 + share, 10);
    expect(relay.swaps).toHaveLength(0);
    expect(relay.protocols).toEqual(['suilend', 'navi']);
    // Best first; the plain deposit is still listed. Looping in Suilend alone would lose to it.
    expect(list.map((strategy) => strategy.kind)).toEqual(['relay', 'deposit']);
  });

  it('prices a loop through two apps as a geometric series', () => {
    const list = strategiesFor(
      USDC,
      rates([
        leg({ protocol: 'suilend', supplyApr: 0.04, supplyRewardApr: 0, borrowApr: 0.05 }),
        usdt({ protocol: 'suilend', supplyApr: 0.01, borrowApr: 0.03 }),
        usdt({ protocol: 'scallop', supplyApr: 0.09, openLtv: 0.85, liquidationThreshold: 0.9 }),
        leg({ protocol: 'scallop', supplyApr: 0.01, supplyRewardApr: 0, borrowApr: 0.02 }),
      ]),
      'careful',
    );
    const cross = only(
      list.filter((strategy) => strategy.id.startsWith('cross-loop:suilend')),
      'cross-loop',
    );
    const first = 0.85 * 0.75;
    const second = 0.9 * 0.75;
    const base = 1 / (1 - first * second);
    expect(cross.id).toBe('cross-loop:suilend.USDC:suilend.USDT:scallop.USDT:scallop.USDC');
    expect(cross.holdings.map((held) => held.multiple)).toEqual([base, base * first, base * first, base * first * second]);
    expect(cross.interestEarned).toBeCloseTo(base * 0.04 + base * first * 0.09, 10);
    expect(cross.interestPaid).toBeCloseTo(base * first * 0.03 + base * first * second * 0.02, 10);
    expect(cross.netApr).toBeCloseTo(base * (0.04 + first * (0.09 - 0.03) - first * second * 0.02), 10);
    expect(cross.risks.map((position) => position.protocol)).toEqual(['suilend', 'scallop']);
    expect(cross.swaps).toHaveLength(0);
  });

  it('leaves out borrowing that does not beat the plain deposit it starts from', () => {
    const list = strategiesFor(USDC, rates([leg({ supplyRewardApr: 0 }), usdt({ borrowApr: 0.3 })]), 'careful');
    // USDT at 30% loses outright; USDC against itself nets 1.2%, less than the 10% deposit.
    expect(list.map((strategy) => strategy.id)).toEqual(['deposit:navi.USDC']);
  });

  it('earns nothing on collateral where the app holds it apart from lending', () => {
    const apart = { protocol: 'scallop' as const, collateralEarns: false };
    const list = strategiesFor(
      USDC,
      rates([leg({ ...apart, supplyRewardApr: 0 }), usdt({ ...apart, borrowApr: 0.01 }), usdt({ protocol: 'navi', supplyApr: 0.3, openLtv: 0 })]),
      'careful',
    );
    const relay = only(list, 'relay');
    const share = 0.85 * 0.75;
    // The USDC backing the loan earns nothing; only the USDT lent on NAVI does.
    expect(relay.holdings[0]).toMatchObject({ interestApr: 0, rewardApr: 0 });
    expect(relay.netApr).toBeCloseTo(share * (0.3 - 0.01), 10);
    // A plain deposit there is lent out and earns as usual.
    expect(only(list, 'deposit').netApr).toBeCloseTo(0.1, 10);
  });

  it('holds collateral kept apart to its own cap, not to the lending pool', () => {
    const apart = { protocol: 'scallop' as const, collateralEarns: false };
    const second = usdt({ protocol: 'navi', supplyApr: 0.3, openLtv: 0, borrowRoomUsd: 1e9 });
    const debt = usdt({ ...apart, borrowApr: 0.01, borrowRoomUsd: 1e9 });
    // Lending is closed (no deposit room), collateral still takes 40,000.
    const usdc = leg({ ...apart, supplyRewardApr: 0, depositRoomUsd: 0, collateralRoomUsd: 40_000 });
    const relay = strategyAt('relay:scallop.USDC:scallop.USDT:navi.USDT', rates([usdc, debt, second]), 1)!;
    expect(relay).not.toBeNull();
    expect(relay.roomLimitUsd).toBeCloseTo(40_000, 6);
    expect(strategyAt('relay:scallop.USDC:scallop.USDT:navi.USDT', rates([{ ...usdc, collateralRoomUsd: 500 }, debt, second]), 1)).toBeNull();
  });

  it('offers nothing for a coin the file does not list, or a file without legs', () => {
    expect(strategiesFor(SUI, rates([leg({})]), 'careful')).toEqual([]);
    expect(strategiesFor(USDC, {} as SiteRates, 'careful')).toEqual([]);
  });

  it('opens closer to liquidation as caution drops', () => {
    const file = rates([leg({}), usdt()]);
    const net = (caution: 'careful' | 'balanced' | 'bold') => only(strategiesFor(USDC, file, caution), 'loop').netApr;
    expect(net('balanced')).toBeGreaterThan(net('careful'));
    expect(net('bold')).toBeGreaterThan(net('balanced'));
  });
});

describe('levels and rebuilding', () => {
  const file = rates([leg({}), usdt()]);

  it('opens a position at a share of the most the app allows', () => {
    const full = positionFor(leg({}), usdt(), [], 1)!;
    expect(full.borrowShare).toBeCloseTo(0.8 * 0.98, 12);
    expect(full.healthFactor).toBeCloseTo(0.85 / 0.784, 12);
    expect(positionFor(leg({}), usdt(), [], 0.5)!.borrowShare).toBeCloseTo(0.392, 12);
  });

  it('rebuilds a strategy from its id at another level', () => {
    const top = only(strategiesFor(USDC, file, 1), 'loop');
    expect(top.id).toBe('loop:navi.USDC:navi.USDT');
    const same = strategyAt(top.id, file, 1)!;
    expect(same.netApr).toBeCloseTo(top.netApr, 12);
    const half = strategyAt(top.id, file, 0.5)!;
    expect(half.leverage).toBeCloseTo(1 / (1 - 0.392), 12);
    expect(half.netApr).toBeLessThan(top.netApr);
    // No borrowing at all is the plain deposit.
    expect(strategyAt(top.id, file, 0)!.netApr).toBeCloseTo(0.12, 12);
  });

  it('is the plain deposit at level 0 even where collateral is held apart and earns nothing', () => {
    const apart = rates([leg({ collateralEarns: false, collateralRoomUsd: 1e6 }), usdt({ borrowRewardApr: 0.1 })]);
    const none = strategyAt('loop:navi.USDC:navi.USDT', apart, 0)!;
    expect(none).toMatchObject({ kind: 'deposit', leverage: 1, risks: [], swaps: [] });
    expect(none.netApr).toBeCloseTo(strategyAt('deposit:navi.USDC', apart, 1)!.netApr, 12);
    expect(none.netApr).toBeGreaterThan(0.05);
  });

  it('returns null for an id whose coin is gone or whose shape is wrong', () => {
    expect(strategyAt('loop:navi.USDC:navi.DAI', file, 1)).toBeNull();
    expect(strategyAt('relay:navi.USDC:navi.USDT', file, 1)).toBeNull();
    expect(strategyAt('nonsense', file, 1)).toBeNull();
  });

  it('keeps a loop per borrowed coin when asked for every pair', () => {
    const dai = leg({ coinType: '0xc::dai::DAI', symbol: 'DAI', supplyApr: 0.01, supplyRewardApr: 0, borrowApr: 0.08 });
    const three = rates([leg({}), usdt(), dai]);
    expect(strategiesFor(USDC, three, 1).filter((s) => s.kind === 'loop')).toHaveLength(1);
    const every = strategiesFor(USDC, three, 1, { everyPair: true }).filter((s) => s.kind === 'loop');
    expect(every.map((s) => s.id).sort()).toEqual(['loop:navi.USDC:navi.DAI', 'loop:navi.USDC:navi.USDT']);
  });
});

describe('borrow weight and staking tokens', () => {
  const HASUI = '0xd::hasui::HASUI';

  it('counts a weighted debt against the collateral when lending and when liquidating', () => {
    const position = positionFor(leg({}), usdt({ borrowWeight: 2 }), [], 1)!;
    expect(position.borrowShare).toBeCloseTo((0.8 * 0.98) / 2, 12);
    // The weighted debt is what the threshold is held against.
    expect(position.healthFactor).toBeCloseTo(0.85 / (0.8 * 0.98), 12);
    expect(position.buffer).toBeCloseTo(1 - (0.8 * 0.98) / 0.85, 12);
    // A pair mode sets its own terms; the weight does not apply on top.
    const pair: SitePair = { protocol: 'navi', collateralCoinType: USDC, debtCoinType: USDT, openLtv: 0.9, liquidationThreshold: 0.92 };
    expect(positionFor(leg({}), usdt({ borrowWeight: 2 }), [pair], 1)!.borrowShare).toBeCloseTo(0.9 * 0.98, 12);
  });

  it('loops a staking token against SUI and counts its own yield on both sides', () => {
    const sui = leg({ protocol: 'suilend', coinType: SUI, symbol: 'SUI', kind: 'sui', supplyApr: 0.01, supplyRewardApr: 0, borrowApr: 0.02, borrowRewardApr: 0 });
    const hasui = leg({
      protocol: 'suilend',
      coinType: HASUI,
      symbol: 'haSUI',
      kind: 'staked-sui',
      supplyApr: 0,
      supplyRewardApr: 0,
      borrowApr: 0.01,
      tokenApr: 0.03,
      openLtv: 0.7,
      liquidationThreshold: 0.75,
    });
    const list = strategiesFor(HASUI, rates([hasui, sui]), 1, { everyPair: true });
    const loop = list.find((strategy) => strategy.id === 'loop:suilend.haSUI:suilend.SUI')!;
    const share = 0.7 * 0.98;
    const deposits = 1 / (1 - share);
    // In SUI: the staking token grows 3% a year, the SUI debt costs 2%.
    expect(loop.netApr).toBeCloseTo(deposits * 0.03 - (deposits - 1) * 0.02, 10);
    expect(loop.holdings[0]).toMatchObject({ tokenApr: 0.03, interestApr: 0.03 });
    // The staking growth is its own part of what the deposits earn, not interest.
    expect(loop.growthEarned).toBeCloseTo(deposits * 0.03, 10);
    expect(loop.interestEarned - loop.growthEarned).toBeCloseTo(0, 10);
    expect(loop.growthPaid).toBe(0);
    expect(loop.risks[0]!.buffer).toBeCloseTo(1 - share / 0.75, 10);
    // The plain deposit earns the staking yield too.
    expect(list.find((strategy) => strategy.kind === 'deposit')!.netApr).toBeCloseTo(0.03, 10);
    // A debt in a staking token grows with it.
    const backwards = strategyAt('loop:suilend.SUI:suilend.haSUI', rates([hasui, sui]), 1)!;
    expect(backwards.interestPaid).toBeCloseTo(backwards.holdings[1]!.multiple * (0.01 + 0.03), 10);
    expect(backwards.growthPaid).toBeCloseTo(backwards.holdings[1]!.multiple * 0.03, 10);
    expect(backwards.growthEarned).toBe(0);
    expect(backwards.netApr).toBeCloseTo(backwards.interestEarned + backwards.rewards - backwards.interestPaid, 10);
  });

  it('goes only as far as a swap really reaches when the app counts a staking token as SUI', () => {
    // The app values haSUI at the SUI price; it is worth 1.08 SUI. A SUI loan buys fewer of them.
    const sui = leg({ protocol: 'suilend', coinType: SUI, symbol: 'SUI', kind: 'sui', borrowApr: 0.02, borrowRoomUsd: 1_080 });
    const hasui = leg({ protocol: 'suilend', coinType: HASUI, symbol: 'haSUI', kind: 'staked-sui', tokenApr: 0.03, openLtv: 0.7, valueRatio: 1.08 });
    const loop = strategyAt('loop:suilend.haSUI:suilend.SUI', rates([hasui, sui]), 1)!;
    const share = (0.7 * 0.98) / 1.08;
    expect(loop.leverage).toBeCloseTo(1 / (1 - share), 10);
    expect(loop.risks[0]!.borrowShare).toBeCloseTo(0.7 * 0.98, 12);
    expect(loop.risks[0]!.healthFactor).toBeCloseTo(0.85 / (0.7 * 0.98), 10);
    // The other way a haSUI loan buys more SUI than the app counts it at.
    const backwards = strategyAt('loop:suilend.SUI:suilend.haSUI', rates([hasui, { ...sui, openLtv: 0.7 }]), 1)!;
    expect(backwards.leverage).toBeCloseTo(1 / (1 - 0.7 * 0.98 * 1.08), 10);
  });

  it("keeps a staking token apart from SUI while its yield is not measured", () => {
    const sui = leg({ coinType: SUI, symbol: "SUI", kind: "sui", borrowApr: 0.02 });
    const hasui = leg({ coinType: HASUI, symbol: "haSUI", kind: "staked-sui", borrowApr: 0.001 });
    expect(positionFor(sui, hasui, [], 1)).toBeNull();
    expect(positionFor(sui, { ...hasui, tokenApr: 0.03 }, [], 1)).not.toBeNull();
  });
});

describe('rates at a size', () => {
  /** 1,000,000 lent, 600,000 borrowed: 8% to borrowers, 3.84% to lenders. */
  const pool: SitePool = {
    suppliedUsd: 1_000_000,
    borrowedUsd: 600_000,
    curve: [
      [0, 0.02],
      [0.8, 0.1],
      [1, 1],
    ],
    reserveFactor: 0.2,
  };
  const pooled = (overrides: Partial<SiteLeg> = {}) =>
    leg({ supplyApr: 0.0384, supplyRewardApr: 0.02, borrowApr: 0.08, borrowRewardApr: 0.01, pool, depositRoomUsd: null, borrowRoomUsd: 400_000, ...overrides });

  it('moves interest along the curve and shares rewards among more money', () => {
    const lent = legRatesAtSize(pooled(), 1_000_000, 0);
    // 600,000 of 2,000,000 lent out: 5% to borrowers, 1.2% to lenders.
    expect(lent.supplyApr).toBeCloseTo(0.012, 12);
    expect(lent.borrowApr).toBeCloseTo(0.05, 12);
    expect(lent.supplyRewardApr).toBeCloseTo(0.01, 12);
    expect(lent.borrowRewardApr).toBeCloseTo(0.01, 12);
    const taken = legRatesAtSize(pooled(), 0, 200_000);
    // 800,000 of 1,000,000: the kink, 10%.
    expect(taken.borrowApr).toBeCloseTo(0.1, 12);
    expect(taken.borrowRewardApr).toBeCloseTo(0.01 * 600 / 800, 12);
    // Nothing added: exactly today's rates, even if the file's rates and curve disagree a little.
    expect(legRatesAtSize(pooled({ supplyApr: 0.04 }), 0, 0).supplyApr).toBe(0.04);
  });

  it('shares a program among the dollars staked in it where that is fewer than the pool holds', () => {
    // Scallop: 100,000 of the 600,000 borrowed is staked for the 1% program; a second program of
    // 0.5% names no stakes and is shared by the whole debt.
    const staked = pooled({
      borrowRewardApr: 0.015,
      rewards: [
        { side: 'borrow', symbol: 'sSCA', todayApr: 0.01, countedApr: 0.01, endsAtMs: null, sharedByUsd: 100_000 },
        { side: 'borrow', symbol: 'SUI', todayApr: 0.005, countedApr: 0.005, endsAtMs: null },
      ],
    });
    const taken = legRatesAtSize(staked, 0, 100_000);
    expect(taken.borrowRewardApr).toBeCloseTo(0.01 * (100 / 200) + 0.005 * (600 / 700), 12);
    // Supply programs without stakes are shared by the pool as before.
    expect(legRatesAtSize(staked, 1_000_000, 0).supplyRewardApr).toBeCloseTo(0.01, 12);
  });

  it('works a strategy out for an amount and stops it where it no longer beats a plain deposit', () => {
    const file = rates([pooled(), usdt({ borrowApr: 0.01, borrowRoomUsd: 10_000_000 })]);
    const small = strategyAt('loop:navi.USDC:navi.USDT', file, 1)!;
    const large = strategyAt('loop:navi.USDC:navi.USDT', file, 1, 500_000)!;
    expect(large.amountUsd).toBe(500_000);
    expect(large.netApr).toBeLessThan(small.netApr);
    // Without pool data USDT's rate stays put, so only the USDC deposits dilute the pool.
    const limit = small.maxSizeUsd!;
    expect(limit).toBeGreaterThan(0);
    expect(small.costsCounted).toBe(true);
    // The rates give out well before the USDT left to borrow does.
    expect(small.roomLimitUsd!).toBeGreaterThan(limit);
    const at = (amountUsd: number) => strategyAt('loop:navi.USDC:navi.USDT', file, 1, amountUsd)!.netApr;
    const plain = (amountUsd: number) => strategyAt('deposit:navi.USDC', file, 1, amountUsd)!.netApr;
    // The first year, with the swap there and back (unquoted: 0.05% each) and the borrow fee paid.
    const costs = small.borrowFeeCost + 2 * UNQUOTED_SWAP_COST * small.swaps[0]!.multiple;
    expect(at(limit * 0.99) - costs).toBeGreaterThan(plain(limit * 0.99));
    expect(at(limit * 1.01) - costs).toBeLessThan(plain(limit * 1.01));
    // Next to the limit: what half of it pays.
    expect(small.halfSizeApr).toBeCloseTo(at(limit / 2), 6);
    expect(small.halfSizeApr!).toBeGreaterThan(at(limit));
    // The same limit comes with the strategy from the list.
    const listed = strategiesFor(USDC, file, 1).find((strategy) => strategy.kind === 'loop')!;
    expect(listed.maxSizeUsd).toBeCloseTo(limit, 0);
  });

  it('holds a loop that does not earn its costs back in a year to the yearly rates alone', () => {
    const dear = { fromCoinType: USDC, toCoinType: USDT, costs: [[1_000, 0.05], [10_000_000, 0.05]] as [number, number][], noRouteUsd: null, quotedAtMs: 0 };
    const back = { ...dear, fromCoinType: USDT, toCoinType: USDC };
    const file = { ...rates([pooled(), usdt({ borrowApr: 0.03, borrowRoomUsd: 10_000_000 })]), swaps: [back, dear] };
    const loop = strategyAt('loop:navi.USDC:navi.USDT', file, 1)!;
    const plain = strategyAt('deposit:navi.USDC', file, 1)!;
    expect(loop.netApr).toBeGreaterThan(plain.netApr);
    expect(loop.costsCounted).toBe(false);
    expect(loop.maxSizeUsd!).toBeGreaterThan(0);
  });
});

describe('swaps into a coin no DEX trades', () => {
  it('takes an unquoted swap into a coin that no quoted swap reaches as having no route', () => {
    const PPLUS = '0xc::pplus::PPLUS';
    const pplus = leg({ protocol: 'suilend', coinType: PPLUS, symbol: 'PPLUS', supplyApr: 0.3, depositRoomUsd: null });
    const legs = [leg({}), usdt(), pplus];
    const unquoted = strategiesFor(USDC, rates(legs), 1);
    expect(unquoted.some((strategy) => strategy.id === 'relay:navi.USDC:navi.USDT:suilend.PPLUS')).toBe(true);
    // Quoted from USDC, which has routes elsewhere, and found none at the smallest size: from USDT it has none either.
    const noRoute = { fromCoinType: USDC, toCoinType: PPLUS, costs: [], noRouteUsd: 1_000, quotedAtMs: 0 };
    const usdcRoutes = { fromCoinType: USDC, toCoinType: SUI, costs: [[1_000, 0.001]] as [number, number][], noRouteUsd: null, quotedAtMs: 0 };
    const quoted = strategiesFor(USDC, { ...rates(legs), swaps: [noRoute, usdcRoutes] }, 1);
    expect(quoted.filter((strategy) => strategy.holdings.some((held) => held.symbol === 'PPLUS'))).toEqual([]);
    // A coin some quoted swap reaches stays unquoted from the others, at a typical cost.
    const routed = { ...noRoute, costs: [[1_000, 0.001]] as [number, number][], noRouteUsd: null };
    expect(strategiesFor(USDC, { ...rates(legs), swaps: [routed] }, 1).some((strategy) => strategy.id === 'relay:navi.USDC:navi.USDT:suilend.PPLUS')).toBe(true);
  });

  it('does not judge a coin by its failed swap into a coin no DEX trades', () => {
    const PPLUS = '0xc::pplus::PPLUS';
    const pplus = leg({ protocol: 'suilend', coinType: PPLUS, symbol: 'PPLUS', supplyApr: 0.3, depositRoomUsd: null });
    const legs = [leg({}), usdt(), pplus];
    // USDT's only quoted swap is into PPLUS, which fails; PPLUS has no route while USDC has one.
    const swaps = [
      { fromCoinType: USDT, toCoinType: PPLUS, costs: [], noRouteUsd: 1_000, quotedAtMs: 0 },
      { fromCoinType: USDC, toCoinType: PPLUS, costs: [], noRouteUsd: 1_000, quotedAtMs: 0 },
      { fromCoinType: USDC, toCoinType: SUI, costs: [[1_000, 0.001]] as [number, number][], noRouteUsd: null, quotedAtMs: 0 },
    ];
    const found = strategiesFor(USDC, { ...rates(legs), swaps }, 1);
    expect(found.some((strategy) => strategy.id.includes('PPLUS'))).toBe(false);
    // USDT's unquoted swap back into USDC is still only unquoted: the loop that needs it stays.
    const loop = found.find((strategy) => strategy.id === 'loop:navi.USDC:navi.USDT')!;
    expect(loop.swaps).toEqual([expect.objectContaining({ fromSymbol: 'USDT', toSymbol: 'USDC', cost: null, limitUsd: null })]);
  });
});
