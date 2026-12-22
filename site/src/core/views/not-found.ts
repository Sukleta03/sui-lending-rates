import { useEffect, useState } from 'react';
import { withSite } from '../data/seo.ts';
import { SITE_NAME } from './chrome.ts';

/**
 * The not-found page. Static hosts serve it for any address without a file, so at /loop/<slug>
 * it shows a loop that appeared after the site was built (the loop page's own view); anywhere
 * else it says the page does not exist. Words and rules only.
 */

/** The page's `<title>`. */
export const NOT_FOUND_TITLE = withSite('Not found');

/** The page's meta description. */
export const NOT_FOUND_DESCRIPTION = `This page does not exist on ${SITE_NAME}.`;

/** The page is never indexed. */
export const NOT_FOUND_INDEX = false;

/** One piece of the not-found sentence: plain text, or a link when `href` is set. */
export interface TextPiece {
  /** The words, spaces included. */
  text: string;
  /** Where the piece links; undefined for plain text. */
  href?: string;
}

/** The words of the not-found message. */
export const NOT_FOUND_COPY = {
  /** The heading. */
  heading: 'Page not found',
  /** The sentence under it, in pieces: two of them are links. */
  pieces: [
    { text: 'Nothing lives at this address. ' },
    { text: 'See the loops', href: '/' },
    { text: ' or ' },
    { text: 'the deposit rates', href: '/earn' },
    { text: '.' },
  ] as readonly TextPiece[],
} as const;

/** What the page shows: 'wait' before it knows its address, then a loop or the not-found message. */
export type NotFoundMode = 'wait' | 'loop' | 'missing';

/** 'loop' for an address under /loop/, where a loop newer than the build may live; 'missing' otherwise. */
export function notFoundModeOf(pathname: string): Exclude<NotFoundMode, 'wait'> {
  return pathname.startsWith('/loop/') ? 'loop' : 'missing';
}

/**
 * The page's mode from the browser's address. 'wait' until mounted: the page renders in the
 * browser only (client:only), and shows a busy, empty box while waiting.
 */
export function useNotFoundMode(): NotFoundMode {
  const [mode, setMode] = useState<NotFoundMode>('wait');
  useEffect(() => setMode(notFoundModeOf(window.location.pathname)), []);
  return mode;
}
