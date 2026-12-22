import { withSite } from '../../data/seo.ts';

/**
 * The words of the home page: head tags, the hero, how a loop works, what can go wrong, what comes
 * next, the way to the deposit rates and the fixed words of a family's block.
 */

/** The home page's `<title>`. */
export const HOME_TITLE = withSite('Sui lending rates and looping yields, compared');

/** The home page's meta description. */
export const HOME_DESCRIPTION =
  'Sui lending rates compared: what a coin earns deposited or looped on NAVI, Suilend, Scallop and more. Fresh data, risks up front, no wallet needed.';

/** The hero's words. */
export interface HeroCopy {
  /** The small line above the headline. */
  eyebrow: string;
  /** The headline's first words, one by one so that each can be animated. */
  headline: readonly string[];
  /** The headline's last words, the accented part. */
  accent: readonly string[];
  /** The whole headline as one text: `headline` then `accent`, joined by spaces. */
  title: string;
  /** The paragraph under the headline. */
  lead: string;
}

const HEADLINE = ['Make', 'your', 'coins'];
const ACCENT = ['work', 'harder.'];

/** The home page's hero: eyebrow, headline and lead paragraph. */
export const HERO: HeroCopy = {
  eyebrow: 'Loops on Sui, compared',
  headline: HEADLINE,
  accent: ACCENT,
  title: [...HEADLINE, ...ACCENT].join(' '),
  lead: 'Every loop across Sui lending apps, worked out from fresh blockchain data. Pick what you hold to compare what each one pays and how close it sits to liquidation.',
};

/** Why a family of one coin has a plain deposit on the home page: `soloReason`, short enough for one line of a story in three columns. */
export const SOLO_LINE = 'No coin of its price to loop with.';

/** One step of "How a loop works". */
export interface LoopStep {
  /** The step's number, from 1. */
  number: number;
  /** The step's heading. */
  title: string;
  /** The step's explanation. */
  text: string;
}

/** The heading of the steps section. */
export const HOW_HEADING = 'How a loop works';

/** The three steps of a loop, in order. */
export const STEPS: readonly LoopStep[] = [
  { number: 1, title: 'Deposit', text: 'Your coins go into a lending app and start earning interest, like any deposit.' },
  {
    number: 2,
    title: 'Borrow against them',
    text: 'The app lends you a similar coin, for example another stablecoin, at a rate lower than your deposit earns.',
  },
  {
    number: 3,
    title: 'Put the loan to work',
    text: 'It is deposited too: in the same app, or in another one that pays more. The gap between the rates, repeated, is the extra return.',
  },
];

/** One of the four risks of a loop. */
export interface LoopRisk {
  /** The risk's heading. */
  title: string;
  /** The risk's explanation. */
  text: string;
  /** The icon as SVG path data in a 24 by 24 box, drawn as strokes; decoration, may be replaced. */
  iconPaths: readonly string[];
}

/** The heading of the risks section. */
export const RISKS_HEADING = 'What can go wrong';

/** The paragraph under the risks heading. */
export const RISKS_LEAD = 'A loop earns more because it takes on more. These are the four things to know.';

/** The four risks, in order. */
export const RISKS: readonly LoopRisk[] = [
  {
    title: 'Liquidation',
    text: 'If your deposited coin loses value against the borrowed one, the app sells part of your deposit at a penalty. Every option shows how far it is from that point.',
    iconPaths: ['M12 3 2.500 20h19L12 3z', 'M12 10v4.500', 'M12 17.300v.200'],
  },
  {
    title: 'Rates move',
    text: 'Both rates change every few minutes. A loop that pays today can cost money next week. Check back, or pick a wider margin.',
    iconPaths: ['M3 16l5-5 4 3 9-9', 'M15 5h6v6'],
  },
  {
    title: 'Rewards end',
    text: 'Bonus rewards can stop at any time. We show how much of each result depends on them.',
    iconPaths: ['M12 3C8 8 6 11 6 14a6 6 0 0 0 12 0c0-3-2-6-6-11z'],
  },
  {
    title: 'It costs to open',
    text: 'Borrow fees and swaps take a little at the start. A position held for a few days may not earn it back.',
    iconPaths: ['M3.500 12a8.500 8.500 0 1 0 17 0a8.500 8.500 0 1 0-17 0', 'M12 7v5l3 2'],
  },
];

/** The note under the risks: a feature not built yet. */
export const COMING_NEXT = {
  /** The note's label. */
  label: 'Coming next',
  /** What is coming. */
  text: 'Open a loop in one transaction',
} as const;

/** The closing call to action: a way to the plain deposit rates. */
export const CALL_TO_ACTION = {
  /** The question above the button. */
  heading: 'Prefer to keep it simple?',
  /** The button's words. */
  label: 'Compare plain deposit rates',
  /** Where the button leads. */
  href: '/earn',
} as const;

/** The fixed words of a group block. */
export const GROUP_BLOCK_WORDS = {
  /** In front of the leverage; dropped in a block narrower than 250 px. */
  leveragePrefix: 'up to ',
  /** Above the rate (beside it in compact blocks); dropped in a block narrower than 170 px. */
  aprBefore: 'Up to',
  /** After the rate and its % sign; dropped in compact blocks and in blocks narrower than 170 px. */
  aprAfter: 'APR',
} as const;

/** Shown instead of the blocks when no group has a loop worth a block. */
export const GROUPS_EMPTY_TEXT = 'No loop pays more than a plain deposit right now. Rates change every few minutes: check back later.';
