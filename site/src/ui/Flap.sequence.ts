/**
 * The characters a split-flap cell shows on its way from one value to the next (Flap.tsx plays them).
 * Split out of the component so it can be tested without a browser.
 */

export const DIGITS = '0123456789';
/** The most faces a forward roll shows after the one it starts from (a long way round skips ahead). */
const MOST_STEPS = 5;
/** The faces of the load's rattle between its two ends. */
const RATTLE = 3;

export type Mode = 'change' | 'rattle' | 'pulse';

const MAGNITUDE: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };

/**
 * The first number in a figure: an optional sign (a hyphen or true minus, not when it joins a word, as in
 * "post-liquidation"), digits with optional thousands commas and decimals, an optional K/M/B/T unit.
 */
const FIRST_NUMBER = /([-−]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?:([KMBT])(?![A-Za-z]))?/;
const WORD_CHAR = /[\p{L}\p{N}_]/u;

/** The first number a figure spells ("12.7", "−0.5", "$1.5K", "1,200"), or null when it spells none. */
export function numberOf(text: string): number | null {
  const match = FIRST_NUMBER.exec(text);
  if (!match) return null;
  const [, sign, whole, fraction = '', unit = ''] = match;
  const value = Number(`${whole!.replace(/,/g, '')}${fraction}`);
  if (!Number.isFinite(value)) return null;
  const before = match.index > 0 ? text[match.index - 1]! : '';
  const negative = sign !== '' && !WORD_CHAR.test(before);
  return (negative ? -value : value) * (MAGNITUDE[unit] ?? 1);
}

/**
 * True when the figure `to` is smaller than the figure `from` (a rate that fell, a slider moved down).
 * A time ("23:59" → "00:00") never falls: the clock only goes forward.
 */
export function fell(from: string, to: string): boolean {
  if (from.includes(':') || to.includes(':')) return false;
  const a = numberOf(from);
  const b = numberOf(to);
  return a !== null && b !== null && b < a;
}

/**
 * The characters a cell shows on its way from `from` to `to`, both ends included. A value that rises rolls
 * forward through the digits, as a drum does (a long way round skips ahead); a value that falls (`down`)
 * flips once, straight to the digit: a drum has no way back, and rolling the long way round looks like a slip.
 */
export function flapSequence(from: string, to: string, mode: Mode, down = false): string[] {
  const b = DIGITS.indexOf(to);
  if (mode === 'pulse') return [to, to];
  if (mode === 'rattle') {
    if (b < 0) return [];
    // Round the drum in thirds: d, d+3, d+6, d+9 (= d-1), d.
    const steps = [to];
    for (let k = 1; k <= RATTLE; k++) steps.push(DIGITS[(b + 3 * k) % 10]!);
    steps.push(to);
    return steps;
  }
  if (from === to) return [];
  const a = DIGITS.indexOf(from);
  if (a < 0 || b < 0 || down) return [from, to];
  const path = [from];
  for (let d = (a + 1) % 10; ; d = (d + 1) % 10) {
    path.push(DIGITS[d]!);
    if (d === b) break;
  }
  // A long way round skips ahead, as a fast drum does.
  return path.length > MOST_STEPS + 1 ? [from, ...path.slice(-MOST_STEPS)] : path;
}
