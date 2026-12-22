import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { noteMarkets } from '../site/src/core/data/apps.ts';
import type { SiteRates } from '../src/site/types.ts';
import { allLoops, hrefOfLoop } from '../site/src/core/data/strategy.ts';
import { coinLoopsOf, coinPagesOf, coinPageView, coinTablesView, COIN_PAGE_LOOPS } from '../site/src/core/views/earn/coin-pages.ts';
import { FINDER_ANCHOR } from '../site/src/core/views/earn/copy.ts';
import { coinOffersView } from '../site/src/core/views/earn/finder.ts';

// The rates the site is built from: the invariants below hold whatever the figures are.
const rates = JSON.parse(readFileSync(new URL('../site/public/rates.json', import.meta.url), 'utf8')) as SiteRates;
noteMarkets(rates);

describe('coin pages over the built rates', () => {
  it('gives each page an address of its own and every coin with two offers a page', () => {
    const pages = coinPagesOf(rates);
    expect(new Set(pages.map((page) => page.slug)).size).toBe(pages.length);
    expect(pages.length).toBe(rates.coins.filter((coin) => coin.offers.length >= 2).length);
    for (const page of pages) expect(page.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("prints every page's coin among the tables of /earn, so the way back always lands", () => {
    const anchors = new Set(coinTablesView(rates).map((table) => table.slug));
    for (const page of coinPagesOf(rates)) {
      expect(anchors.has(page.slug)).toBe(true);
      expect(coinPageView(rates, page.slug)?.backHref).toBe(`/earn#${page.slug}`);
      expect(coinPageView(rates, page.slug)?.finderHref).toBe(`/earn?coin=${page.symbol}#${FINDER_ANCHOR}`);
    }
  });

  it('links to at most three loops that start from the coin and pay, best first, each with a page', () => {
    const pages = new Set(allLoops(rates).map((loop) => hrefOfLoop(loop, rates)));
    for (const coin of rates.coins.filter((candidate) => candidate.offers.length >= 2)) {
      const links = coinLoopsOf(rates, coin.coinType);
      expect(links.length).toBeLessThanOrEqual(COIN_PAGE_LOOPS);
      const aprs = links.map((link) => Number(link.aprText));
      expect([...aprs].sort((a, b) => b - a)).toEqual(aprs);
      for (const link of links) {
        expect(pages.has(link.href)).toBe(true);
        expect(Number(link.aprText)).toBeGreaterThan(0);
        expect(link.text).toMatch(/^\d+\.\d\d% a year at ×\d+\.\d leverage$/);
      }
    }
  });

  it("pins the history chart to the page's coin rather than the finder's", () => {
    const last = rates.coins.filter((coin) => coin.offers.length >= 2).at(-1)!;
    expect(coinOffersView(rates, last.symbol)?.symbol).toBe(last.symbol);
    expect(coinOffersView(rates, 'NO-SUCH-COIN')).toBeNull();
  });
});
