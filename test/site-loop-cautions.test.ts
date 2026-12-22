import { describe, expect, it } from 'vitest';
import type { SiteHistory, SiteLeg, SiteRates, SiteSwap } from '../src/site/types.ts';
import { emberExitNote, emberExitOf } from '../site/src/core/data/ember-exit.ts';
import { interestText, liquidationNote, liquidationsOf, nearestByPrice, penaltyText } from '../site/src/core/data/liquidation.ts';
import { fitsAmount, healthOf, mostThatFits, notesOf, stepsOf, strategyAt } from '../site/src/core/data/strategy.ts';
import { BITCOIN_WRAPPERS_NOTE } from '../site/src/core/data/words.ts';
import { loopRow } from '../site/src/core/views/loop-table.ts';
import { familyBest } from '../site/src/core/views/loop/address.ts';
import { pastText } from '../site/src/core/views/loop/history.ts';
import { loopAsOf } from '../site/src/core/views/loop/overview.ts';
import { loopModels, loopPageView } from '../site/src/core/views/loop/page.ts';
import { closeText, loopRule, paybackOf, paybackView, tooLargeView } from '../site/src/core/views/loop/position.ts';
import { sharedSettings, withPosition } from '../site/src/core/views/share.ts';
import { datedText } from '../site/src/core/data/format.ts';

/** What a loop's page says of its risks and costs, on made-up rates small enough to check by hand. */

const USDC = '0xa::usdc::USDC';
const USDSUI = '0xb::usdsui::USDSUI';
const EEARN = '0xc::eearn::EEARN';
const NOW = Date.UTC(2026, 11, 22);

function leg(over: Partial<SiteLeg>): SiteLeg {
  return {
    protocol: 'navi',
    coinType: USDC,
    symbol: 'USDC',
    kind: 'stablecoin',
    priceUsd: 1,
    supplyApr: 0.06,
    supplyRewardApr: 0,
    collateralEarns: true,
    borrowApr: 0.05,
    borrowRewardApr: 0,
    openLtv: 0.8,
    liquidationThreshold: 0.85,
    borrowFee: 0,
    depositRoomUsd: null,
    borrowRoomUsd: 1e9,
    borrowWeight: 1,
    pool: { suppliedUsd: 1e9, borrowedUsd: 5e8, curve: [[0, 0.05], [1, 0.05]], reserveFactor: 0 },
    ...over,
  } as SiteLeg;
}

const swap = (from: string, to: string, over: Partial<SiteSwap> = {}): SiteSwap => ({ fromCoinType: from, toCoinType: to, costs: [[1_000, 0.001], [100_000, 0.001]], noRouteUsd: 120_000, quotedAtMs: NOW, ...over });
const ratesOf = (legs: SiteLeg[], swaps: SiteSwap[] = []): SiteRates => ({ updatedAtMs: NOW, coins: [], legs, pairs: [], swaps, vaults: [], markets: [] }) as unknown as SiteRates;

/** USDSUI deposited, USDC borrowed: both from one feed, the debt growing 1% a year faster. */
const oneFeed = ratesOf(
  [
    leg({ coinType: USDSUI, symbol: 'USDSUI', supplyApr: 0.06, supplyRewardApr: 0.05, priceSource: 'pyth:usdc', liquidationPenalty: 0.03, liquidationTakes: { share: 0.35, of: 'collateral' } }),
    leg({ borrowApr: 0.07, pool: { suppliedUsd: 1e9, borrowedUsd: 5e8, curve: [[0, 0.07], [1, 0.07]], reserveFactor: 0 }, priceSource: 'pyth:usdc' }),
  ],
  [swap(USDC, USDSUI), swap(USDSUI, USDC)],
);
const ID = 'loop:navi.USDSUI:navi.USDC';
const at = (rates: SiteRates, amountUsd = 1_000, level = 1) => strategyAt(ID, rates, level, amountUsd)!;
const withLeg = (rates: SiteRates, symbol: string, over: { [Key in keyof SiteLeg]?: SiteLeg[Key] | undefined }): SiteRates =>
  ({ ...rates, legs: rates.legs.map((one) => (one.symbol === symbol ? { ...one, ...over } : one)) }) as SiteRates;

