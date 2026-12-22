/// <reference types="vite/client" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { noteMarkets } from '../site/src/core/data/apps.ts';
import type { SiteRates } from '../src/site/types.ts';
import { finderAt, finderOffersView, finderView } from '../site/src/core/views/earn/finder.ts';
import { stillDaysKey, vaultGroups } from '../site/src/core/views/vaults.ts';
import { slideSeen } from '../site/src/motion/flip.ts';

/**
 * The minute's refresh stays cheap: what prints the rates' time is rewritten apart from the
 * figures, the vault cards' clock moves only with a day count, a reorder animates only rows in
 * view, and the apps' profiles are fetched again only when the file is not the build's.
 */

const ratesText = readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8');
const fresh = (): SiteRates => JSON.parse(ratesText) as SiteRates;
const DAY_MS = 86_400_000;

describe('the finder at a new time', () => {
  it('rewrites only the words that print the time', () => {
    const rates = fresh();
    noteMarkets(rates);
    const view = finderView(rates, null, '1000')!;
    expect(view).not.toBeNull();
    expect(finderAt(view, rates.updatedAtMs)).toBe(view);

    const later = rates.updatedAtMs + 60_000;
    const moved = finderAt(view, later);
    expect(moved).toEqual(finderView({ ...rates, updatedAtMs: later }, null, '1000'));
    expect(moved.asOfText).not.toBe(view.asOfText);
    expect(moved.note.endsWith(moved.asOfText)).toBe(true);
    // The figures are the same objects: nothing that draws them has to change.
    expect(moved.offers).toBe(view.offers);
    expect(moved.split).toBe(view.split);
    expect(moved.earnings).toBe(view.earnings);
  });

  it('gives the rate history the finder coin and its offers at the small-deposit rates, whatever the amount', () => {
    const rates = fresh();
    noteMarkets(rates);
    for (const symbol of [null, 'USDC', 'SUI', 'no-such-coin']) {
      const view = finderView(rates, symbol, '')!;
      const offers = finderOffersView(rates, symbol)!;
      expect(offers.symbol).toBe(view.symbol);
      expect(offers.offers).toEqual(view.offers);
    }
  });
});

describe('the vault cards clock', () => {
  it('changes its key only when a vault crosses into another whole day since its price moved', () => {
    const rates = fresh();
    const vault = (rates.vaults ?? []).find((candidate) => candidate.priceUpdatedAtMs !== null);
    expect(vault).toBeDefined();
    const movedAt = vault!.priceUpdatedAtMs!;
    const only = { ...rates, vaults: [vault!] };
    const start = movedAt + 3 * DAY_MS + 1_000;
    expect(stillDaysKey(only, start)).toBe(stillDaysKey(only, start + 60_000));
    expect(stillDaysKey(only, start)).not.toBe(stillDaysKey(only, movedAt + 4 * DAY_MS));
    // Same key, same cards: the clock may stand still between day changes.
    expect(vaultGroups(only, start)).toEqual(vaultGroups(only, start + 60_000));
  });

  it('counts every vault of the rates, and a price that never moved as such', () => {
    const rates = fresh();
    const vaults = rates.vaults ?? [];
    expect(stillDaysKey(rates, rates.updatedAtMs).split(',')).toHaveLength(Math.max(1, vaults.length));
    const never = { ...rates, vaults: vaults.slice(0, 1).map((vault) => ({ ...vault, priceUpdatedAtMs: null })) };
    expect(stillDaysKey(never, 0)).toBe(stillDaysKey(never, 100 * DAY_MS));
  });
});

describe('slides worth drawing', () => {
  const view = 900;
  it('draws a slide that starts, ends or passes in the window', () => {
    expect(slideSeen(100, 300, 40, view)).toBe(true);
    expect(slideSeen(-500, 100, 40, view)).toBe(true);
    expect(slideSeen(800, 2_000, 40, view)).toBe(true);
    expect(slideSeen(-2_000, 3_000, 40, view)).toBe(true);
    expect(slideSeen(-30, -30, 40, view)).toBe(true);
  });

  it('skips a slide that stays above or below the window', () => {
    expect(slideSeen(1_200, 4_000, 40, view)).toBe(false);
    expect(slideSeen(4_000, 900, 40, view)).toBe(false);
    expect(slideSeen(-3_000, -40, 40, view)).toBe(false);
    expect(slideSeen(-80, -300, 40, view)).toBe(false);
  });
});
