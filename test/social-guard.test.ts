import { describe, expect, it } from 'vitest';
import { allowedFigures, bodyLimit, figuresIn, footerOf, movedFacts, normalNumber, numbersIn, problemsOf, X_LIMIT, xLength } from '../src/social/guard.ts';
import type { Fact } from '../src/social/types.ts';

const facts: Fact[] = [
  { label: 'Rates as of', value: '12 Dec 2026, 21:20 UTC', amount: null, unit: 'text' },
  { label: 'USDC on NAVI', value: '11.03%', amount: 0.1103, unit: 'percent' },
  { label: 'Best loop', value: '58.60%', amount: 0.586, unit: 'percent' },
  { label: 'Highest leverage', value: '×12.7', amount: 12.7, unit: 'times' },
];
const footer = footerOf('suiaprcompass.com', '/earn');

describe('the post guard', () => {
  it('compares figures however they are written', () => {
    expect(normalNumber('58.60')).toBe('58.6');
    expect(normalNumber('15.0')).toBe('15');
    expect(normalNumber('1,250.50')).toBe('1250.5');
    expect(numbersIn('USDC pays 11.03% on suiaprcompass.com/earn, ×12.7')).toEqual(['11.03', '12.7']);
    expect(figuresIn('11.03% at ×12.7 or 12.7x, $6.2M in 2026')).toEqual(['%:11.03', '×:12.7', '×:12.7', '$:6.2M', '#:2026']);
    expect(allowedFigures(facts).has('%:58.6')).toBe(true);
    expect(allowedFigures(facts).has('%:20')).toBe(false);
  });

  it('passes a post whose figures are all in the facts', () => {
    expect(problemsOf('USDC on NAVI pays 11.03% now; the best loop shows 58.6% at ×12.7.', facts, footer, null)).toEqual([]);
  });

  it('refuses a figure that is not in the facts, even a rounded one', () => {
    expect(problemsOf('USDC on NAVI pays 11% now.', facts, footer, null)[0]).toContain('figures not in the data: 11');
    expect(problemsOf('Up 3 times this week: 11.03%.', facts, footer, null)[0]).toContain('figures not in the data: 3 ');
  });

  it("refuses a rate or leverage made of a date's or a label's number", () => {
    // 20 and 12 are in "12 Dec 2026, 21:20 UTC": as a rate or a leverage they are made up.
    expect(problemsOf('USDT pays 20% now.', facts, footer, null)[0]).toContain('20%');
    expect(problemsOf('Loops reach ×12 now.', facts, footer, null)[0]).toContain('×12');
    expect(problemsOf('As of 12 Dec 2026, 21:20 UTC: 11.03%.', facts, footer, null)).toEqual([]);
    expect(problemsOf('Rates doubled to 11.03%.', facts, footer, null)[0]).toContain('doubled');
    // Units in words, signs, leading dots and ranks are checked like their symbols.
    for (const made of ['USDC pays 20 percent.', 'USDC pays 20pct.', 'Deposits top 10 USD.', 'USDC pays -11.03%.', 'USDC pays .5%.', 'USDC is 2nd of 10.', 'USDC pays twenty percent.']) {
      expect(problemsOf(made, facts, footer, null), made).not.toEqual([]);
    }
    expect(problemsOf('USDC on NAVI pays 11.03 percent.', facts, footer, null)).toEqual([]);
  });

  it('refuses selling, promises, predictions and mentions', () => {
    const problems = (body: string) => problemsOf(body, facts, footer, null);
    expect(problems('Buy USDC now at 11.03%')).not.toEqual([]);
    expect(problems('A guaranteed 11.03%')).not.toEqual([]);
    expect(problems('Rates will rise: 11.03%')).not.toEqual([]);
    expect(problems('You should look at 11.03%')).not.toEqual([]);
    expect(problems('Thanks @navi_protocol for 11.03%')).not.toEqual([]);
    expect(problems('11.03% #Sui #DeFi')).toContain('more than one hashtag');
    expect(problems('11.03% at suiaprcompass.com')).toContain('a link in the body (the footer adds the link)');
    expect(problems('11.03%, more at t.me/suiyield')).toContain('a link in the body (the footer adds the link)');
    expect(problems('Deposit now before it is gone: 11.03%')).not.toEqual([]);
    expect(problems('11.03% now. It will drop soon.')).not.toEqual([]);
    expect(problems('A safe 11.03%')).not.toEqual([]);
    for (const said of ['11.03% with no risk', 'rates should stay high: 11.03%', 'Lock in 11.03% today', 'Deposit now: 11.03%']) expect(problems(said), said).not.toEqual([]);
  });

  it('lets warnings through: "not risk-free", "nothing is guaranteed", a sell-off', () => {
    expect(problemsOf('11.03% now, but not risk-free. Nothing is guaranteed after the sell-off.', facts, footer, null)).toEqual([]);
    expect(problemsOf('Not a guarantee: 11.03%.', facts, footer, null)).toEqual([]);
  });

  it("asks for the topic's word and fits X's limit with the footer", () => {
    expect(problemsOf('The best loop shows 58.6% at ×12.7.', facts, footer, /liquidat|risk/i)[0]).toContain('must say');
    expect(problemsOf('The best loop shows 58.6% at ×12.7, close to liquidation.', facts, footer, /liquidat|risk/i)).toEqual([]);
    expect(xLength('see https://suiaprcompass.com/loops/stable')).toBe(4 + 23);
    expect(xLength('t.me/abc')).toBe(23);
    expect(bodyLimit(footer)).toBe(X_LIMIT - xLength(footer));
    expect(problemsOf('a'.repeat(bodyLimit(footer) + 1), facts, footer, null).at(-1)).toContain('too long');
  });

  it('tells which figures moved too far since the draft', () => {
    const now: Fact[] = facts.map((fact) => (fact.label === 'USDC on NAVI' ? { ...fact, value: '10.20%', amount: 0.102 } : fact.label === 'Best loop' ? { ...fact, value: '58.70%', amount: 0.587 } : fact));
    expect(movedFacts(facts, now)).toEqual(['USDC on NAVI: 11.03% then, 10.20% now']);
    expect(movedFacts(facts, facts.slice(0, 3))).toEqual(['Highest leverage: ×12.7 then, gone now']);
    // Only the figures the post prints count.
    expect(movedFacts(facts, now, 'The best loop shows 58.60%.')).toEqual([]);
    expect(movedFacts(facts, now, 'USDC on NAVI pays 11.03%.')).toEqual(['USDC on NAVI: 11.03% then, 10.20% now']);
    expect(movedFacts(facts, now, 'USDC on NAVI pays 11.03 percent.')).toEqual(['USDC on NAVI: 11.03% then, 10.20% now']);
  });
});
