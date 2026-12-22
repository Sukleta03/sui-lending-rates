import { describe, expect, it } from 'vitest';
import { AMOUNT_UNREAD_NOTE, amountInput, amountNote, amountOf, amountTooLong, plainAmount } from '../src/site/amount.ts';

describe('amount typed by a visitor', () => {
  it('reads one amount written in any country’s way as the same number', () => {
    for (const text of ['1000.50', '1,000.50', '1.000,50', '1 000,50', '1 000.50', '1 000,50', '1 000,50', "1'000.50", '1000,50']) {
      expect(amountOf(text), text).toBe(1000.5);
    }
    for (const text of ['12,345,678', '12.345.678', '12 345 678', '12345678', '12,345,678.', '12.345.678,00', '1,23,45,678']) {
      expect(amountOf(text), text).toBe(12_345_678);
    }
  });

  it('reads a lone comma before three digits as thousands, any other lone mark as the decimal one', () => {
    expect(amountOf('1,000')).toBe(1000);
    expect(amountOf('10,500')).toBe(10_500);
    expect(amountOf('1,5')).toBe(1.5);
    expect(amountOf('0,500')).toBe(0.5);
    expect(amountOf('0.500')).toBe(0.5);
    expect(amountOf('1.500')).toBe(1.5);
    expect(amountOf(',5')).toBe(0.5);
    expect(amountOf('0.12345678901')).toBe(0.12345678);
  });

  it('never turns something else into an amount', () => {
    for (const text of ['1e6', '-500', 'abc', '1,000 USDC', '$5', '1.000,50,2', '1,000.50.2', '1..5', '1.234.56', '1,5.5']) {
      expect(amountOf(text), text).toBe(0);
      expect(amountNote(text), text).toBe(AMOUNT_UNREAD_NOTE);
    }
    expect(amountOf('')).toBe(0);
    expect(amountOf('.')).toBe(0);
  });

  it('says how it read a text that could mean something else', () => {
    expect(amountNote('1.000,50')).toBe('We read this as 1,000.50.');
    expect(amountNote('1.000')).toBe('We read this as 1, not 1,000.');
    expect(amountNote('1.500')).toBe('We read this as 1.5, not 1,500.');
    expect(amountNote('1,500')).toBe('We read this as 1,500, not 1.5.');
    expect(amountNote('5 5')).toBe('We read this as 55.');
    expect(amountNote('1000,500')).toBe('We read this as 1,000.500.');
    expect(amountNote('1.000.000')).toBe('We read this as 1,000,000.');
    expect(amountNote('0,5')).toBe('We read this as 0.5.');
    for (const text of ['', '.', '1000', '1000.', '1000.5', '1,000.50', '1,000,000', '0.500', '0.011', '2 500']) expect(amountNote(text), text).toBeNull();
  });

  it('reads every step of typing, and keeps the text as typed', () => {
    const steps = [...'1.000,50'].map((_, i) => '1.000,50'.slice(0, i + 1));
    expect(steps.map((text) => amountOf(amountInput(text)))).toEqual([1, 1, 1, 1, 1, 1000, 1000.5, 1000.5]);
    expect(amountInput('1.000,50')).toBe('1.000,50');
    expect(amountInput('9'.repeat(60))).toHaveLength(32);
  });

  it('counts whole digits, however they are grouped', () => {
    expect(amountTooLong('1,000,000', 6)).toBe(true);
    expect(amountTooLong('1.000.000,5', 6)).toBe(true);
    expect(amountTooLong('999,999.99', 6)).toBe(false);
    expect(amountTooLong('000123', 3)).toBe(false);
    expect(amountTooLong('abc', 3)).toBe(false);
    expect(plainAmount('1000.')).toBe('1000.');
  });
});
