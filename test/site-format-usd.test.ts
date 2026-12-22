import { describe, expect, it } from 'vitest';
import { shortUsd as siteShortUsd, upToUsd as siteUpToUsd } from '../site/src/core/backend.ts';
import { shortUsd, upToUsd } from '../src/site/format.ts';

describe('shortUsd: one rule for the whole site', () => {
  it('keeps one decimal below ten of a unit and none above', () => {
    expect(shortUsd(950)).toBe('$950');
    expect(shortUsd(1_517)).toBe('$1.5K');
    expect(shortUsd(67_751)).toBe('$68K');
    expect(shortUsd(4_349_000)).toBe('$4.3M');
    expect(shortUsd(16_500_000)).toBe('$17M');
    expect(shortUsd(67_751_192)).toBe('$68M');
    expect(shortUsd(1_234_000_000)).toBe('$1.2B');
    expect(shortUsd(12_340_000_000)).toBe('$12B');
  });

  it('moves to the next unit when rounding reaches it', () => {
    expect(shortUsd(999.6)).toBe('$1.0K');
    expect(shortUsd(9_960)).toBe('$10K');
    expect(shortUsd(999_600)).toBe('$1.0M');
    expect(shortUsd(9_999_999)).toBe('$10M');
  });

  it('is the same function on the site and in the trust rating', () => {
    for (const usd of [0, 512, 1_517, 1_685, 25_981, 67_751_192, 2.5e9]) {
      expect(siteShortUsd(usd)).toBe(shortUsd(usd));
      expect(siteUpToUsd(usd)).toBe(upToUsd(usd));
    }
  });
});

describe('upToUsd: an upper limit never promises more than there is', () => {
  it('rounds down at the same precision as shortUsd', () => {
    expect(upToUsd(1_685)).toBe('$1.6K');
    expect(upToUsd(2_628)).toBe('$2.6K');
    expect(upToUsd(5_541)).toBe('$5.5K');
    expect(upToUsd(25_981)).toBe('$25K');
    expect(upToUsd(999)).toBe('$999');
    expect(upToUsd(999.9)).toBe('$999');
    expect(upToUsd(1_290_000)).toBe('$1.2M');
    expect(upToUsd(9_999_999)).toBe('$9.9M');
  });

  it('keeps an exact figure whole despite float error', () => {
    expect(upToUsd(4_350_000)).toBe('$4.3M');
    expect(upToUsd(1_700)).toBe('$1.7K');
    expect(upToUsd(26_000)).toBe('$26K');
  });

  it('is never above the amount it stands for', () => {
    const parse = (text: string) => {
      const scale = { K: 1e3, M: 1e6, B: 1e9 }[text.slice(-1)] ?? 1;
      return Number(text.replace(/[$KMB]/g, '')) * scale;
    };
    for (let usd = 1; usd < 2e10; usd *= 1.37) expect(parse(upToUsd(usd))).toBeLessThanOrEqual(usd * (1 + 1e-12));
  });
});
