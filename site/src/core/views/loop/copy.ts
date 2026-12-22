import { withSite } from '../../data/seo.ts';

/**
 * The words of the page of one loop (/loop/<slug>, and the old /loop?s=<id>): its fixed headings,
 * labels and sentences.
 */

/** The page's fixed headings, labels and sentences. */
export const LOOP_COPY = {
  /** Shown instead of the page when the loop cannot be built now, before the link. */
  unavailable: 'This loop is not available right now: a pool it needs is full, or it no longer pays.',
  /** The link after `unavailable`, to the home page. */
  unavailableLink: 'See the loops that do.',
  /** Where `unavailableLink` leads. */
  unavailableHref: '/',
  /** Shown instead of the page when the address names no loop (mistyped, cut short or empty), before the link. */
  notFound: 'There is no such loop now. It may be gone, or the address is mistyped or cut short.',
  /** The link after `notFound`, to the home page (`unavailableHref`). */
  notFoundLink: 'See all the loops.',
  /** The heading over the best loop of each family, under `notFound`. */
  notFoundInstead: 'What pays most now',
  /** The heading of the related loops under the article. */
  relatedHeading: 'Related loops',
  /** The label of the breadcrumb trail (aria-label of its nav). */
  crumbsLabel: 'Where you are',
  /** The first breadcrumb: the home page of loops. */
  crumbsHome: 'Loops',
  /** Where `crumbsHome` leads. */
  crumbsHomeHref: '/',
  /** The arrow drawn between breadcrumbs (aria-hidden). */
  crumbsSeparator: '→',
  /** The heading of the diagram's section. */
  howItWorks: 'How this loop works',
  /** The word next to the turning arrow of a closed diagram (the ring). */
  repeats: 'repeats',
  /** The heading of the history section. */
  historyHeading: 'How this position paid',
  /** The history section while history.json loads. */
  historyLoading: 'Loading the history…',
  /** The history section when history.json could not be loaded. */
  historyFailed: 'The history could not be loaded. Reload the page to try again.',
  /** The history section when the loop has fewer than two days of history. */
  historyEmpty: 'There is no history for this loop yet.',
  /** The label of the record's last day, next to the averages, before its date: "Last day, 22 Dec". */
  lastDay: 'Last day',
  /** What the history chart shows, for screen readers; dates and range are added. */
  chartLabel: 'Daily APR of this position',
  /** The heading of the bonus rewards section. */
  rewardsHeading: 'Bonus rewards',
  /** The hint next to the bonus rewards heading (hidden on screens narrower than 600 px). */
  rewardsHint: 'per program, for the whole pool',
  /** The bonus table's column headings, in order (the first is hidden on screens narrower than 600 px). */
  rewardsColumns: ['Program', 'Pays today', 'We count', 'Ends'] as readonly string[],
  /** The paragraph under the bonus table. */
  rewardsExplainer:
    "A bonus can be a one-day promotion or a program renewed for months, and today's rate does not tell them apart. So each one counts for the part of a 30-day window it is backed by: the days of the last 30 it paid at least today's rate, or the days of the next 30 it is funded for, whichever is more. A program paid all month counts in full; a new one-day promotion counts for about a thirtieth.",
  /** The heading of the notes section. */
  notesHeading: 'Before you open it',
  /** The heading of the position panel. */
  positionHeading: 'Your position',
  /** The pill next to the position heading. */
  positionPill: 'Preview',
  /** The label of the amount field. */
  amountLabel: 'You deposit',
  /** The label of the leverage slider. */
  leverageLabel: 'Leverage',
  /** The label of the net APR figure of the position. */
  netApr: 'Net APR',
  /** Under the net APR, which is a little lower than the page's headline: the position's own money moves the rates. */
  netAprNote: 'with your own money in the pools',
  /** The label of the yearly earnings of the position. */
  earnYear: 'You earn a year',
  /** The label of the one-time opening cost. */
  openingCost: 'Opening cost',
  /** The label of when the loop overtakes a plain deposit. */
  payback: 'Beats a plain deposit',
  /** The payback of a loop that costs nothing to open and close. */
  paybackAtOnce: 'from the first day',
  /** The payback of a loop that pays no more than the deposit. */
  paybackNever: 'not at these rates',
  /** In place of a figure we do not give: the amount does not fit. */
  noFigure: '—',
  /** The label of the health factor. */
  healthFactor: 'Health factor',
  /** The note under the health factor. */
  healthNote: 'liquidation at 1.00',
  /** The note under the health factor at ×1. */
  healthNoLoan: 'no loan, nothing to liquidate',
  /** An income that is there but rounds to no cent. */
  underCent: 'less than $0.01',
  /** The heading of the list of piles of coins per app. */
  spreadHeading: 'Where the money sits',
  /** The line under the buttons that open the apps. */
  openFine: 'We only calculate. Opening the loop from this page comes later.',
  /** The mark of a hint that explains a figure on hover or focus. */
  hintMark: '?',
  /** The label of the net row of the result's parts. */
  keep: 'You keep',
} as const;

/** The <title> of the old address /loop?s=<id> before its loop is known. */
export const OLD_ADDRESS_TITLE = withSite('A loop on Sui, taken apart');

/** The meta description of the old address /loop?s=<id>, which stays out of search. */
export const OLD_ADDRESS_DESCRIPTION =
  'How one loop across Sui lending apps works, what it pays at each leverage and how close it sits to liquidation. Fresh blockchain data.';

/** What the old address says without scripts: it cannot find its loop then. */
export const OLD_ADDRESS_NOSCRIPT = {
  /** The sentence, before the link. */
  text: 'This old loop address needs JavaScript to find its loop.',
  /** The link after it. */
  linkText: 'See all loops.',
  /** Where the link leads. */
  href: '/',
} as const;
