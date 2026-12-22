/** A coin's symbol in mixed case: eEARN, vSUI, haSUI, suiUSDe. */
const MIXED_CASE = /\b([a-z]+[A-Z]{2,}[a-z]*|[A-Z]{2,}[a-z]+)\b/;

/** `text` cut around its mixed-case coin symbols: the symbols are the parts at odd places. */
export function caseParts(text: string): string[] {
  return text.split(MIXED_CASE);
}
