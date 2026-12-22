import type { Fact } from './types.ts';

/**
 * Checks a post before anyone sees it. Code, not the writer, decides: every figure must be one of
 * the topic's facts, the words must not sell or advise, the length must fit X, and the footer
 * (link and "not financial advice") is added here, never by the writer.
 */

/** X's limit for an account without a subscription, in X's weighted count. */
export const X_LIMIT = 280;

/** A link counts as 23 on X, whatever its length. */
const LINK_WEIGHT = 23;

/** A link as X finds one: words joined by dots, ending in a lowercase top-level name. */
const LINK = /\b(?:https?:\/\/)?(?:[A-Za-z0-9-]+\.)+[a-z]{2,24}\b(?:\/[^\s]*)?/g;

/** A figure as written, made comparable: "1,250.50" -> "1250.5", "58.60" -> "58.6", "15.0" -> "15". */
export function normalNumber(written: string): string {
  let text = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(written) ? written.replaceAll(',', '') : written.replace(',', '.');
  if (text.includes('.')) text = text.replace(/0+$/, '').replace(/\.$/, '');
  return text;
}

/** Every figure in `text`, made comparable. */
export function numbersIn(text: string): string[] {
  return [...text.replace(LINK, ' ').matchAll(/\d+(?:[.,]\d+)*/g)].map((match) => normalNumber(match[0]));
}

/**
 * A figure with its sign and unit: "-3.20%", "$6.2M", "×12.7", "12.7x", "20 percent", "10 USD",
 * "1.2 million". A unit in words counts as its sign, so "20 percent" is checked as a rate.
 */
const FIGURE = /(?<![\w.])([-−+])?(?:(\$)|(×|(?<![A-Za-z])x))?((?:\d+|(?=\.\d))(?:[.,]\d+)*)\s?(%|per ?cent\b|pct\b|×|x(?![A-Za-z])|(?:USD[CT]?|dollars?)\b|[KMB](?![A-Za-z])|k\b|thousand\b|million\b|bn\b|billion\b|st\b|nd\b|rd\b|th\b)?/gi;

const MAGNITUDE: Record<string, string> = { k: 'K', thousand: 'K', m: 'M', million: 'M', b: 'B', bn: 'B', billion: 'B' };

/**
 * Every figure in `text` with its unit, made comparable: "%:11.03", "%:-3.2", "×:12.7",
 * "$:6.2M", an ordinal "º:2", or a bare number "#:2026". A rate, a leverage, an amount and a rank
 * must each match a fact's value of that unit.
 */
export function figuresIn(text: string): string[] {
  return [...text.replace(LINK, ' ').matchAll(FIGURE)].map((match) => {
    const [, sign, dollar, times, number, written] = match;
    const unit = written?.toLowerCase().replace(' ', '');
    const value = `${sign === '-' || sign === '−' ? '-' : ''}${normalNumber(number!.startsWith('.') ? `0${number}` : number!)}`;
    if (unit === '%' || unit === 'percent' || unit === 'pct') return `%:${value}`;
    if (times || unit === 'x' || unit === '×') return `×:${value}`;
    if (unit === 'st' || unit === 'nd' || unit === 'rd' || unit === 'th') return `º:${value}`;
    const magnitude = unit && MAGNITUDE[unit] ? MAGNITUDE[unit] : '';
    // A bare magnitude ("6.2M", "1.2 million") is read as dollars.
    if (dollar || unit?.startsWith('usd') || unit?.startsWith('dollar') || magnitude) return `$:${value}${magnitude}`;
    return `#:${value.replace(/^-/, '')}`;
  });
}

/**
 * The figures `facts` allow: each figure of a fact's value with its unit as written there, so a
 * date's or a count's number never passes as a rate, an amount or a rank, and "$1B" is not "1".
 * Labels lend no figure: their numbers are not data.
 */
export function allowedFigures(facts: readonly Fact[]): Set<string> {
  const allowed = new Set<string>();
  for (const fact of facts) {
    for (const figure of figuresIn(fact.value)) allowed.add(figure);
  }
  return allowed;
}

