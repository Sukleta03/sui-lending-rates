import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appOf, homeOf, noteMarkets } from '../site/src/core/data/apps.ts';
import { datedText } from '../site/src/core/data/format.ts';
import type { Strategy } from '../src/site/loops.ts';
import type { SiteRates } from '../src/site/types.ts';
import { allLoops, costText, GROUPS, notesOf, spansTwoApps, summarize, tagOf } from '../site/src/core/data/strategy.ts';
import { groupPageView, INITIAL_LOOP_TABLE_STATE, loopTableView } from '../site/src/core/views/loop-table.ts';

const rates = JSON.parse(readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;
noteMarkets(rates);

// Side markets as the rates name them, so the rules do not depend on what today's file holds.
const sides: SiteRates = {
  ...rates,
  markets: {
    ...rates.markets,
    'test-navi-side': { app: 'navi', name: 'NAVI Test' },
  } as NonNullable<SiteRates['markets']>,
};
noteMarkets(sides);

function crossLoop(protocols: string[]): Strategy {
  return { kind: 'cross-loop', protocols } as unknown as Strategy;
}

describe('a side market counts as its app', () => {
  it('tells a loop across two markets of one app from a loop across two apps', () => {
    expect(spansTwoApps(crossLoop(['navi', 'test-navi-side']))).toBe(false);
    expect(tagOf(crossLoop(['navi', 'test-navi-side']))).toBe('Loop across two markets of NAVI');
    expect(tagOf(crossLoop(['test-navi-side', 'navi']))).toBe('Loop across two markets of NAVI');
    expect(spansTwoApps(crossLoop(['navi', 'suilend']))).toBe(true);
    expect(tagOf(crossLoop(['navi', 'suilend']))).toBe('Loop across two apps');
    expect(tagOf(crossLoop(['test-navi-side', 'suilend']))).toBe('Loop across two apps');
  });

  it('counts the apps of a family by app, not by market', () => {
    for (const group of GROUPS) {
      const summary = summarize(group, rates);
      const homes = new Set(summary.loops.flatMap((loop) => loop.protocols.map(homeOf)));
      expect(summary.apps.length).toBe(homes.size);
      for (const app of summary.apps) expect(homeOf(app)).toBe(app);
    }
  });

  it('keeps a same-app loop under "One app" and only true two-app loops under "Two apps"', () => {
    for (const group of GROUPS) {
      const one = loopTableView(rates, group.id, { ...INITIAL_LOOP_TABLE_STATE, scope: 'one' }).rows;
      const two = loopTableView(rates, group.id, { ...INITIAL_LOOP_TABLE_STATE, scope: 'two' }).rows;
      const all = loopTableView(rates, group.id, INITIAL_LOOP_TABLE_STATE).rows;
      expect(one.length + two.length).toBe(all.length);
      for (const row of two) expect(new Set(row.apps.map((app) => homeOf(app.protocol))).size).toBe(2);
      for (const row of one) expect(new Set(row.apps.map((app) => homeOf(app.protocol))).size).toBe(1);
      for (const row of two.filter((candidate) => candidate.id.startsWith('cross-loop:'))) expect(row.tag).toBe('Loop across two apps');
      for (const row of one.filter((candidate) => candidate.id.startsWith('cross-loop:'))) expect(row.tag).toMatch(/^Loop across two markets of /);
      // Rows keep the markets' own names.
      for (const row of all) for (const app of row.apps) expect(app.name).toBe(appOf(app.protocol).name);
    }
  });
});

describe('group page copy', () => {
  it('says what each loop pays, with the searched word "looping"', () => {
    for (const group of GROUPS) expect(groupPageView(group.id, rates).description).toMatch(/^[A-Za-z]+ looping on Sui, every lending app: the most each loop pays/);
  });

  it('invites to open a loop only when there is one', () => {
    const empty: SiteRates = { ...rates, legs: [] };
    for (const group of GROUPS) {
      const view = groupPageView(group.id, empty);
      expect(view.lead).toBe(group.blurb);
      expect(view.index).toBe(false);
    }
    const stable = GROUPS.find((group) => group.id === 'stable')!;
    const full = groupPageView('stable', rates);
    if (full.index) expect(full.lead).toBe(`${stable.blurb} Open a loop to see how it works and try a lower leverage.`);
  });

  it('says on the bitcoin page that each wrapper can fail alone', () => {
    const bitcoin = groupPageView('btc', rates);
    expect(bitcoin.index).toBe(true);
    expect(bitcoin.lead).toContain('Each bitcoin wrapper rests on its own custodian or bridge.');
  });
});

describe('one-off costs', () => {
  it('prints a cost that rounds to 0.00 as under 0.01%', () => {
    expect(costText(0)).toBe('under 0.01%');
    expect(costText(0.00004)).toBe('under 0.01%');
    expect(costText(0.00006)).toBe('0.01%');
    expect(costText(0.0012)).toBe('0.12%');
  });

  it('never tells a loop opens for 0.00%', () => {
    for (const loop of allLoops(rates)) {
      for (const note of notesOf(loop, rates)) expect(typeof note === 'string' ? note : datedText(note)).not.toMatch(/costs 0\.00%/);
    }
  });
});
