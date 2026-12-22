import { describe, expect, it } from 'vitest';
import { caseParts } from '../site/src/lib/keep-case.ts';

describe('coin symbols in a line set in capitals', () => {
  it('finds the symbols that would lose their case, and leaves the words alone', () => {
    expect(caseParts('Open NAVI · eEARN/USDC')).toEqual(['Open NAVI · ', 'eEARN', '/USDC']);
    expect(caseParts('What your haSUI would earn')).toEqual(['What your ', 'haSUI', ' would earn']);
    expect(caseParts('wBTC / WBTC / suiUSDe')).toEqual(['', 'wBTC', ' / WBTC / ', 'suiUSDe', '']);
    expect(caseParts('Health factor')).toEqual(['Health factor']);
  });
});
