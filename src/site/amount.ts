/**
 * What a visitor types as an amount. The field keeps the text as typed; its number is read in both
 * ways of writing one ("1,000.50" and "1.000,50"), and a text that could mean two amounts, or none,
 * gets a line saying how it was read (`amountNote`).
 */

/** The longest text a field keeps. */
const TEXT_MAX = 32;
/** Decimals kept: no coin has more than nine worth typing. */
const DECIMALS_MAX = 8;

/** Whole digits, plain or in groups: "1000", "1,000,000", "1,00,000" (as in India). */
const GROUPED = /^\d*$|^\d{1,3}([.,]\d{2,3})*[.,]\d{3}$/;
/** Spaces or apostrophes where thousands are parted: "2 500", "1 000,50". */
const SPACED = /^\d{1,3}([\s'’]\d{3})+([.,]\d*)?$/;

/** The line under a field whose text is not an amount: "1e6", "-500", "ten". */
export const AMOUNT_UNREAD_NOTE = 'We can’t read this as an amount. Type digits only, like 1000.50.';

/** The field's text after the visitor typed `raw`: as typed, only not endless. */
export function amountInput(raw: string): string {
  return raw.trimStart().slice(0, TEXT_MAX);
}

/**
 * The amount in `text` in plain digits with a decimal point ("1000.50", "1000." while it is typed);
 * `null` when it holds anything but digits and separators, or separators that fit no number.
 *
 * Spaces and apostrophes group thousands. With both a comma and a point, the last one is the
 * decimal mark. One alone, once: a point is a decimal mark; a comma is one too, unless
 * one to three digits stand before it and three after ("1,000" is a thousand, "0,500" is half).
 * One alone, more than once: thousands. Groups of a wrong size are no number ("1..5", "1.234.56").
 */
export function plainAmount(text: string): string | null {
  const packed = text.replace(/[\s'’]/g, '');
  if (!/^[\d.,]*$/.test(packed)) return null;
  const commas = packed.split(',').length - 1;
  const points = packed.split('.').length - 1;
  let mark: string | null;
  if (commas > 0 && points > 0) {
    mark = packed.lastIndexOf(',') > packed.lastIndexOf('.') ? ',' : '.';
    if ((mark === ',' ? commas : points) > 1) return null;
  } else if (commas + points > 1) {
    mark = null;
  } else if (commas === 1) {
    mark = /^(?!0+,)\d{1,3},\d{3}$/.test(packed) ? null : ',';
  } else {
    mark = points === 1 ? '.' : null;
  }
  const at = mark === null ? -1 : packed.lastIndexOf(mark);
  const whole = at === -1 ? packed.replace(/[.,]$/, '') : packed.slice(0, at);
  if (!GROUPED.test(whole)) return null;
  if (at === -1) return whole.replace(/[.,]/g, '');
  return `${whole.replace(/[.,]/g, '')}.${packed.slice(at + 1, at + 1 + DECIMALS_MAX)}`;
}

/** The number in a field's text; 0 for none. */
export function amountOf(text: string): number {
  return Number(plainAmount(text) || 0) || 0;
}

/** True when the amount in `text` has more than `wholeDigits` whole digits: a field should refuse it, never cut it. */
export function amountTooLong(text: string, wholeDigits: number): boolean {
  return (plainAmount(text) ?? '').split('.')[0]!.replace(/^0+/, '').length > wholeDigits;
}

/**
 * How `text` was read, where that is not plain to see: "We read this as 1,000.50.", or "We read this
 * as 1.5, not 1,500." where the same text means both to different people. `null` for an
 * empty field and for texts with one meaning: "1000.50", "1,000.50", "1 000".
 */
export function amountNote(text: string): string | null {
  const plain = plainAmount(text);
  if (plain === null) return AMOUNT_UNREAD_NOTE;
  if (plain === '' || plain === '.') return null;
  const packed = text.replace(/[\s'’]/g, '');
  // "1.500" and "1,500" are each a thousand and a half to some and one and a half to others.
  const eitherWay = /^[1-9]\d{0,2}[.,]\d{3}$/.test(packed);
  if (eitherWay) {
    const [thousands, one] = [packed.replace('.', ','), packed.replace(',', '.').replace(/\.?0+$/, '')];
    return `We read this as ${packed.includes(',') ? `${thousands}, not ${one}` : `${one}, not ${thousands}`}.`;
  }
  const spaced = /[\s'’]/.test(text.trim());
  const english = /^(\d+|[1-9]\d{0,2}(,\d{3})+)?(\.\d*)?$/.test(packed);
  if (english && (!spaced || SPACED.test(text.trim()))) return null;
  return `We read this as ${amountShown(text)}.`;
}

/** The amount in `text` as the site prints it: "1,000.50"; "0" for none. */
export function amountShown(text: string): string {
  const [whole = '', decimals = ''] = (plainAmount(text) ?? '').split('.');
  const grouped = (whole.replace(/^0+(?=\d)/, '') || '0').replace(/\B(?=(\d{3})+$)/g, ',');
  return decimals === '' ? grouped : `${grouped}.${decimals}`;
}
