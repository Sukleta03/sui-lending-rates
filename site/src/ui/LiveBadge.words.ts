/**
 * The live badge prints its words once: the short words are shown, and the words the full text has
 * beyond them go in an sr-only span at their place, so screen readers and HTML-to-text tools read
 * the full text ("Rates from 10 Dec 2026, 17:01 UTC") and nothing twice. "Rates updated 3 min ago" shows "3 min ago".
 *
 * `badgeWords(text, short)` finds that place: text = head + extra + tail and short = head + tail.
 * Null when the short words are not the full text with one run taken out.
 */
export interface BadgeWords {
  head: string;
  extra: string;
  tail: string;
}

export function badgeWords(text: string, short: string): BadgeWords | null {
  if (short.length > text.length) return null;
  let head = 0;
  while (head < short.length && text[head] === short[head]) head++;
  let tail = 0;
  while (tail < short.length - head && text[text.length - 1 - tail] === short[short.length - 1 - tail]) tail++;
  if (head + tail !== short.length) return null;
  return { head: short.slice(0, head), extra: text.slice(head, text.length - tail), tail: short.slice(head) };
}
