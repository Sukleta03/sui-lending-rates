import { describe, expect, it } from 'vitest';
import { canonicalCoinType, coinTypeTail } from '../src/chain/coin-type.ts';

const SUI = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';

describe('canonicalCoinType', () => {
  it('gives one spelling for every way protocols write a coin', () => {
    expect(canonicalCoinType('0x2::sui::SUI')).toBe(SUI);
    expect(canonicalCoinType('2::sui::SUI')).toBe(SUI);
    expect(canonicalCoinType(SUI.slice(2))).toBe(SUI);
    expect(canonicalCoinType(SUI)).toBe(SUI);
  });

  it('keeps module and name case', () => {
    expect(canonicalCoinType('0xAB::Mod::Name')).toBe(`0x${'0'.repeat(62)}ab::Mod::Name`);
  });
});

describe('coinTypeTail', () => {
  it('returns the last segment', () => {
    expect(coinTypeTail(SUI)).toBe('SUI');
    expect(coinTypeTail('0x1::suilend::MAIN_POOL')).toBe('MAIN_POOL');
  });

  it('ignores type arguments', () => {
    expect(coinTypeTail('0x1::lp::LP<0x2::sui::SUI>')).toBe('LP');
  });
});
