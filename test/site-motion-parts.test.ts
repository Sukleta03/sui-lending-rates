import { describe, expect, it } from 'vitest';
import { refreshAnnouncement } from '../site/src/ui/EditionBar.announce.ts';
import { fell, flapSequence, numberOf } from '../site/src/ui/Flap.sequence.ts';
import { RUN_LEAP, RUN_STEP, runPeriodMs, runStrip } from '../site/src/ui/Sparkline.run.ts';
import { tonesOf } from '../site/src/viz/AllocationBar.tones.ts';

describe('motion: the sparkline rate line', () => {
  it('moves a whole number of dot steps per round, so the rounds join without a seam', () => {
    expect(RUN_LEAP % RUN_STEP).toBe(0);
    expect(RUN_LEAP).toBeGreaterThanOrEqual(100 * RUN_STEP);
  });

  it('runs at --spark-run px a second at 100 % a year, in proportion to the rate', () => {
    expect(runPeriodMs(1, 60)).toBe(10_000);
    expect(runPeriodMs(0.5, 60)).toBe(20_000);
    expect(runPeriodMs(2, 60)).toBe(5_000);
  });

  it('never runs slower than 0.2 px a second, also for a rate at or under zero', () => {
    expect(runPeriodMs(0, 60)).toBe(3_000_000);
    expect(runPeriodMs(-0.4, 60)).toBe(3_000_000);
  });

  it('lies at the last day’s level, from the first day to the edge of the end square', () => {
    expect(runStrip(163, 44, 320, 88, 6)).toEqual({ left: '0%', top: '50.00%', width: '50.00%' });
    expect(runStrip(83, 22, 320, 88, 6)).toEqual({ left: '0%', top: '25.00%', width: '25.00%' });
    expect(runStrip(1, 0, 320, 88, 6).width).toBe('0.00%');
  });
});

describe('motion: the allocation bar tones', () => {
  const main = (app: string) => ({ app, secondary: false });

  it('gives six main places six different tones (a sixth does not reuse solid ink)', () => {
    const tones = tonesOf(['suilend', 'navi', 'current', 'fluid', 'scallop', 'deepbook'].map(main));
    expect(tones).toEqual(['ink', 'blue', 'dots', 'hatch', 'light', 'wash']);
    expect(new Set(tones).size).toBe(6);
  });

  it('gives seven main places seven different tones, then goes round again', () => {
    const tones = tonesOf(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(main));
    expect(new Set(tones.slice(0, 7)).size).toBe(7);
    expect(tones[7]).toBe('ink');
  });

  it('keeps secondary places in the lighter tones the main places left free, and idle bare', () => {
    const tones = tonesOf([main('navi'), { app: 'prime-earn', secondary: true }, main('suilend'), { app: 'idle', secondary: false }]);
    expect(tones).toEqual(['ink', 'dots', 'blue', 'idle']);
  });
});

describe('motion: the edition line’s live region', () => {
  const LOAD = Date.UTC(2026, 11, 11, 17, 1);
  const MINUTE = 60_000;
  const time = (atMs: number) => new Date(atMs).toISOString().slice(11, 16);

  it('says nothing on load', () => {
    expect(refreshAnnouncement(LOAD, LOAD, false, time)).toBeNull();
  });

  it('says the new time on the first refresh only, not once a minute after it', () => {
    expect(refreshAnnouncement(LOAD, LOAD + MINUTE, false, time)).toBe('Rates as of 17:02 UTC');
    expect(refreshAnnouncement(LOAD, LOAD + 2 * MINUTE, true, time)).toBeNull();
    expect(refreshAnnouncement(LOAD, LOAD + 3 * MINUTE, true, time)).toBeNull();
  });
});

describe('motion: reading a duration token', () => {
  it('reads the minified forms of the build as milliseconds', async () => {
    const { parseMs } = await import('../site/src/motion/tokens.ts');
    expect(parseMs('.36s')).toBeCloseTo(360, 6);
    expect(parseMs('.18s')).toBeCloseTo(180, 6);
    expect(parseMs('0.72s')).toBeCloseTo(720, 6);
    expect(parseMs('90ms')).toBe(90);
    expect(parseMs(' 76ms ')).toBe(76);
    expect(parseMs('0s')).toBe(0);
    expect(parseMs('52')).toBe(52);
    expect(parseMs('1.5s')).toBe(1500);
  });

  it('refuses text that is no number, so the documented default is used', async () => {
    const { parseMs } = await import('../site/src/motion/tokens.ts');
    expect(Number.isNaN(parseMs(''))).toBe(true);
    expect(Number.isNaN(parseMs('calc(1s)'))).toBe(true);
    expect(Number.isNaN(parseMs('3m'))).toBe(true);
  });
});