describe('the notes of a loop of two bitcoin wrappers', () => {
  it('say that one wrapper can fail alone; a loop of dollar coins has no such note', () => {
    const said = (rates: SiteRates) => notesOf(at(rates), rates).includes(BITCOIN_WRAPPERS_NOTE);
    expect(said({ ...oneFeed, legs: oneFeed.legs.map((one) => ({ ...one, kind: 'bitcoin' as const })) })).toBe(true);
    expect(said(oneFeed)).toBe(false);
  });
});

describe('what liquidates a loop', () => {
  it('is the growth of the debt where the app prices both coins from one feed', () => {
    const loop = at(oneFeed);
    const [liquidation] = liquidationsOf(loop, oneFeed);
    expect(liquidation!.byPrice).toBe(false);
    expect(nearestByPrice(loop, oneFeed)).toBeNull();
    expect(liquidationNote(liquidation!)).toContain('NAVI prices both coins from one feed, so USDSUI losing its price against USDC does not liquidate you there.');
    expect(datedText(loopAsOf(loop, oneFeed))).toContain('Only debt growth can liquidate it, as NAVI prices both coins from one feed, and it fits');
    expect(loopRow(loop, oneFeed).fallText).toBe('by debt growth');
  });

  it('is a price where the feeds differ or one of them is not known', () => {
    for (const other of ['pyth:usdsui', undefined]) {
      const rates = withLeg(oneFeed, 'USDSUI', { priceSource: other });
      expect(liquidationsOf(at(rates), rates)[0]!.byPrice).toBe(true);
      expect(loopRow(at(rates), rates).fallText).toMatch(/^at −7\.76%$/);
    }
    const unknown = withLeg(withLeg(oneFeed, 'USDSUI', { priceSource: undefined }), 'USDC', { priceSource: undefined });
    expect(liquidationsOf(at(unknown), unknown)[0]!.byPrice).toBe(true);
  });

  it('counts the time interest alone needs, bonuses aside', () => {
    const loop = at(oneFeed);
    const [liquidation] = liquidationsOf(loop, oneFeed);
    // ln(0.85 / 0.784) over a gap of 1% a year.
    expect(liquidation!.years).toBeCloseTo(Math.log(healthOf(loop)) / 0.01, 1);
    expect(interestText(liquidation!)).toMatch(/^At today's rates interest alone reaches it in about 8\.\d years\.$/);
    expect(interestText({ ...liquidation!, years: 13 / 12 })).toContain('about 13 months');
    expect(interestText({ ...liquidation!, years: 0.1 })).toContain('in 37 days');
    expect(interestText({ ...liquidation!, years: 40 })).toContain('over 10 years');
    const cheap = withLeg(oneFeed, 'USDSUI', { supplyApr: 0.08, pool: { ...oneFeed.legs[0]!.pool!, curve: [[0, 0.16], [1, 0.16]] } });
    expect(interestText(liquidationsOf(at(cheap), cheap)[0]!)).toContain('does not bring it closer');
  });

  it('leaves out the growth of a staking token the app counts as its base coin', () => {
    const grown = withLeg(oneFeed, 'USDSUI', { tokenApr: 0.02 });
    const booked = liquidationsOf(at(grown), grown)[0]!;
    expect(booked.years).toBeNull();
    const flat = withLeg(oneFeed, 'USDSUI', { tokenApr: 0.02, valueRatio: 1.05 });
    expect(liquidationsOf(at(flat), flat)[0]!.years).toBeGreaterThan(0);
  });

  it('names the penalty, the share taken and what that is of own money', () => {
    const loop = at(oneFeed);
    const penalty = liquidationsOf(loop, oneFeed)[0]!;
    // 35% of a deposit of ×4.63, 3% of it.
    expect(penaltyText(penalty)).toBe(`If it happens: 3% penalty on up to 35% of the deposit at a time, about ${(loop.leverage * 0.35 * 3).toFixed(1)}% of your money.`);
    const debt = withLeg(oneFeed, 'USDSUI', { liquidationPenalty: 0.0599, liquidationTakes: { share: 0.2, of: 'debt' } });
    expect(penaltyText(liquidationsOf(at(debt), debt)[0]!)).toContain('5.99% penalty on up to 20% of the debt at a time');
    const noShare = withLeg(oneFeed, 'USDSUI', { liquidationTakes: undefined });
    expect(penaltyText(liquidationsOf(at(noShare), noShare)[0]!)).toBe('If it happens: 3% penalty on the debt repaid for you.');
    const unread = withLeg(oneFeed, 'USDSUI', { liquidationPenalty: undefined });
    expect(penaltyText(liquidationsOf(at(unread), unread)[0]!)).toBeNull();
  });

  it('takes the penalty of the special mode the pair is opened in', () => {
    const pair = { protocol: 'navi', collateralCoinType: USDSUI, debtCoinType: USDC, openLtv: 0.9, liquidationThreshold: 0.95, liquidationPenalty: 0.02 } as SiteRates['pairs'][number];
    const rates = { ...oneFeed, pairs: [pair] };
    expect(liquidationsOf(at(rates), rates)[0]!.penalty!.rate).toBe(0.02);
    const { liquidationPenalty: _, ...unread } = pair;
    const plain = { ...oneFeed, pairs: [unread] };
    expect(liquidationsOf(at(plain), plain)[0]!.penalty!.rate).toBe(0.03);
  });

  it('is on the page with the price of a discount', () => {
    const view = loopPageView(loopModels(ID, oneFeed, 1, '1000'), { id: ID, rates: oneFeed, history: undefined, past: [], range: 180, nowMs: null });
    if (view.status !== 'ready') throw new Error(view.status);
    const [fact] = view.position.liquidations;
    expect(fact).toMatchObject({ text: 'by debt growth', note: 'NAVI prices both coins from one feed', buffer: null, tight: false });
    expect(fact!.details[0]).toMatch(/^Were USDSUI to trade 1% under USDC, closing would cost you about 3\.6% of your money more\.$/);
  });
});

describe('when a loop beats a plain deposit', () => {
  it('counts opening and closing against the lead', () => {
    const loop = at(oneFeed);
    const { cost, days, firstYear } = paybackOf(loop, oneFeed);
    const swapped = loop.leverage - 1;
    expect(cost).toBeCloseTo(2 * swapped * 0.001, 6);
    expect(days).toBeCloseTo((cost / (loop.netApr - 0.11)) * 365, 0);
    expect(firstYear).toBeCloseTo(loop.netApr - cost, 12);
    expect(paybackView(loop, oneFeed)!.text).toBe(`after ${Math.ceil(days!)} days`);
  });

  it('warns when the bonus it lives on ends first', () => {
    const rewards = [{ side: 'supply' as const, symbol: 'NAVX', todayApr: 0.05, countedApr: 0.05, endsAtMs: NOW + 3 * 86_400_000 }];
    const rates = withLeg(oneFeed, 'USDSUI', { rewards });
    const view = paybackView(at(rates), rates)!;
    expect(view).toMatchObject({ risk: true, warning: 'Its bonus is funded only until 25 Dec 2026.' });
    const later = withLeg(oneFeed, 'USDSUI', { rewards: [{ ...rewards[0]!, endsAtMs: NOW + 400 * 86_400_000 }] });
    expect(paybackView(at(later), later)).toMatchObject({ risk: false, warning: null });
  });

  it('says so when it pays less than the deposit, and nothing without a loan', () => {
    const dear = withLeg(oneFeed, 'USDC', { borrowApr: 0.3, pool: { suppliedUsd: 1e9, borrowedUsd: 5e8, curve: [[0, 0.3], [1, 0.3]], reserveFactor: 0 } });
    expect(paybackView(at(dear), dear)).toMatchObject({ text: 'not at these rates', risk: true });
    expect(paybackView(at(oneFeed, 1_000, 0), oneFeed)).toBeNull();
  });
});

describe('an amount that does not fit', () => {
  it('gets no yield, the most that fits and a button that fills it in', () => {
    const loop = at(oneFeed, 90_000);
    const most = mostThatFits(loop)!;
    expect(most).toBeLessThan(90_000);
    const view = tooLargeView(loop, 90_000, 1)!;
    expect(view.text).toMatch(/^Does not fit\. Most that fits at this leverage: \$\d+K\. No swap route into it takes more in one go\.$/);
    const filled = Number(view.fill!.amountText);
    expect(filled).toBeLessThanOrEqual(most);
    expect(filled).toBeGreaterThan(most * 0.97);
    expect(fitsAmount(loop, filled)).toBe(true);
    expect(tooLargeView(loop, filled, 1)).toBeNull();
    const page = loopPageView(loopModels(ID, oneFeed, 1, '90000'), { id: ID, rates: oneFeed, history: undefined, past: [], range: 180, nowMs: null });
    if (page.status !== 'ready') throw new Error(page.status);
    expect(page.position.netApr.text).toBe('—');
    expect(page.position.earn).toMatchObject({ text: '—', usdText: null });
    expect(page.position.payback).toBeNull();
  });
});

describe('the zones of the slide rule', () => {
  it('has a tight stretch however little of the rule it is', () => {
    // Health 1.0918 at the highest leverage: tight from 99% of the most that can be borrowed.
    const rates = withLeg(oneFeed, 'USDSUI', { liquidationThreshold: 0.856 });
    const max = strategyAt(ID, rates, 1, 0)!.leverage;
    const zones = loopRule(ID, rates, max).zones;
    expect(zones.map((zone) => zone.tone)).toEqual(['watch', 'tight']);
    expect(zones[1]!.to).toBe(max);
    expect(zones[1]!.from).toBeGreaterThan(max * 0.94);
    expect(zones[0]!.to).toBe(zones[1]!.from);
  });

  it('has none where the health never falls that low', () => {
    const calm = withLeg(oneFeed, 'USDSUI', { openLtv: 0.5 });
    expect(loopRule(ID, calm, strategyAt(ID, calm, 1, 0)!.leverage).zones).toEqual([]);
  });
});

describe('the address of a position', () => {
  it('carries the leverage and the amount, reads back, and keeps the rest', () => {
    const href = withPosition('https://a.test/loop/x?s=1#top', 6.42, '940');
    expect(sharedSettings(new URL(href).search)).toMatchObject({ leverage: 6.42 });
    expect(new URL(href).searchParams.get('d')).toBe('940');
    expect(new URL(href).searchParams.get('s')).toBe('1');
    expect(new URL(href).hash).toBe('#top');
    expect(withPosition(href, null, null)).toBe('https://a.test/loop/x?s=1#top');
  });
});

describe('the average beside the rate', () => {
  it('names the days it covers and marks one a plain deposit beat', () => {
    expect(pastText({ apr: -0.0472, plainApr: 0.02, days: 90 })).toEqual({ text: '90-day avg -4.72%', below: true });
    expect(pastText({ apr: 0.12, plainApr: 0.02, days: 57 })).toEqual({ text: '57-day avg 12.00%', below: false });
  });
});

describe('a loop on an Ember share', () => {
  const terms = { openLtv: 0.85, liquidationThreshold: 0.9 };
  const ember = ratesOf(
    [
      leg({ protocol: 'suilend', coinType: EEARN, symbol: 'eEARN', kind: 'yield-dollar', supplyApr: 0, tokenApr: 0.09, ...terms }),
      leg({ protocol: 'suilend', borrowApr: 0.05 }),
    ],
    [
      swap(USDC, EEARN, { via: 'mint', costs: [[1_000, 0], [5_000_000, 0]], noRouteUsd: 5_000_001, dex: { costs: [[1_000, 0]], noRouteUsd: 3_000 } }),
      swap(EEARN, USDC, { via: 'atomic', paidAtOnce: 0.898, minUsd: 100, costs: [[1_000, 0.0022], [580_000, 0.0022]], noRouteUsd: 580_001, dex: { costs: [[1_000, 0.005], [55_000, 0.012]], noRouteUsd: 74_000 } }),
    ],
  );
  const id = 'loop:suilend.eEARN:suilend.USDC';
  const loopAt = (amountUsd: number, level = 1) => strategyAt(id, ember, level, amountUsd)!;

  it('is limited by what Ember Atomic buys, not by a DEX', () => {
    const loop = loopAt(1_000);
    const debt = loop.leverage - 1;
    expect(loop.exit).toMatchObject({ reason: 'route', swap: { fromSymbol: 'eEARN', via: 'atomic' } });
    expect(loop.exit!.usd).toBeCloseTo(580_000 / debt, 0);
    expect(tooLargeView(loopAt(1e6), 1e6, 1)!.text).toContain("Ember Atomic's reserve, the way out, buys no more at once.");
    expect(stepsOf(loop).steps.map((step) => step.label)).toContain('Mint');
    expect(notesOf(loop, ember).join(' ')).toContain('USDC → eEARN goes through the Ember vault itself');
  });

  it('comes down in steps through Ember Atomic, or in one go on a DEX while one takes it', () => {
    // ×2: 1 borrowed against 2. A step can take out all but debt ÷ 0.85.
    const half = 0.5 / (0.85 * 0.98);
    const exit = emberExitOf(loopAt(10_000, half), ember)!;
    expect(exit).toMatchObject({ symbol: 'eEARN', apps: 'Suilend', steps: 2, minimumUsd: null });
    expect(exit.dexCost).toBeGreaterThan(0.005);
    expect(emberExitOf(loopAt(10_000), ember)!.steps).toBe(24);
    expect(emberExitOf(loopAt(500), ember)!.minimumUsd).toBe(100);
    const large = emberExitOf(loopAt(50_000), ember)!;
    expect(large.dexCost).toBe('none');
    expect(emberExitNote(large, loopAt(50_000))).toContain('No DEX takes a position this size in one go.');
    expect(closeText(loopAt(10_000, half), ember).hint).toMatch(/^Closing cost: 0\.22% through Ember Atomic, in about 2 steps\. In one go on a DEX: 0\.90%\.$/);
  });

  it('names the app that holds the share, and no steps where no loan stands against it', () => {
    const lent = ratesOf(
      [
        leg({ protocol: 'scallop', coinType: USDSUI, symbol: 'USDSUI', ...terms }),
        leg({ protocol: 'scallop', borrowApr: 0.03 }),
        leg({ protocol: 'suilend', coinType: EEARN, symbol: 'eEARN', kind: 'yield-dollar', supplyApr: 0, tokenApr: 0.09 }),
      ],
      ember.swaps!.map(({ dex: _, ...swap }) => swap),
    );
    const relay = strategyAt('relay:scallop.USDSUI:scallop.USDC:suilend.eEARN', lent, 1, 1_000)!;
    const exit = emberExitOf(relay, lent)!;
    expect(exit).toMatchObject({ apps: 'Suilend', steps: null, minimumUsd: null, dexCost: null });
    const note = emberExitNote(exit, relay);
    expect(note).toContain('one sale does it, but about 10% of the loan stays open until the rest is paid');
    expect(note).toContain('A DEX has no quote for it right now.');
    expect(note).not.toContain('steps');
  });

  it('says nothing of the kind of another loop', () => {
    expect(emberExitOf(at(oneFeed), oneFeed)).toBeNull();
  });
});

describe('a loop that is not there', () => {
  it('is answered with the best loop of each family', () => {
    const best = familyBest(oneFeed);
    expect(best.map((loop) => loop.why)).toEqual(['Stablecoins']);
    const view = loopPageView(loopModels('', oneFeed, 1, null), { id: '', rates: oneFeed, history: undefined, past: [], range: 180, nowMs: null });
    expect(view).toMatchObject({ status: 'missing', instead: { heading: 'What pays most now', loops: best } });
  });
});
