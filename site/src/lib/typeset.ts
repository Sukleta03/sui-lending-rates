/**
 * Typographic care for strings that come from the view models, without changing a word:
 * - a narrow no-break space between a number and its unit, so "12 s" never breaks;
 * - a true minus sign (U+2212) for a hyphen that starts a negative number ("-0.73%");
 * - a typographer's apostrophe for a straight one inside a word ("today's").
 * Use it on every view-model string printed as prose or as a figure.
 */

const NARROW_NBSP = ' ';
const MINUS = '−';
const APOSTROPHE = '’';

export function typeset(text: string): string {
  return text
    .replace(/(\d) (s|ms|%)(?=\b|$)/g, `$1${NARROW_NBSP}$2`)
    .replace(/(^|[\s(…])-(?=\d)/g, `$1${MINUS}`)
    .replace(/(\p{L})'(?=\p{L})/gu, `$1${APOSTROPHE}`);
}

/** The first sentence of a text, with its full stop. */
export function firstSentence(text: string): string {
  const end = text.indexOf('. ');
  return end < 0 ? text : text.slice(0, end + 1);
}

/** Every sentence after the first. */
export function restSentences(text: string): string {
  const end = text.indexOf('. ');
  return end < 0 ? '' : text.slice(end + 2);
}

export { MINUS, NARROW_NBSP };
