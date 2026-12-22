import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { noteMarkets } from '../site/src/core/data/apps.ts';
import { datedText, dayText, stamp, stampIso } from '../site/src/core/data/format.ts';
import { monthText } from '../src/site/format.ts';
import type { SiteRates, SiteVault } from '../src/site/types.ts';
import { endText } from '../site/src/core/data/ends.ts';
import { allLoops, notesOf, type Note } from '../site/src/core/data/strategy.ts';
import { liveBadgeView } from '../site/src/core/views/chrome.ts';
import { notesAt, notesView } from '../site/src/core/views/loop/page.ts';
import { VAULTS_PAGE, vaultCardView, vaultWindowText } from '../site/src/core/views/vaults.ts';

const rates = JSON.parse(readFileSync(resolve(__dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;
noteMarkets(rates);

const AT = Date.UTC(2026, 11, 10, 20, 2, 25, 4);
/** A day with its year and a time in UTC, as every printed date of the rates must read. */
const DATED = /\b\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2} UTC\b/;

describe('the rates time with its year', () => {
  it('prints the day, the year and the time in UTC, the same everywhere', () => {
    expect(stamp(AT)).toBe('10 Dec 2026, 20:02 UTC');
    expect(stamp(Date.UTC(2027, 0, 1, 3, 5))).toBe('1 Jan 2027, 03:05 UTC');
    expect(stamp(Date.UTC(2026, 11, 31, 23, 59, 59))).toBe('31 Dec 2026, 23:59 UTC');
  });

  it('writes September as "Sep", which en-GB\'s own short month does not', () => {
    const at = Date.UTC(2026, 8, 5);
    expect(dayText(at)).toBe('5 Sep');
    expect(dayText(at, true)).toBe('5 Sep 2026');
    expect(monthText(at)).toBe('Sep 2026');
  });

  it('gives machines the same moment in ISO form, without milliseconds', () => {
    expect(stampIso(AT)).toBe('2026-12-10T20:02:25Z');
    expect(new Date(stampIso(AT)).getTime()).toBe(Math.floor(AT / 1000) * 1000);
  });

  it('puts a dated sentence together, at its own time or a later one', () => {
    const text = { before: 'As of ', atMs: AT, after: ', it pays.' };
    expect(datedText(text)).toBe('As of 10 Dec 2026, 20:02 UTC, it pays.');
    expect(datedText(text, Date.UTC(2026, 11, 10, 20, 3))).toBe('As of 10 Dec 2026, 20:03 UTC, it pays.');
  });

  it('dates the badge of old rates with the year', () => {
    expect(liveBadgeView(AT, AT + 12_000)).toMatchObject({ live: true, text: 'Rates updated just now', shortText: 'just now' });
    expect(liveBadgeView(AT, AT + 60_000).shortText).toBe('1 min ago');
    expect(liveBadgeView(AT, AT + 6 * 60_000 + 59_999)).toMatchObject({ live: true, shortText: '6 min ago' });
    expect(liveBadgeView(AT, AT + 7 * 60_000).live).toBe(false);
    // A clock behind the server's: never an age below nought.
    expect(liveBadgeView(AT, AT - 30_000).shortText).toBe('just now');
    expect(liveBadgeView(AT, null).text).toBe('Rates from 10 Dec 2026, 20:02 UTC');
    expect(liveBadgeView(AT, null).shortText).toBe('10 Dec 2026, 20:02 UTC');
    expect(liveBadgeView(AT, AT + 3_600_000).text).toBe('Rates from 10 Dec 2026, 20:02 UTC');
  });

  it("dates the loop notes' rates with the year, and moves them to a later time", () => {
    const loop = allLoops(rates)[0]!;
    const words = (note: Note) => (typeof note === 'string' ? note : datedText(note));
    const last = words(notesOf(loop, rates).at(-1)!);
    expect(last).toBe(`Both the earning and the borrowing rates change every few minutes. These are the rates of ${stamp(rates.updatedAtMs)}.`);
    expect(last).toMatch(DATED);
    const later = notesAt(notesView(loop, null, rates), rates.updatedAtMs + 60_000);
    expect(later.items.map(words).join('\n')).toContain(`These are the rates of ${stamp(rates.updatedAtMs + 60_000)}.`);
  });

  it('dates the end of a bonus program with the year', () => {
    expect(endText(Date.UTC(2026, 11, 13), null)).toBe('13 Dec 2026');
    expect(endText(Date.UTC(2027, 0, 2), Date.UTC(2026, 11, 10))).toBe('2 Jan 2027, in 23 days');
  });
});

describe('vault dates with the year', () => {
  it('writes a window with the year once, or twice when it spans a new year', () => {
    expect(dayText(AT, true)).toBe('10 Dec 2026');
    expect(dayText(AT)).toBe('10 Dec');
    expect(vaultWindowText(Date.UTC(2026, 10, 10), AT)).toBe('from 10 Nov to 10 Dec 2026');
    expect(vaultWindowText(Date.UTC(2026, 11, 28), Date.UTC(2027, 0, 27))).toBe('from 28 Dec 2026 to 27 Jan 2027');
  });

  it('prints the window and the day the price last moved with the year on a card', () => {
    const base = rates.vaults![0]!;
    const vault: SiteVault = { ...base, apr: 0.0964, aprFromMs: Date.UTC(2026, 10, 10), aprToMs: AT, priceUpdatedAtMs: Date.UTC(2026, 11, 1) };
    const card = vaultCardView(vault, AT);
    expect(card.windowText).toBe(' from 10 Nov to 10 Dec 2026');
    expect(card.yieldText).toBe('a year: how much the share price grew from 10 Nov to 10 Dec 2026. Past growth, not a promise.');
    expect(card.priceMovedText).toBe('1 Dec 2026');
    expect(card.facts.find((fact) => fact.key === 'priceMoved')!.text).toBe('1 Dec 2026 · not moved for 9 days');
  });

  it("states an exit fee to the hundredth: Ember's on every withdrawal, NAVI's on what is not free now", () => {
    const base = rates.vaults![0]!;
    const withdrawals = (vault: SiteVault) => vaultCardView(vault, AT).facts.find((fact) => fact.key === 'withdrawals')!.text;
    expect(withdrawals({ ...base, provider: 'ember', exit: { freeUsd: 0, fee: 0.0005 } })).toContain('a 0.05% fee on every withdrawal');
    expect(withdrawals({ ...base, provider: 'navi', exit: { freeUsd: 0, fee: 0.02 } })).toContain('a 2% fee on withdrawals now');
    expect(withdrawals({ ...base, provider: 'navi', exit: { freeUsd: 340_000, fee: 0.02 } })).toContain('a 2% fee above that');
    // NAVI USDC Prime: whether the fee was paid of late, only while there is one.
    const prime = { ...base, provider: 'navi', id: '0x908c978d1a007aec4bcdc8233a0273de27ab059b9e6611bdad083457abb7f062' } as const;
    expect(withdrawals({ ...prime, exit: { freeUsd: 0, fee: 0.02 } })).toMatch(/fee on withdrawals now · no withdrawal from 23 Nov to 22 Dec 2026 paid it.*daily or weekly schedule/);
    expect(withdrawals({ ...prime, exit: null })).not.toContain('paid it');
    expect(withdrawals({ ...base, provider: 'ember', exit: { freeUsd: 0, fee: 0.00004 } })).toContain('a <0.01% fee on every withdrawal');
  });

  it("says of Ember, whose fees are not read, that they are out of the share price, and nothing where nothing is known", () => {
    const base = rates.vaults![0]!;
    const fee = (over: Partial<SiteVault>) => vaultCardView({ ...base, performanceFee: null, ...over }, AT).facts.find((fact) => fact.key === 'fee' || fact.key === 'managerFees');
    expect(fee({ provider: 'ember' })).toMatchObject({ label: 'Manager fees', text: 'Already out of the share price', numeric: false });
    expect(fee({ provider: 'haedal', performanceFee: 0.1 })).toMatchObject({ label: 'Fee on earnings', text: '10%, already out of the yield', numeric: true });
    expect(fee({ provider: 'bucket' })).toBeUndefined();
  });

  it('lets search engines list the vaults page now that its dates carry the year', () => {
    expect(VAULTS_PAGE.index).toBe(true);
  });
});
