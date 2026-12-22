import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SiteRates } from '../src/site/types.ts';
import { bestDeposits, rateBoardView, rateCardsView } from '../site/src/core/views/earn/cards.ts';
import { coinTablesView } from '../site/src/core/views/earn/coin-pages.ts';
import { RATE_BOARD } from '../site/src/core/views/earn/copy.ts';

/** The rate board at the head of /earn: the largest coins by coin only, the best of them marked once. */

const rates = JSON.parse(readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;

const byRate = (cards: ReturnType<typeof rateCardsView>) => [...cards].sort((a, b) => b.apr - a.apr);

describe('the rate board', () => {
  const rows = rateBoardView(rates);

  it('shows the rate cards’ coins with their best rates, the highest first', () => {
    const cards = byRate(rateCardsView(rates));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((row) => row.symbol)).toEqual(cards.map((card) => card.symbol));
    expect(rows.map((row) => row.rateText)).toEqual(cards.map((card) => `${card.aprText}%`));
  });

  it('links every coin: to its page, or else to its table further down /earn', () => {
    const cards = byRate(rateCardsView(rates));
    const tables = new Set(coinTablesView(rates).map((table) => table.slug));
    rows.forEach((row, i) => {
      const page = cards[i]!.coinHref;
      if (page !== null) expect(row.href).toBe(page);
      else expect(tables.has(row.href.replace(/^#/, '')), row.symbol).toBe(true);
    });
    // The local rates file has a coin one app offers among the largest (PPLUS).
    expect(rows.some((row) => row.href.startsWith('#'))).toBe(true);
  });

  it('marks exactly one row, the deposit the dated sentence names first', () => {
    const marked = rows.filter((row) => row.best);
    expect(marked).toHaveLength(1);
    expect(marked[0]!.symbol).toBe(bestDeposits(rates, 'USDC')!.best.symbol);
  });

  it('marks only the first of equal best rates', () => {
    const cards = rateCardsView(rates);
    expect(cards.length).toBeGreaterThan(2);
    // The second and third coins pay the same, higher than any: they head the board, and it marks the first of them.
    const tied: SiteRates = structuredClone(rates);
    for (const symbol of [cards[1]!.symbol, cards[2]!.symbol]) tied.coins.find((coin) => coin.symbol === symbol)!.offers[0]!.totalApr = 9;
    expect(rateBoardView(tied).map((row) => row.best)).toEqual(cards.map((_, i) => i === 0));
    expect(rateBoardView(tied)[0]!.symbol).toBe(cards[1]!.symbol);
  });

  it('names no app, so the drawing holds however many there are', () => {
    const apps = rateCardsView(rates).map((card) => card.appName);
    for (const text of [RATE_BOARD.title, RATE_BOARD.empty, ...rows.map((row) => `${row.symbol} ${row.rateText}`)]) {
      for (const app of apps) expect(text).not.toContain(app);
    }
  });

  it('has no rows when no coin has an offer', () => {
    expect(rateBoardView({ ...rates, coins: [] } as SiteRates)).toEqual([]);
  });
});
