import { describe, expect, it } from 'vitest';
import { noteMarkets } from '../site/src/core/data/apps.ts';
import { coinNameOf, coinSlugOf } from '../site/src/core/data/coins.ts';
import type { SiteCoin, SiteLeg, SiteOffer, SiteRates } from '../src/site/types.ts';
import {
  coinOfSlug,
  coinPageCrumbs,
  coinPageDescription,
  coinPagesOf,
  coinPageTitle,
  coinPageView,
  coinTablesView,
  rewardEndsText,
} from '../site/src/core/views/earn/coin-pages.ts';
import { DESCRIPTION_MAX } from '../site/src/core/data/seo.ts';
import { rateBoardView, rateCardsView } from '../site/src/core/views/earn/cards.ts';
import { EARN_PAGE } from '../site/src/core/views/earn/copy.ts';

const offer = (overrides: Partial<SiteOffer>): SiteOffer => ({
  protocol: 'navi',
  interestApr: 0.01,
  rewardApr: 0,
  totalApr: 0.01,
  roomUsd: null,
  suppliedUsd: 1_000_000,
  ...overrides,
});

const coin = (symbol: string, coinType: string, offers: SiteOffer[], overrides: Partial<SiteCoin> = {}): SiteCoin => ({
  coinType,
  symbol,
  kind: 'stablecoin',
  priceUsd: 1,
  suppliedUsd: 10_000_000,
  offers,
  ...overrides,
});

const leg = (protocol: string, coinType: string, symbol: string, overrides: Partial<SiteLeg> = {}): SiteLeg =>
  ({
    protocol,
    coinType,
    symbol,
    kind: 'stablecoin',
    priceUsd: 1,
    supplyApr: 0.01,
    supplyRewardApr: 0,
    collateralEarns: true,
    borrowApr: 0.05,
    borrowRewardApr: 0,
    openLtv: 0,
    liquidationThreshold: 0,
    borrowFee: 0,
    depositRoomUsd: null,
    borrowRoomUsd: 0,
    ...overrides,
  }) as SiteLeg;

const USDC = '0xdba3::usdc::USDC';
const USDT = '0x375f::usdt::USDT';
const USDY = '0x960b::usdy::USDY';
const WBTC_SMALL = '0xaafb::btc::BTC';
const WBTC_CAPS = '0x41f9::wbtc::WBTC';
const AT = Date.UTC(2026, 11, 10, 20, 2, 25);
const SUI_END = Date.UTC(2026, 11, 21);

const rates = {
  updatedAtMs: AT,
  coins: [
    coin('USDC', USDC, [
      offer({ protocol: 'current-market01', interestApr: 0.117, rewardApr: 0.0336, totalApr: 0.1506, roomUsd: 900_000 }),
      offer({ protocol: 'navi', interestApr: 0.1101, totalApr: 0.1101, roomUsd: 33_000_000 }),
      offer({ protocol: 'navi-prime-7', interestApr: 0.0464, rewardApr: 0.0247, totalApr: 0.0711, roomUsd: 8_300_000 }),
      offer({ protocol: 'scallop', interestApr: 0.013, totalApr: 0.013, roomUsd: null }),
    ]),
    coin('USDT', USDT, [
      offer({ protocol: 'current', interestApr: 0.05, rewardApr: 0.033, totalApr: 0.083, roomUsd: 2_000_000 }),
      offer({ protocol: 'suilend', interestApr: 0.0382, totalApr: 0.0382, roomUsd: null }),
    ]),
    // One app only: a table on /earn (a dollar token whose price grows), but no page of its own.
    coin('USDY', USDY, [offer({ protocol: 'navi', interestApr: 0.0152, tokenApr: 0.0409, totalApr: 0.0561 })], { kind: 'yield-dollar' }),
    coin('wBTC', WBTC_SMALL, [offer({ protocol: 'current', totalApr: 0.0219 }), offer({ protocol: 'navi', totalApr: 0.0001 })], { kind: 'bitcoin' }),
  ],
  legs: [
    leg('current-market01', USDC, 'USDC', { rewards: [{ side: 'supply', symbol: 'SUI', todayApr: 0.0336, countedApr: 0.0336, endsAtMs: SUI_END }] }),
    leg('navi-prime-7', USDC, 'USDC', {
      rewards: [
        { side: 'supply', symbol: 'vSUI', todayApr: 0.0247, countedApr: 0.0247, endsAtMs: null },
        { side: 'borrow', symbol: 'vSUI', todayApr: 0.01, countedApr: 0.01, endsAtMs: SUI_END },
      ],
    }),
    leg('current', USDT, 'USDT', {
      rewards: [
        { side: 'supply', symbol: 'SUI', todayApr: 0.02, countedApr: 0.02, endsAtMs: SUI_END },
        { side: 'supply', symbol: 'SUI', todayApr: 0.013, countedApr: 0.013, endsAtMs: SUI_END },
        { side: 'supply', symbol: 'BLUE', todayApr: null, countedApr: null, endsAtMs: SUI_END },
      ],
    }),
    // Suilend lists a WBTC whose symbol differs from wBTC's only in case: no deposit offer of its own.
    leg('suilend', WBTC_CAPS, 'WBTC', { kind: 'bitcoin' }),
  ],
  pairs: [],
  markets: {
    'current-market01': { name: 'Current · Market01', app: 'current' },
    'navi-prime-7': { name: 'NAVI · vSUI/USDC', app: 'navi', backing: ['vSUI', 'USDC'] },
  },
} as unknown as SiteRates;
noteMarkets(rates);