/** Words a post must not use: selling, promising or telling people what to do. */
const BANNED: Array<[RegExp, string]> = [
  [/\b(buy|sell|ape|aping)\b(?!-)/i, 'tells people to trade'],
  [/\b(moon|mooning|pump|pumping|lambo|100x|gem)\b/i, 'hype'],
  [/\bguarantee/i, 'promises a result'],
  [/\brisk[- ]?free\b|\bsafe(st|ly)?\b|\b(no|zero) risk\b|\briskless\b|\bsecure\b|\bcan(not|'?t) lose\b/i, 'calls a yield safe'],
  [/\bfree money\b|\beasy money\b|\bpassive income\b/i, 'hype'],
  [/\byou (should|must|need to)\b|\bdon'?t miss\b|\bact (now|fast)\b|\bget in\b|\bhurry\b|\bbefore it'?s gone\b|\bwhile it lasts\b|\bnow before\b|\block (it )?in\b|\b(deposit|lend|loop|stake|borrow|move) (now|today)\b/i, 'tells people what to do'],
  [/\b(will|should|set to|going to|expected to|likely to) (rise|grow|go up|climb|increase|keep|drop|fall|stay|last|remain|continue)\b|\bwon'?t last\b/i, 'predicts'],
  [/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)[- ]?(percent|per cent|times|x|fold)\b|\btwice\b/i, 'a figure in words, which the facts do not give'],
  [/\b(doubled|tripled|halved|quadrupled)\b/i, 'a change in words, which the facts do not give'],
  [/(^|\s)@\w/, 'mentions an account (X does not allow unasked mentions from automated accounts)'],
];

/** Words before a banned one that turn it into a warning, not a claim: "not risk-free", "nothing is guaranteed". */
const NEGATION = /\b(not|not a|no|never|nothing is|isn'?t|aren'?t|is never)\s+$/i;

/** X's weighted length: a link 23, most characters 1, emoji and many scripts 2. */
export function xLength(text: string): number {
  let weight = 0;
  const rest = text.replace(LINK, () => {
    weight += LINK_WEIGHT;
    return '';
  });
  for (const char of rest) {
    const code = char.codePointAt(0)!;
    const light = code <= 0x10ff || (code >= 0x2000 && code <= 0x200d) || (code >= 0x2010 && code <= 0x201f) || (code >= 0x2032 && code <= 0x2037);
    weight += light ? 1 : 2;
  }
  return weight;
}

/** The line under every post: the page it is about and that it is not advice. */
export function footerOf(host: string, path: string): string {
  return `\n\n${host}${path === '/' ? '' : path} · not financial advice`;
}

/** The longest body that fits X with `footer` after it. */
export function bodyLimit(footer: string): number {
  return X_LIMIT - xLength(footer);
}

/**
 * What is wrong with `body` (the post without its footer), or [] when nothing is. `mustSay` is
 * a word the topic needs (the risk of a loop, "opinion" for a rating).
 */
export function problemsOf(body: string, facts: readonly Fact[], footer: string, mustSay: RegExp | null): string[] {
  const problems: string[] = [];
  if (body.trim() === '') return ['the post is empty'];
  const allowed = allowedFigures(facts);
  const unknown = [...new Set(figuresIn(body).filter((figure) => !allowed.has(figure)))];
  if (unknown.length > 0) problems.push(`figures not in the data: ${unknown.map((figure) => figure.replace(/^#:/, '').replace(/^%:(.*)/, '$1%').replace(/^×:/, '×').replace(/^\$:/, '$').replace(/^º:(.*)/, 'rank $1')).join(', ')} (copy each figure exactly as a fact's value gives it, with its unit)`);
  for (const [pattern, why] of BANNED) {
    const match = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
    for (const found of body.matchAll(match)) {
      if (why !== 'tells people to trade' && why !== 'hype' && NEGATION.test(body.slice(Math.max(0, found.index - 20), found.index))) continue;
      problems.push(`"${found[0].trim()}" ${why}`);
      break;
    }
  }
  if ((body.match(/#\w/g) ?? []).length > 1) problems.push('more than one hashtag');
  if (new RegExp(LINK.source).test(body)) problems.push('a link in the body (the footer adds the link)');
  if (mustSay && !mustSay.test(body)) problems.push(`must say ${mustSay.source.replaceAll('|', ' or ')}`);
  const length = xLength(body + footer);
  if (length > X_LIMIT) problems.push(`too long: ${length} of ${X_LIMIT} with the footer (body at most ${bodyLimit(footer)})`);
  return problems;
}

/** How far a figure may move between the draft and publishing before the post is stale. */
export function moved(fact: Fact, now: Fact | undefined): boolean {
  if (fact.amount === null) return false;
  if (!now || now.amount === null) return true;
  switch (fact.unit) {
    case 'percent':
      // Half a rate point, or a fortieth of the rate for a large one (58.60% may become 57.15%).
      return Math.abs(now.amount - fact.amount) > Math.max(0.005, Math.abs(fact.amount) * 0.025);
    case 'usd':
    case 'times':
      return Math.abs(now.amount - fact.amount) > Math.abs(fact.amount) * 0.05;
    case 'count':
      return Math.abs(now.amount - fact.amount) > Math.max(2, Math.abs(fact.amount) * 0.1);
    default:
      return now.value !== fact.value;
  }
}

/**
 * The facts of a draft that moved since, in words; [] when none did. With `text`, only the facts
 * whose figures the post prints count (the picture is dated, the text is not).
 */
export function movedFacts(then: readonly Fact[], now: readonly Fact[], text?: string): string[] {
  const byLabel = new Map(now.map((fact) => [fact.label, fact]));
  // Bare numbers too: a figure printed as "58.60 percent" is still the fact "58.60%".
  const printed = text === undefined ? null : new Set(numbersIn(text));
  const used = (fact: Fact) => printed === null || numbersIn(fact.value).some((number) => printed.has(number));
  return then.filter((fact) => used(fact) && moved(fact, byLabel.get(fact.label))).map((fact) => `${fact.label}: ${fact.value} then, ${byLabel.get(fact.label)?.value ?? 'gone'} now`);
}
