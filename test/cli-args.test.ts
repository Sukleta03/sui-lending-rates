import { describe, expect, it } from 'vitest';
import { countArg } from '../src/cli/args.ts';

describe('countArg', () => {
  it('takes a positive whole number, or the fallback when none is given', () => {
    expect(countArg(undefined, 180, 'max new days')).toBe(180);
    expect(countArg('7', 180, 'max new days')).toBe(7);
  });

  it('refuses what would quietly read nothing or a part of a day', () => {
    for (const bad of ['ten', '', '0', '-3', '1.5', '1e3', ' 7']) {
      expect(() => countArg(bad, 180, 'max new days')).toThrow(`max new days must be a positive whole number, not '${bad}'`);
    }
  });
});