describe('motion: the split-flap faces', () => {
  it('rolls forward through the digits when a figure rises, skipping ahead on a long way round', () => {
    expect(flapSequence('4', '7', 'change')).toEqual(['4', '5', '6', '7']);
    expect(flapSequence('9', '0', 'change')).toEqual(['9', '0']);
    expect(flapSequence('6', '5', 'change')).toEqual(['6', '1', '2', '3', '4', '5']);
  });

  it('flips once, straight to the digit, when a figure falls', () => {
    expect(flapSequence('6', '5', 'change', true)).toEqual(['6', '5']);
    expect(flapSequence('9', '1', 'change', true)).toEqual(['9', '1']);
    expect(flapSequence('3', '3', 'change', true)).toEqual([]);
  });

  it('reads a figure as the number it spells, with a true minus, a thousands comma or a unit letter', () => {
    expect(numberOf('12.7')).toBe(12.7);
    expect(numberOf('×2.6')).toBe(2.6);
    expect(numberOf('−0.5%')).toBe(-0.5);
    expect(numberOf('-0.5%')).toBe(-0.5);
    expect(numberOf('4,988.10')).toBe(4988.1);
    expect(numberOf('1,234,567')).toBe(1_234_567);
    expect(numberOf('$1.5K')).toBe(1500);
    expect(numberOf('$1.2M')).toBe(1_200_000);
    expect(numberOf('$3B')).toBe(3e9);
    expect(numberOf('$2T')).toBe(2e12);
    expect(numberOf('n/a')).toBeNull();
    expect(numberOf('')).toBeNull();
  });

  it('reads only the first number, and a hyphen inside a word as no minus', () => {
    expect(numberOf('post-liquidation 3%')).toBe(3);
    expect(numberOf('pre-3%')).toBe(3);
    expect(numberOf('2.5 to 3.1')).toBe(2.5);
    expect(numberOf('3-5')).toBe(3);
    expect(numberOf('17:01')).toBe(17);
    expect(numberOf('5 Months')).toBe(5);
    expect(numberOf('5Months')).toBe(5);
  });

  it('tells a fall from a rise by the whole figure, not by one digit', () => {
    expect(fell('2.6', '2.5')).toBe(true);
    expect(fell('1.9', '2.1')).toBe(false);
    expect(fell('58.60', '9.10')).toBe(true);
    expect(fell('100.0', '99.9')).toBe(true);
    expect(fell('9.9', '10.0')).toBe(false);
    expect(fell('$1.5K', '$1.2M')).toBe(false);
    expect(fell('$1.2M', '$950K')).toBe(true);
    expect(fell('×2.6', '×2.4')).toBe(true);
    expect(fell('×2.4', '×2.6')).toBe(false);
    expect(fell('3.1%', '2.9%')).toBe(true);
    expect(fell('0.5', '−0.5')).toBe(true);
    expect(fell('−0.5', '0.5')).toBe(false);
    expect(fell('n/a', '5')).toBe(false);
  });

  it('does not take a hyphen in a word for a minus', () => {
    expect(fell('post-liquidation 3%', 'post-liquidation 4%')).toBe(false);
    expect(fell('post-liquidation 4%', 'post-liquidation 3%')).toBe(true);
  });

  it('rolls a time forward, also round midnight', () => {
    expect(fell('23:59', '00:00')).toBe(false);
    expect(fell('17:02', '17:01')).toBe(false);
    expect(fell('17:01', '17:02')).toBe(false);
  });

  it('leaves the load rattle and the hover pulse as they were', () => {
    expect(flapSequence('7', '7', 'rattle')).toEqual(['7', '0', '3', '6', '7']);
    expect(flapSequence('7', '7', 'pulse')).toEqual(['7', '7']);
    expect(flapSequence('.', '.', 'rattle')).toEqual([]);
  });
});