describe('coin pages', () => {
  it('gives every coin with at least two offers a page, with a lowercase slug', () => {
    expect(coinPagesOf(rates)).toEqual([
      { slug: 'usdc', symbol: 'USDC' },
      { slug: 'usdt', symbol: 'USDT' },
      { slug: 'wbtc-aafb', symbol: 'wBTC' },
    ]);
  });

  it('tells twins that differ only by case apart by the start of their address, like loop slugs', () => {
    const wbtc = rates.coins[3]!;
    expect(coinSlugOf(wbtc, rates)).toBe('wbtc-aafb');
    expect(coinNameOf(wbtc, rates)).toBe('wBTC (0xaafb…)');
    expect(coinSlugOf({ symbol: 'WBTC', coinType: WBTC_CAPS }, rates)).toBe('wbtc-41f9');
    expect(coinSlugOf(rates.coins[0]!, rates)).toBe('usdc');
    expect(coinOfSlug(rates, 'wbtc-aafb')?.symbol).toBe('wBTC');
  });

  it('builds no page for a coin one app offers', () => {
    expect(coinOfSlug(rates, 'usdy')).toBeUndefined();
    expect(coinPageView(rates, 'usdy')).toBeNull();
  });

  it('opens with a dated answer: best rate, app, room left, how many apps and the range', () => {
    const page = coinPageView(rates, 'usdc')!;
    expect(page.heading).toBe('USDC lending rates on Sui');
    expect(page.asOf).toEqual({ stampText: '10 Dec 2026, 20:02 UTC', iso: '2026-12-10T20:02:25Z', text: 'Rates as of 10 Dec 2026, 20:02 UTC.' });
    expect(page.leadText).toBe(
      'As of 10 Dec 2026, 20:02 UTC, the best deposit rate for USDC on Sui is 15.06% a year, on Current · Market01 (11.70% interest plus 3.36% bonus rewards), with $900K of room left. 3 lending apps take USDC in 4 markets; they pay from 1.30% to 15.06% a year.',
    );
    expect(page.lead.before).toBe('As of ');
    expect(page.lead.atMs).toBe(AT);
    expect(page.apps.map((app) => app.href)).toEqual(['/apps/current', '/apps/navi', '/apps/scallop']);
    expect(page.backHref).toBe('/earn#usdc');
  });

  it('keeps live numbers out of the title and the description', () => {
    for (const { symbol } of coinPagesOf(rates)) {
      const name = coinNameOf(rates.coins.find((candidate) => candidate.symbol === symbol)!, rates);
      const title = coinPageTitle(name);
      const description = coinPageDescription(name);
      expect(title).not.toMatch(/%|\$\d|\d\.\d/);
      expect(description).not.toMatch(/%|\$\d|\d\.\d/);
      expect(description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    }
    expect(coinPageTitle('USDC')).toBe('USDC lending rates on Sui, compared | Sui APR Compass');
    expect(coinPageTitle('wBTC (0xaafb…)')).toBe('wBTC (0xaafb…) lending rates on Sui, compared | Sui APR Compass');
  });

  it('crumbs lead from the deposit rates page to the coin', () => {
    expect(coinPageCrumbs('USDC', 'usdc')).toEqual([
      { label: 'Deposit rates', href: '/earn', path: '/earn' },
      { label: 'USDC', href: null, path: '/earn/usdc' },
    ]);
  });
});

describe("every coin's table on /earn", () => {
  it('is indexable now that every coin is printed in the page', () => {
    expect(EARN_PAGE.index).toBe(true);
    expect(EARN_PAGE.title).not.toMatch(/\d/);
    expect(EARN_PAGE.description).not.toMatch(/%|\$/);
  });

  it('prints a table for every comparable coin and every coin with a page, under its anchor', () => {
    const tables = coinTablesView(rates);
    expect(tables.map((table) => table.slug)).toEqual(['usdc', 'usdt', 'usdy', 'wbtc-aafb']);
    expect(tables.map((table) => table.pageHref)).toEqual(['/earn/usdc', '/earn/usdt', null, '/earn/wbtc-aafb']);
    const usdy = tables[2]!;
    expect(usdy.growth).toBe(true);
    expect(usdy.summary).toBe(
      'The only deposit rate for USDY on Sui is 5.61% a year, on NAVI (1.52% interest plus 4.09% price growth), with no deposit limit. No other lending app takes it.',
    );
  });

  it('lists every staking token, one app or more, and no coin of one app that does not grow; the board has the best of them', () => {
    const one = (symbol: string, kind: SiteCoin['kind'], totalApr: number, tokenApr?: number) =>
      coin(symbol, `0x1::${symbol.toLowerCase()}::${symbol}`, [offer({ totalApr, ...(tokenApr === undefined ? {} : { tokenApr }) })], { kind });
    const staking = {
      ...rates,
      legs: [],
      coins: [
        one('sSUI', 'staked-sui', 0.0204, 0.012),
        coin('haSUI', '0x1::hasui::HASUI', [offer({ totalApr: 0.0221, tokenApr: 0.012 }), offer({ protocol: 'current', totalApr: 0.0179, tokenApr: 0.012 })], { kind: 'staked-sui' }),
        one('vSUI', 'staked-sui', 0.0235, 0.0112),
        one('SOL', 'token', 0.0011),
      ],
    } as unknown as SiteRates;
    expect(coinTablesView(staking).map((table) => [table.slug, table.pageHref])).toEqual([['ssui', null], ['hasui', '/earn/hasui'], ['vsui', null]]);
    expect(rateBoardView(staking).map((row) => [row.symbol, row.rateText, row.href, row.best])).toEqual([
      ['vSUI', '2.35%', '#vsui', true],
    ]);
    // One place among the cards, that of the largest of them: the coins after it keep theirs.
    const crowded = { ...staking, coins: [...staking.coins.slice(0, 3), ...['A', 'B', 'C', 'D', 'E'].map((symbol) => one(symbol, 'yield-dollar', 0.05, 0.05))] } as unknown as SiteRates;
    expect(rateCardsView(crowded).map((card) => card.symbol)).toEqual(['vSUI', 'A', 'B', 'C', 'D', 'E']);
  });

  it('lists every offer best first with its parts, room and when its rewards end, with the year', () => {
    const usdc = coinTablesView(rates)[0]!;
    expect(usdc.rows.map((row) => [row.rank, row.name, row.aprText, row.roomText, row.endsText])).toEqual([
      [1, 'Current · Market01', '15.06', '$900K', 'SUI until 21 Dec 2026'],
      [2, 'NAVI', '11.01', '$33M', '—'],
      [3, 'NAVI · vSUI/USDC', '7.11', '$8.3M', 'vSUI, no set end'],
      [4, 'Scallop', '1.30', 'No limit', '—'],
    ]);
    expect(usdc.rows[0]!.split.interestAprText).toBe('11.70');
    expect(usdc.rows[0]!.split.rewardAprText).toBe('3.36');
    expect(usdc.rows[2]!.href).toBe('/apps/navi');
    // What a side market is and what backs its loans; nothing by an app's main market.
    expect(usdc.rows.map((row) => row.marketText)).toEqual(['separate market', null, 'separate market, its loans backed by vSUI, USDC', null]);
    expect(usdc.rewards).toBe(true);
    expect(usdc.growth).toBe(false);
  });

  it("names each paying reward coin and end once, leaving out the borrow side and rewards that count nothing", () => {
    const usdt = rates.coins[1]!;
    expect(rewardEndsText(rates, usdt.offers[0]!, USDT)).toBe('SUI until 21 Dec 2026');
    expect(rewardEndsText(rates, usdt.offers[1]!, USDT)).toBe('—');
    // On its last day it says so.
    expect(rewardEndsText({ ...rates, updatedAtMs: Date.UTC(2026, 11, 21, 1) }, usdt.offers[0]!, USDT)).toBe('SUI until today, 21 Dec 2026');
  });

  it('links every coin page from the coin tables on /earn', () => {
    const linked = coinTablesView(rates).flatMap((table) => table.pageHref ?? []);
    expect(linked).toEqual(coinPagesOf(rates).map((page) => `/earn/${page.slug}`));
    expect(linked.length).toBeGreaterThan(0);
  });

  it('counts a side market as its app and says so when one app has several markets', () => {
    const one = {
      ...rates,
      coins: [coin('USDC', USDC, [offer({ protocol: 'navi', totalApr: 0.05 }), offer({ protocol: 'navi-prime-7', totalApr: 0.04 })])],
    } as SiteRates;
    expect(coinTablesView(one)[0]!.summary).toBe(
      'The best deposit rate for USDC on Sui is 5.00% a year, on NAVI, with no deposit limit. Only NAVI takes USDC, in 2 markets that pay from 4.00% to 5.00% a year.',
    );
  });
});

describe('a staking token\u2019s own yield', () => {
  const HASUI = '0xbde4::hasui::HASUI';
  const view = (tokenApr: number | undefined) =>
    coinTablesView({
      updatedAtMs: Date.UTC(2026, 11, 22),
      pairs: [],
      coins: [coin('haSUI', HASUI, [offer({}), offer({ protocol: 'current' })], { kind: 'staked-sui' })],
      legs: [leg('navi', HASUI, 'haSUI', { kind: 'staked-sui', ...(tokenApr === undefined ? {} : { tokenApr }) })],
    } as unknown as SiteRates)[0]!;

  it('is said to be the price growth of the table, and not while it is unmeasured', () => {
    expect(view(0.0125).coinNotes).toEqual([
      "The price growth is haSUI's own: about 1.25% a year against SUI from staking, wherever you hold it. The app pays the rest.",
    ]);
    expect(view(undefined).coinNotes).toEqual([]);
  });
});

describe('markets of a coin without an offer', () => {
  const EEARN = '0x1::eearn::EEARN';
  const answer = (second: Partial<SiteLeg>) =>
    coinTablesView({
      updatedAtMs: Date.UTC(2026, 11, 22),
      pairs: [],
      coins: [coin('eEARN', EEARN, [offer({ tokenApr: 0.09, totalApr: 0.1 })], { kind: 'yield-dollar' })],
      legs: [leg('navi', EEARN, 'eEARN'), leg('suilend', EEARN, 'eEARN', { openLtv: 0.8, supplyApr: 0, ...second })],
    } as unknown as SiteRates)[0]!.answer;

  it('are named as taking it unpaid only when they do; a full or closed one is no such market', () => {
    expect(answer({})).toContain('As collateral, with nothing paid on it, it is also taken by Suilend.');
    expect(answer({ depositRoomUsd: 0, supplyApr: 0.05 })).toContain('Its other markets take no new deposits now.');
    expect(answer({ depositRoomUsd: 0 })).not.toContain('nothing paid on it');
  });
});
