import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { noteMarkets } from '../site/src/core/data/apps.ts';
import type { SiteLeg, SitePair, SiteRates } from '../src/site/types.ts';
import { indexedPaths, llmsTxt } from '../site/src/core/views/about.ts';
import {
  AGAINST_BTC_PAGE,
  AGAINST_BTC_PATH,
  AGAINST_PAGES,
  againstLinkOf,
  againstPageOf,
  backingsOf,
  chosenBacking,
  fullAppsOf,
  AGAINST_SUI_PAGE,
  AGAINST_SUI_PATH,
  BORROW_NOTES,
  BORROW_PAGE,
  BORROW_PAGE_OFFERS,
  borrowCoinDescription,
  borrowCoinTitle,
  borrowHrefOf,
  borrowPagesOf,
  borrowPast,
  borrowPaths,
  borrowRowsOf,
  borrowTablesView,
  borrowTerms,
  LOAN_TEXT,
  loanResults,
  loansAgainst,
  loansAnswer,
  onwardNote,
  roomNote,
  startingLoan,
} from '../site/src/core/views/borrow.ts';

const live = JSON.parse(readFileSync(resolve(import.meta.dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;
noteMarkets(live);

const leg = (protocol: string, symbol: string, overrides: Partial<SiteLeg> = {}): SiteLeg =>
  ({
    protocol,
    coinType: `0x1::${symbol.toLowerCase()}::${symbol}`,
    symbol,
    kind: symbol === 'SUI' ? 'sui' : 'stablecoin',
    priceUsd: symbol === 'SUI' ? 2 : 1,
    supplyApr: 0.01,
    supplyRewardApr: 0,
    collateralEarns: true,
    borrowApr: 0.05,
    borrowRewardApr: 0,
    openLtv: 0.7,
    liquidationThreshold: 0.8,
    borrowFee: 0,
    depositRoomUsd: null,
    borrowRoomUsd: 50_000,
    ...overrides,
  }) as SiteLeg;

const SUI = '0x1::sui::SUI';

const ratesOf = (legs: SiteLeg[], pairs: SitePair[] = []): SiteRates => ({ updatedAtMs: Date.UTC(2026, 11, 21), coins: [], legs, pairs }) as unknown as SiteRates;

describe('the terms of a loan', () => {
  const sui = leg('navi', 'SUI');
  const usdc = leg('navi', 'USDC');

  it('takes the collateral’s own terms, and a weighted debt for more', () => {
    expect(borrowTerms(sui, usdc, [])).toEqual({ most: 0.7, liquidation: 0.8 });
    expect(borrowTerms(sui, leg('navi', 'USDC', { borrowWeight: 2 }), [])).toEqual({ most: 0.35, liquidation: 0.4 });
  });

  it('takes the pair’s terms where the app has a mode for it, the borrow weight already in them', () => {
    const pair = { protocol: 'navi', collateralCoinType: sui.coinType, debtCoinType: usdc.coinType, openLtv: 0.8, liquidationThreshold: 0.85 } as SitePair;
    expect(borrowTerms(sui, leg('navi', 'USDC', { borrowWeight: 2 }), [pair])).toEqual({ most: 0.8, liquidation: 0.85 });
  });

  it('gives a plain loan the collateral’s own terms where the better ones are for the app’s leverage tool only', () => {
    const pair = { protocol: 'navi', collateralCoinType: sui.coinType, debtCoinType: usdc.coinType, openLtv: 0.8, liquidationThreshold: 0.85, loopOnly: true } as SitePair;
    expect(borrowTerms(sui, usdc, [pair])).toEqual({ most: 0.7, liquidation: 0.8 });
  });

  it('is null across apps, for one coin on both sides, for no collateral value and for a full pool', () => {
    expect(borrowTerms(sui, leg('suilend', 'USDC'), [])).toBeNull();
    expect(borrowTerms(sui, sui, [])).toBeNull();
    expect(borrowTerms(leg('navi', 'SUI', { openLtv: 0 }), usdc, [])).toBeNull();
    expect(borrowTerms(leg('navi', 'SUI', { depositRoomUsd: 10 }), usdc, [])).toBeNull();
    expect(borrowTerms(leg('navi', 'SUI', { collateralRoomUsd: 10 }), usdc, [])).toBeNull();
  });
});

describe('Scallop’s borrow bonus', () => {
  const usdcTable = (reward: number, protocol = 'scallop') =>
    borrowTablesView(ratesOf([leg(protocol, 'SUI'), leg(protocol, 'USDC', { borrowRewardApr: reward }), leg('navi', 'SUI'), leg('navi', 'USDC', { borrowRewardApr: 0.02 })])).find((table) => table.symbol === 'USDC')!;

  it('gets a note where a Scallop loan counts it, and only there', () => {
    expect(usdcTable(0.03).scallopBonus).toBe(true);
    expect(usdcTable(0).scallopBonus).toBe(false);
    expect(usdcTable(0.03, 'suilend').scallopBonus).toBe(false);
  });
});

describe('a coin’s loans', () => {
  const rates = ratesOf([
    leg('navi', 'SUI'),
    leg('navi', 'USDC', { borrowApr: 0.06, borrowRewardApr: 0.02 }),
    leg('suilend', 'SUI'),
    leg('suilend', 'USDC', { borrowApr: 0.05 }),
    leg('scallop', 'SUI'),
    leg('scallop', 'USDC', { borrowApr: 0.01, borrowRoomUsd: 10 }),
    leg('current', 'USDC', { borrowApr: 0.01 }),
  ]);

  it('lists the cheapest first after rewards, without full markets and those that take no collateral for it', () => {
    const rows = borrowRowsOf(rates, '0x1::usdc::USDC');
    expect(rows.map((row) => [row.protocol, row.costText, row.interestText, row.rewardText])).toEqual([
      ['navi', '4.00', '6.00', '2.00'],
      ['suilend', '5.00', '5.00', null],
    ]);
    expect(rows[0]).toMatchObject({ best: true, againstText: 'SUI', mostText: 'up to $70 per $100' });
  });

  it('has no page for a coin fewer markets lend than the least', () => {
    const one = ratesOf([leg('navi', 'SUI'), leg('navi', 'USDC')]);
    expect(borrowTablesView(one).map((table) => [table.symbol, table.pageHref])).toContainEqual(['USDC', null]);
    expect(borrowPagesOf(one)).toEqual([]);
    expect(borrowHrefOf('0x1::usdc::USDC', one)).toBeNull();
  });

  it('says a debt pays when rewards outweigh the interest', () => {
    const paid = ratesOf([leg('navi', 'SUI'), leg('navi', 'USDC', { borrowApr: 0.05, borrowRewardApr: 0.08 })]);
    expect(loansAnswer(loansAgainst(paid, SUI), 'SUI')).toContain('pays you 3.00% a year (its bonus rewards are worth more than the interest)');
  });

  it('leaves out coins whose debt grows by the coin’s own yield', () => {
    const grown = ratesOf([leg('navi', 'SUI'), leg('navi', 'USDY', { kind: 'yield-dollar' })]);
    expect(borrowTablesView(grown).map((table) => table.symbol)).toEqual(['SUI']);
  });

  it('averages the past cost only for markets with enough history', () => {
    expect(borrowPast(rates, null, '0x1::usdc::USDC')).toEqual([]);
  });
});

describe('the loan calculator', () => {
  const loans = loansAgainst(ratesOf([leg('navi', 'SUI', { liquidationPenalty: 0.06 }), leg('navi', 'USDC', { borrowApr: 0.05, borrowRoomUsd: 1_200 })]), SUI);
  const results = (held: number, usd: number) => loanResults(loans, held, usd, 'SUI');

  it('gives the yearly cost, the liquidation price and the fall to it', () => {
    // 1,000 SUI at $2, $800 borrowed, liquidated at 80%: 800 / (0.8 * 1,000) = $1.
    // The SUI earns 1% of its $2,000 meanwhile.
    expect(results(1_000, 800)[0]).toMatchObject({ netText: '$20.00', costText: '$40.00', earnsText: '$20.00', priceText: '$1.00', fallText: '50%', penaltyText: '6%', refusal: null });
  });

  it('puts first what costs least after the collateral’s earnings, and last what is refused', () => {
    const rates = ratesOf([
      leg('fluid', 'SUI', { collateralEarns: false }),
      leg('fluid', 'USDC', { borrowApr: 0.02 }),
      leg('suilend', 'SUI', { supplyApr: 0.02 }),
      leg('suilend', 'USDC', { borrowApr: 0.04 }),
      leg('current', 'SUI', { depositRoomUsd: 1_500, supplyApr: 0.5 }),
      leg('current', 'USDC', { borrowApr: 0.03 }),
    ]);
    const all = loansAgainst(rates, SUI);
    expect(all.map((loan) => loan.protocol)).toEqual(['fluid', 'current', 'suilend']);
    const rows = loanResults(all, 1_000, 500, 'SUI');
    expect(rows.map((row) => row.protocol)).toEqual(['suilend', 'fluid', 'current']);
    expect(rows[0]).toMatchObject({ netText: 'You get $20.00', costText: '$20.00', earnsText: '$40.00' });
    expect(rows[1]).toMatchObject({ netText: '$10.00', earnsText: '—' });
    expect(rows[2]).toMatchObject({ netText: null, refusal: 'Takes only $1.5K more SUI' });
    // The more is borrowed, the more the loan's own rate weighs.
    expect(loanResults(all, 700, 800, 'SUI').filter((row) => row.netText !== null)[0]!.protocol).not.toBe('fluid');
    expect(roomNote(all, 'SUI')).toBe('Current takes only $1.5K more SUI as collateral.');
  });

  it('refuses more than the app lends, and more than is left', () => {
    expect(results(100, 150)[0]).toMatchObject({ costText: null, refusal: LOAN_TEXT.tooMuch('$140') });
    expect(results(1_000, 1_300)[0]).toMatchObject({ costText: null, refusal: LOAN_TEXT.noRoom('$1.2K') });
  });

  it('is empty without both amounts and starts at three tenths of the SUI’s value', () => {
    expect(results(0, 800)).toEqual([]);
    expect(results(1_000, 0)).toEqual([]);
    expect(startingLoan(loans, 1_000)).toBe('600');
    expect(startingLoan([], 1_000)).toBe('100');
  });
});

describe('loans against bitcoin', () => {
  const hbtc = live.legs.find((one) => one.symbol === 'hBTC')!.coinType;

  it('offers every bitcoin coin some app lends dollars against, hBTC first, and each one has loans', () => {
    const backings = backingsOf(live, 'bitcoin');
    expect(backings[0]).toMatchObject({ coinType: hbtc, symbol: 'hBTC' });
    for (const backing of backings) expect(loansAgainst(live, backing.coinType).length).toBeGreaterThan(0);
    expect(backings.length).toBeGreaterThan(1);
  });

  it('takes the pair’s terms on Fluid, whose hBTC alone counts for nothing', () => {
    const fluid = loansAgainst(live, hbtc).find((loan) => loan.protocol === 'fluid')!;
    const pair = live.pairs.find((one) => one.protocol === 'fluid')!;
    expect(fluid.terms).toEqual({ most: pair.openLtv, liquidation: pair.liquidationThreshold, penalty: pair.liquidationPenalty });
  });

  it('prints a price of thousands without cents', () => {
    const fluid = loansAgainst(live, hbtc).filter((loan) => loan.protocol === 'fluid');
    expect(loanResults(fluid, 0.1, 1_000, 'hBTC')[0]!.priceText).toMatch(/^\$\d{2},\d{3}$/);
  });

  it('names an app with next to no room for the coin instead of dropping it in silence', () => {
    const tight = { ...live, legs: live.legs.map((one) => (one.protocol === 'current' && one.coinType === hbtc ? { ...one, depositRoomUsd: 500 } : one)) };
    expect(fullAppsOf(live, hbtc)).toEqual([]);
    expect(loansAgainst(tight, hbtc).some((loan) => loan.protocol === 'current')).toBe(false);
    expect(fullAppsOf(tight, hbtc)).toEqual(['Current']);
    expect(roomNote([], 'hBTC', fullAppsOf(tight, hbtc))).toBe('Current is not listed: it takes less than $1,000 more hBTC as collateral.');
  });

  it('opens on the coin whose page links to it, and falls back to the first when a coin is gone', () => {
    const backings = backingsOf(live, 'bitcoin');
    expect(againstLinkOf(hbtc, live)!.path).toBe(AGAINST_BTC_PATH);
    expect(againstLinkOf(backings[1]!.coinType, live)!.path).toBe(`${AGAINST_BTC_PATH}#${backings[1]!.slug}`);
    expect(new Set(backings.map((backing) => backing.slug)).size).toBe(backings.length);
    expect(chosenBacking(backings, backings[1]!.coinType)).toBe(backings[1]);
    expect(chosenBacking(backings, '0x0::gone::GONE')).toBe(backings[0]);
    expect(chosenBacking([], null)).toBeUndefined();
  });

  it('is linked from the coins it takes only', () => {
    const typeOf = (symbol: string) => live.legs.find((one) => one.symbol === symbol)!.coinType;
    expect(againstPageOf(hbtc, live)).toBe(AGAINST_BTC_PAGE);
    expect(againstPageOf(typeOf('SUI'), live)).toBe(AGAINST_SUI_PAGE);
    expect(againstPageOf(typeOf('USDC'), live)).toBeNull();
  });

  it('answers with the coin’s name, and names what a USDC deposit pays', () => {
    expect(loansAnswer(loansAgainst(live, hbtc), 'hBTC')).toMatch(/^the cheapest stablecoin loan against hBTC (costs|pays you) .* per \$100 of hBTC/);
    expect(loansAnswer([], 'hBTC')).toBe('no lending app on Sui we follow lends a stablecoin against hBTC.');
    expect(onwardNote(live)).toMatchObject({ href: '/earn/usdc' });
    expect(onwardNote({ ...live, coins: [], legs: [] })).toBeNull();
  });
});

describe('the borrow pages in search', () => {
  it('are in the sitemap once each, the coins with two markets among them, and in llms.txt', () => {
    const paths = borrowPaths(live);
    expect(paths.slice(0, 3)).toEqual(['/borrow', AGAINST_SUI_PATH, AGAINST_BTC_PATH]);
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths) expect(indexedPaths(live, { protocols: [] })).toContain(path);
    for (const table of borrowPagesOf(live)) expect(table.rows.length).toBeGreaterThanOrEqual(BORROW_PAGE_OFFERS);
    expect(paths).toContain('/borrow/usdc');
    expect(llmsTxt(new URL('https://example.org'), live)).toContain('https://example.org/borrow/against-sui');
    expect(llmsTxt(new URL('https://example.org'), live)).toContain('https://example.org/borrow/against-btc');
  });

  it('have titles and descriptions that fit, without figures', () => {
    const pages = [
      [BORROW_PAGE.title, BORROW_PAGE.description],
      ...AGAINST_PAGES.map((page) => [page.title, page.description]),
      ...borrowPagesOf(live).map((table) => [borrowCoinTitle(table.name), borrowCoinDescription(table.name)]),
    ];
    // A coin told apart by its address has digits in its name; those are no figures.
    const names = borrowPagesOf(live).map((table) => table.name);
    for (const [title, description] of pages) {
      expect(title!.length).toBeLessThanOrEqual(60);
      expect(description!.length).toBeLessThanOrEqual(155);
      expect(names.reduce((text, name) => text.replaceAll(name, ''), `${title} ${description}`)).not.toMatch(/\d/);
    }
    expect(new Set(pages.map(([title]) => title)).size).toBe(pages.length);
  });

  it('say that loans can be liquidated and that this is not advice', () => {
    expect(BORROW_NOTES.map((note) => note.text).join(' ')).toContain('liquidation');
    for (const page of AGAINST_PAGES) expect(page.notes.map((note) => note.text).join(' ')).toContain('This is information, not advice.');
  });
});
