import { describe, expect, it } from 'vitest';
import { endText } from '../site/src/core/data/ends.ts';

const NOW = Date.UTC(2026, 11, 10, 12);

describe('end of a bonus program', () => {
  it('names the day in UTC with its year and how many UTC days are left', () => {
    expect(endText(Date.UTC(2026, 11, 13, 1), NOW)).toBe('13 Dec 2026, in 3 days');
    expect(endText(Date.UTC(2026, 11, 11, 0, 30), NOW)).toBe('11 Dec 2026, in 1 day');
    expect(endText(Date.UTC(2026, 11, 10, 23, 59), NOW)).toBe('Today, 10 Dec 2026');
    expect(endText(Date.UTC(2027, 0, 2), NOW)).toBe('2 Jan 2027, in 23 days');
  });

  it('says an ended program has ended, and gives the day alone before the page is live', () => {
    expect(endText(Date.UTC(2026, 11, 9), NOW)).toBe('Ended 9 Dec 2026');
    expect(endText(Date.UTC(2026, 11, 13), null)).toBe('13 Dec 2026');
    expect(endText(null, NOW)).toBe('No set end');
  });
});
