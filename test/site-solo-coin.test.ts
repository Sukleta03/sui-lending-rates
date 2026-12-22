import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { noteMarkets } from '../site/src/core/data/apps.ts';
import { datedText, percent } from '../site/src/core/data/format.ts';
import { allLoops, loopsOf, soloCoinOf } from '../site/src/core/data/strategy.ts';
import { groupBlocksView } from '../site/src/core/views/home/view.ts';
import { hasLoopPartner } from '../src/site/loops.ts';
import { groupAsOf, groupById, groupPageView, INITIAL_LOOP_TABLE_STATE, loopTableView } from '../site/src/core/views/loop-table.ts';
import { soloSeries } from '../site/src/lib/edition.ts';
import type { SiteHistory, SiteRates } from '../src/site/types.ts';

/** Families of one coin (WAL, ether): no loop is possible, so their pages and the home page show the plain deposit. */

const rates = JSON.parse(readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;
noteMarkets(rates);
const wal = groupById('wal')!;
const best = rates.coins.find((coin) => coin.symbol === 'WAL')!.offers[0]!;

describe('a family of one coin', () => {
  it('has its best plain deposit and no loop', () => {
    expect(loopsOf(wal, rates)).toEqual([]);
    expect(soloCoinOf(wal, rates)).toMatchObject({ symbol: 'WAL', apr: best.totalApr, aprText: percent(best.totalApr), href: '/earn/wal' });
    expect(soloCoinOf(groupById('stable')!, rates)).toBeNull();
  });

  it('says on its page why there is no loop and where to go instead, and does not ask to come back later', () => {
    const view = loopTableView(rates, 'wal', INITIAL_LOOP_TABLE_STATE);
    expect(view.empty).toBe(true);
    expect(view.emptyText).toMatch(/^A loop needs two coins of one price, and WAL is the only one/);
    expect(view.emptyText).not.toContain('check back later');
    expect(view.emptyLink).toEqual({ text: 'WAL deposit rates', href: '/earn/wal' });
    expect(datedText(groupAsOf(wal, rates))).toContain(`The best plain WAL deposit pays ${percent(best.totalApr)}% a year, on `);
  });

  it('is told so however little its deposit pays', () => {
    const poor = structuredClone(rates);
    for (const offer of poor.coins.find((coin) => coin.symbol === 'ETH')!.offers) offer.totalApr = 0.0002;
    expect(loopTableView(poor, 'eth', INITIAL_LOOP_TABLE_STATE).emptyText).toMatch(/^A loop needs two coins of one price, and ETH is /);
    expect(datedText(groupAsOf(groupById('eth')!, poor))).toContain('there is no ether loop on Sui. The best plain ETH deposit pays 0.02% a year');
    expect(groupPageView('eth', poor).tableHeading).toBe('Why there are no Ether loops');
  });

  it('is told apart on the coin pages from a coin whose loops only pay nothing now', () => {
    const typeOf = (symbol: string) => rates.legs.find((leg) => leg.symbol === symbol)!.coinType;
    expect(['WAL', 'ETH', 'DEEP', 'USDC', 'SUI'].map((symbol) => hasLoopPartner(typeOf(symbol), rates))).toEqual([false, false, false, true, true]);
    for (const loop of allLoops(rates)) for (const held of loop.holdings) expect(hasLoopPartner(held.coinType, rates)).toBe(true);
  });

  it('stands on the home page only while its deposit is worth a block', () => {
    expect(groupBlocksView(rates).solos.map((solo) => solo.id)).toEqual(['wal']);
    const poor = structuredClone(rates);
    for (const offer of poor.coins.find((coin) => coin.symbol === 'WAL')!.offers) offer.totalApr = 0.005;
    expect(groupBlocksView(poor).solos).toEqual([]);
    expect(groupBlocksView({ ...rates, coins: [], legs: [] }).solos).toEqual([]);
  });

  it('has the daily record of the deposit behind its figure for the home page chart', () => {
    const history = JSON.parse(readFileSync(resolve(__dirname, '../site/public/history.json'), 'utf8')) as SiteHistory;
    const [solo] = groupBlocksView(rates).solos;
    const { loopId, points } = soloSeries(rates, history).wal!;
    expect(loopId).toBe(`deposit:${solo!.protocol}.WAL`);
    expect(points.length).toBeGreaterThan(60);
    expect(points.at(-1)![0]).toBe(history.days.at(-1)!.atMs);
    expect(solo!.apps.length).toBeGreaterThan(0);
    expect(soloSeries(rates, history)).not.toHaveProperty('stable');
  });

  it('prints no minus before a zero', () => {
    expect([percent(-0.00001), percent(-0.0001), percent(0)]).toEqual(['0.00', '-0.01', '0.00']);
  });
});
