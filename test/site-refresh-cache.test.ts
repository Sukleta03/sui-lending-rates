/// <reference types="vite/client" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { noteMarkets } from '../site/src/core/data/apps.ts';
import { dataOf } from '../site/src/core/data/same-data.ts';
import { publishRates } from '../site/src/core/data/store.ts';
import type { SiteHistory, SiteRates } from '../src/site/types.ts';
import { GROUPS, loopsOf, shownGroups } from '../site/src/core/data/strategy.ts';
import { groupBlocksView } from '../site/src/core/views/home/view.ts';
import { INITIAL_LOOP_TABLE_STATE, loopCountText, loopRow, loopTableView } from '../site/src/core/views/loop-table.ts';
import { familyLeads, familySeries, familySeriesOf, tickerFamilies } from '../site/src/lib/edition.ts';

/**
 * The minute's refresh: the loops are worked out once per rates file and shared by every island,
 * and a file whose data did not change (only its time) reuses the work of the one before.
 */

const text = readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8');
const fresh = (): SiteRates => JSON.parse(text) as SiteRates;
const history = JSON.parse(readFileSync(resolve(__dirname, '../site/public/history.json'), 'utf8')) as SiteHistory;
const stable = GROUPS.find((group) => group.id === 'stable')!;

describe('loops worked out once per rates file', () => {
  it('returns the same loops for the same rates, and shares them with the family summaries', () => {
    const rates = fresh();
    noteMarkets(rates);
    const loops = loopsOf(stable, rates);
    expect(loops.length).toBeGreaterThan(0);
    expect(loopsOf(stable, rates)).toBe(loops);
    const shown = shownGroups(rates);
    expect(shownGroups(rates)).toBe(shown);
    expect(shown.find((summary) => summary.group.id === 'stable')?.loops).toBe(loops);
  });

  it('works out a separate copy of the same file read again', () => {
    const a = fresh();
    const b = fresh();
    expect(loopsOf(stable, b)).not.toBe(loopsOf(stable, a));
    expect(loopsOf(stable, b).map((loop) => loop.id)).toEqual(loopsOf(stable, a).map((loop) => loop.id));
  });

  it('keeps the shared loops in their order when the table sorts by another column', () => {
    const rates = fresh();
    const order = loopsOf(stable, rates).map((loop) => loop.id);
    loopTableView(rates, 'stable', { ...INITIAL_LOOP_TABLE_STATE, sort: 'leverage' });
    loopTableView(rates, 'stable', { ...INITIAL_LOOP_TABLE_STATE, sort: 'health', scope: 'one' });
    expect(loopsOf(stable, rates).map((loop) => loop.id)).toEqual(order);
  });

  it('builds each row once per rates file', () => {
    const rates = fresh();
    const [loop] = loopsOf(stable, rates);
    expect(loopRow(loop!, rates)).toBe(loopRow(loop!, rates));
    const table = loopTableView(rates, 'stable', INITIAL_LOOP_TABLE_STATE);
    expect(table.rows[0]).toBe(loopRow(loop!, rates));
  });
});

describe('a refresh that changes only the time', () => {
  it('reuses the loops of the file before; a change of any rate does not', () => {
    const first = fresh();
    publishRates(first);
    expect(dataOf(first)).toBe(first);
    const loops = loopsOf(stable, first);

    const later = { ...fresh(), updatedAtMs: first.updatedAtMs + 60_000 };
    publishRates(later);
    expect(dataOf(later)).toBe(first);
    expect(loopsOf(stable, later)).toBe(loops);
    expect(shownGroups(later)).toBe(shownGroups(first));
    expect(tickerFamilies(later)[0]!.rows[0]).toBe(tickerFamilies(first)[0]!.rows[0]);

    const moved = { ...fresh(), updatedAtMs: first.updatedAtMs + 120_000 };
    moved.legs = moved.legs.map((leg) => ({ ...leg, borrowApr: leg.borrowApr * 1.01 }));
    publishRates(moved);
    expect(dataOf(moved)).toBe(moved);
    expect(loopsOf(stable, moved)).not.toBe(loops);

    // Back to the old figures in a newer file: new data again, compared with the file just before.
    const again = { ...fresh(), updatedAtMs: first.updatedAtMs + 180_000 };
    publishRates(again);
    expect(dataOf(again)).toBe(again);
  });

  it('ignores a file older than the one the page has', () => {
    const now = { ...fresh(), updatedAtMs: Date.now() + 10_000_000 };
    publishRates(now);
    const old = { ...fresh(), updatedAtMs: now.updatedAtMs - 60_000 };
    publishRates(old);
    expect(dataOf(old)).toBe(old);
    const same = { ...fresh(), updatedAtMs: now.updatedAtMs + 60_000 };
    publishRates(same);
    expect(dataOf(same)).toBe(dataOf(now));
  });
});

describe('the family head and the series', () => {
  it('counts every loop of the family, as the table does before any filter', () => {
    const rates = fresh();
    expect(loopCountText(loopsOf(stable, rates).length)).toBe(loopTableView(rates, 'stable', INITIAL_LOOP_TABLE_STATE).countText);
    expect(loopCountText(1)).toBe('1 loop');
    expect(loopCountText(0)).toBe('0 loops');
  });

  it('agrees with the block count of the family', () => {
    const rates = fresh();
    const block = groupBlocksView(rates, { current: 'stable', compact: true }).blocks.find((candidate) => candidate.current);
    expect(block?.loopCountText).toBe(loopCountText(loopsOf(stable, rates).length));
  });

  it('works out one family series alone, the same as among all of them', () => {
    const rates = fresh();
    const all = familySeries(rates, history);
    for (const id of familyLeads(rates).keys()) {
      expect(familySeriesOf(rates, history, id)).toEqual(all[id]);
      expect(familySeriesOf(rates, history, id)).toBe(familySeriesOf(rates, history, id));
    }
    expect(familySeriesOf(rates, history, 'nothing' as never)).toBeNull();
  });
});
