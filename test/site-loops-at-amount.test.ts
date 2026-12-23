import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { netAprOf, strategiesFor } from '../src/site/loops.ts';
import { closeSwapCostOf } from '../src/site/swap-costs.ts';
import type { SiteRates } from '../src/site/types.ts';
import { noteMarkets } from '../site/src/core/data/apps.ts';
import { startingAmount } from '../site/src/core/data/coins.ts';
import { loopsOf, plainOf, strategyAt } from '../site/src/core/data/strategy.ts';
import { aprLabel, groupById, INITIAL_LOOP_TABLE_STATE, loopTableView, tableFinePrint } from '../site/src/core/views/loop-table.ts';

/** A family's table takes an amount: every row's rate is the one that much money gets, and the rows are sorted by it. */

const rates = JSON.parse(readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;
noteMarkets(rates);
const loops = loopsOf(groupById('stable')!, rates);
const at = (amountUsd: number) => loopTableView(rates, 'stable', { ...INITIAL_LOOP_TABLE_STATE, amountUsd });

describe('the loops at an amount', () => {
  it('lists no loop that does not take $1,000, whatever stops it', () => {
    const usdt = rates.legs.find((leg) => leg.protocol === 'scallop' && leg.symbol === 'USDT')!;
    const full = { ...rates, legs: rates.legs.map((leg) => (leg === usdt ? { ...leg, borrowRoomUsd: 1_500 } : leg)), pairs: rates.pairs.map((pair) => (pair.protocol === 'scallop' ? { ...pair, borrowRoomUsd: 1_500 } : pair)) };
    expect(loops.some((loop) => loop.id === 'loop:scallop.USDC:scallop.USDT')).toBe(true);
    const left = loopsOf(groupById('stable')!, full);
    expect(left.some((loop) => loop.id === 'loop:scallop.USDC:scallop.USDT')).toBe(false);
    expect(left.every((loop) => loop.maxSizeUsd === null || loop.maxSizeUsd >= 1_000)).toBe(true);
  });

  it('works out the rate alone to the same figure as the whole strategy, at any size', () => {
    const starts = [...new Set(rates.legs.map((leg) => leg.coinType))];
    const all = starts.flatMap((coinType) => strategiesFor(coinType, rates, 1, { everyPair: true }));
    expect(new Set(all.map((strategy) => strategy.kind))).toEqual(new Set(['deposit', 'loop', 'relay', 'cross-loop']));
    for (const { id } of all) for (const usd of [0, 1_000, 250_000]) expect(netAprOf(id, rates, 1, usd)).toBe(strategyAt(id, rates, 1, usd)!.netApr);
  });

  it('opens the calculator with an amount no larger than the one asked for', () => {
    expect(startingAmount(1.068)).toBe('930');
    expect(startingAmount(1.0004)).toBe('1000');
    expect(startingAmount(0.9997)).toBe('1000');
    expect(startingAmount(0.99977, 14_800, 5)).toBe('14803');
    expect(startingAmount(1, 50_000, 5)).toBe('50000');
  });

  it('starts at $1,000, the rate the loops are listed at', () => {
    const { rows, sortColumns } = loopTableView(rates, 'stable', INITIAL_LOOP_TABLE_STATE);
    expect(sortColumns[0]!.label).toBe('APR at $1K');
    for (const row of rows) expect(row.apr).toBeCloseTo(strategyAt(row.id, rates, 1, 1_000)!.netApr, 12);
  });

  it('works out rates, deposits and the order for the amount', () => {
    const { rows, sortColumns } = at(50_000);
    expect(sortColumns[0]!.label).toBe('APR at $50K');
    expect(rows).toHaveLength(loops.length);
    for (const row of rows) {
      const loop = strategyAt(row.id, rates, 1, 50_000)!;
      expect(row.apr).toBeCloseTo(loop.netApr, 12);
      expect(row.plainApr).toBeCloseTo(plainOf(loop, rates), 12);
    }
    const shown = rows.filter((row) => row.fits).map((row) => row.apr);
    expect(shown).toEqual([...shown].sort((a, b) => b - a));
    // The order is another one than at $1,000.
    expect(rows.map((row) => row.id)).not.toEqual(at(1_000).rows.map((row) => row.id));
  });

  it('puts loops that do not take the amount last, without a rate', () => {
    const { rows } = at(1_000_000);
    const first = rows.findIndex((row) => !row.fits);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(rows.slice(first).every((row) => !row.fits)).toBe(true);
    for (const row of rows.slice(first)) expect(row.maxSizeUsd!).toBeLessThan(1_000_000);
  });

  it('leaves out a loop a deposit beats early once a pool or a swap back takes no more', () => {
    for (const amountUsd of [15_000, 50_000, 1_000_000]) {
      for (const row of at(amountUsd).rows) {
        const loop = loops.find((one) => one.id === row.id)!;
        const hard = Math.min(loop.roomLimitUsd ?? Infinity, loop.swapLimitUsd ?? Infinity, loop.exit?.usd ?? Infinity);
        expect(row.fits).toBe(amountUsd <= hard);
        if (row.fits) expect(closeSwapCostOf(strategyAt(row.id, rates, 1, amountUsd)!, rates).overLimit).toBe(false);
      }
    }
  });

  it("carries the amount to the loop's page, in coins, only when it is not the usual one", () => {
    expect(at(1_000).rows.every((row) => !row.href.includes('?'))).toBe(true);
    for (const row of at(50_000).rows) expect(row.href).toMatch(/^\/loop\/[^?]+\?d=\d+(\.\d+)?$/);
  });

  it('names the amount', () => {
    expect(aprLabel(1_000_000)).toBe('APR at $1M');
    expect(aprLabel(1_500)).toBe('APR at $1.5K');
    expect(tableFinePrint(50_000)).toContain('for $50,000 of your own money');
  });
});
