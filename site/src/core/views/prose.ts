/**
 * The parts of a page of running text with a contents list: /about, /privacy and /terms. A page is
 * sections, each a heading with an anchor and blocks (paragraphs, lists, tables); the markup that
 * sets them is components/Prose.astro. Words and rules only, no markup.
 */

/** A run of text in a paragraph: plain words, or words that link somewhere. */
export type Run = string | { text: string; href: string };

/** One block of a section: a paragraph, a list, or a table. */
export type ProseBlock =
  | { kind: 'p'; runs: Run[] }
  | { kind: 'list'; items: Run[][] }
  | { kind: 'table'; caption: string; head: string[]; rows: Run[][][] };

export interface ProseSection {
  /** The anchor (#sources) and the table of contents' link. */
  id: string;
  heading: string;
  blocks: ProseBlock[];
}

/** A paragraph of plain words and links. */
export const p = (...runs: Run[]): ProseBlock => ({ kind: 'p', runs });

/** A bulleted list; each item is a run of plain words and links. */
export const list = (...items: Run[][]): ProseBlock => ({ kind: 'list', items });

/** Words that link somewhere. */
export const link = (text: string, href: string): Run => ({ text, href });

/** The words that end a page: how to reach the operator, from the address and the X profile that are set. */
export function contactRuns(email: string, x: { handle: string; url: string } | null): Run[] {
  return [
    ...(email ? ['Write to ', link(email, `mailto:${email}`)] : []),
    ...(x ? [email ? ', or find us on X: ' : 'Find us on X: ', link(x.handle, x.url)] : []),
    '.',
  ];
}

/** Whether an address leaves the site (is not a path of its own and not a mail address). */
export const isExternal = (href: string): boolean => /^https?:\/\//i.test(href);

/** The words of runs as printed, links as their text. */
export const plain = (runs: Run[]): string => runs.map((run) => (typeof run === 'string' ? run : run.text)).join('');
