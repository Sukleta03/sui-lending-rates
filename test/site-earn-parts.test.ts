import { describe, expect, it } from 'vitest';
import { percent } from '../site/src/core/data/format.ts';
import { partsAddingUp } from '../site/src/core/data/parts.ts';

const printed = (parts: number[]) => parts.map(percent);
const sumOf = (texts: string[]) => texts.reduce((sum, text) => sum + Math.round(Number(text) * 100), 0) / 100;

describe('parts that add up to the printed total', () => {
  it('gives the missing hundredth to the part with the largest remainder', () => {
    // USDC on Current · Market01: 11.69% + 3.36% printed apart, 15.06% in all.
    const parts = partsAddingUp([0.11694638248642514, 0.033627105054218405], 0.15057348754064354);
    expect(printed(parts)).toEqual(['11.70', '3.36']);
    expect(sumOf(printed(parts))).toBe(Number(percent(0.15057348754064354)));
  });

  it('rounds the part with the smaller remainder down when both would round up past the total', () => {
    // SUI on Current: 0.74% + 2.97% would print 3.71% against 3.70%.
    const interest = 0.00736728354240354;
    const reward = 0.029663013817999313;
    const total = 0.03703029736040285;
    expect(printed([interest, reward])).toEqual(['0.74', '2.97']);
    const parts = partsAddingUp([interest, reward], total);
    expect(printed(parts)).toEqual(['0.74', '2.96']);
    expect(sumOf(printed(parts))).toBe(Number(percent(total)));
  });

  it('moves parts down when the total asks for less than their floors', () => {
    // A total not quite the parts' sum (a part left out of the split): 1.01% + 1.01% against 2.01%.
    const parts = printed(partsAddingUp([0.0101, 0.0101], 0.0201));
    expect(sumOf(parts)).toBe(2.01);
    expect([...parts].sort()).toEqual(['1.00', '1.01']);
  });

  it('keeps signed parts adding up to a net figure', () => {
    // A loop: +59.22% + 41.67% − 46.77% must print the net 54.11%.
    const values = [0.592245, 0.416655, -0.467654];
    const net = values.reduce((sum, value) => sum + value, 0);
    const parts = partsAddingUp(values, net);
    expect(sumOf(printed(parts))).toBe(Number(percent(net)));
    parts.forEach((part, i) => expect(Math.abs(part - values[i]!)).toBeLessThan(0.0001));
  });

  it('leaves parts that already add up alone, keeps a zero part at zero, and handles none', () => {
    expect(printed(partsAddingUp([0.0412, 0.013], 0.0542))).toEqual(['4.12', '1.30']);
    expect(printed(partsAddingUp([0.110136, 0, 0], 0.110136))).toEqual(['11.01', '0.00', '0.00']);
    expect(partsAddingUp([])).toEqual([]);
  });

  it('defaults the total to the sum of the parts', () => {
    const parts = partsAddingUp([0.00736728354240354, 0.029663013817999313]);
    expect(sumOf(printed(parts))).toBe(Number(percent(0.00736728354240354 + 0.029663013817999313)));
  });
});
