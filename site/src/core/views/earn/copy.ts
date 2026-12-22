import { LARGE_DEPOSIT_TEXT } from '../../data/deposit-size.ts';
import { withSite } from '../../data/seo.ts';

/**
 * The words of the deposit rates page (/earn) and the coin pages (/earn/<slug>): head tags, headings,
 * labels and table captions.
 */

/** The page's head tags. */
export const EARN_PAGE = {
  /** The document title. */
  title: withSite('Sui lending rates: deposit yields compared'),
  /** The meta description. */
  description: 'Sui lending rates for every coin: where a deposit earns the most on NAVI, Suilend, Scallop and more. Read from the chain every few minutes, no wallet.',
  /** True: search engines may index it (every coin's offers are printed in the page). */
  index: true,
} as const;

const HEADLINE: readonly string[] = ['Put', 'your', 'coins', 'where', 'they'];
const ACCENT: readonly string[] = ['earn', 'the', 'most.'];

/** The hero's words. */
export const EARN_HERO = {
  /** The small line above the headline. */
  eyebrow: 'Deposit rates on Sui, compared',
  /** The headline's first words, in order. */
  headline: HEADLINE,
  /** The headline's last words, the accented part, in order. */
  accent: ACCENT,
  /** The whole headline as one text: the first words, then the accented ones, joined by spaces. */
  headlineText: [...HEADLINE, ...ACCENT].join(' '),
  /** The lead paragraph under the headline. */
  lead: 'The same coin earns very different interest on different Sui lending apps. We read the rates straight from the blockchain every few minutes and show the best place for yours.',
  /** The main button: jumps to the finder. */
  primaryAction: { label: 'Find my best rate', href: '#finder' },
  /** The second, quieter link: the loops page. */
  secondaryAction: { label: 'Or earn more with a loop', href: '/' },
  /** Three short promises under the buttons, in order. */
  trust: ['No wallet needed', 'We never hold your coins', 'Free'] as readonly string[],
} as const;

/** The id of the finder's block: the target of `#finder` links (the hero button). */
export const FINDER_ANCHOR = 'finder';

/** The home page's list of the rate cards. */
export const EARN_RATES_SECTION = {
  /** The list's heading. */
  heading: 'Best rates right now',
} as const;

/** One step of "Three steps, no sign-up": a title and its text. */
export interface EarnStep {
  /** The step's number, shown beside it: 1, 2, 3. */
  number: number;
  /** The step's title. */
  title: string;
  /** The step's sentence(s). */
  text: string;
}

/** The steps section. */
export const EARN_STEPS = {
  /** The section heading. */
  heading: 'Three steps, no sign-up',
  /** The steps in order. */
  steps: [
    { number: 1, title: 'Pick your coin', text: 'Tell us what you hold and how much. No account and no wallet connection.' },
    {
      number: 2,
      title: 'See what it really pays',
      text: 'One number per app, in plain percent a year and in coins you would earn. Interest and bonus rewards are shown apart.',
    },
    { number: 3, title: 'Deposit where it pays', text: 'We send you to the lending app itself. Your coins never pass through us.' },
  ] as readonly EarnStep[],
} as const;

/** One reason of "Why you can trust the number": a title and its text. */
export interface EarnReason {
  /** The reason's title. */
  title: string;
  /** The reason's sentences. */
  text: string;
}

/** The trust section. */
export const EARN_REASONS = {
  /** The section heading. */
  heading: 'Why you can trust the number',
  /** The reasons in order. */
  reasons: [
    {
      title: 'Fresh from the chain',
      text: "Rates come from the lending apps' own smart contracts every few minutes. Nothing is copied from their websites.",
    },
    {
      title: 'Room actually left',
      text: 'A great rate is no use if the pool is full. We show how much can still be deposited before you go there.',
    },
    {
      title: 'Rewards in plain sight',
      text: 'Bonus rewards can end at any time. We count them, and always show them apart from regular interest.',
    },
  ] as readonly EarnReason[],
} as const;

/** The band at the end of the page that points to the loops. */
export const EARN_CTA = {
  /** The band's heading. */
  heading: 'The same coins can earn more in a loop.',
  /** The button: the loops page. */
  action: { label: 'Compare loops', href: '/' },
} as const;

/** The finder's fixed words, around the numbers of `FinderView`. */
export const FINDER_TEXT = {
  /** The label of the amount field. */
  amountLabel: 'I have',
  /** The accessible name of the group of coin buttons. */
  choicesLabel: 'Coin',
  /** The line above the best rate. */
  bestLabel: 'Best place right now',
  /** Between the best rate and the app's name: "75.72% a year on NAVI". */
  aYearOn: 'a year on',
  /** Before the earned amount: "You would earn about 52.34 USDC a year (≈ $52.34)". */
  earnBefore: 'You would earn about',
  /** After the earned amount, before the dollars in brackets. */
  earnAfter: 'a year',
  /** Beside an app's name in the list: its pool takes any amount. */
  noLimit: 'no deposit limit',
  /** Beside an app's name in the list, before the dollars its pool still takes. */
  roomLeft: 'room left',
} as const;

/** The rate cards' fixed words. */
export const RATE_CARD_TEXT = {
  /** Between a card's rate and its app's name. */
  aYearOn: 'a year on',
} as const;

/** The rate board in the bank's window at the head of /earn: words only, the rows come from the rate cards. */
export const RATE_BOARD = {
  /** Lettered on the bank's frieze, and the board's name for screen readers. */
  title: 'Today’s best rates on Sui',
  /** Shown on the board when no coin has an offer. */
  empty: 'No offers right now',
  /** Read by screen readers after the highest rate, which the board marks in blue. */
  highest: 'highest',
} as const;

/** The coin pages' words. */
export const COIN_PAGE_TEXT = {
  /** The crumbs' first step and the way back: the deposit rates page. */
  crumbsHome: 'Deposit rates',
  /** Where the first crumb leads. */
  crumbsHomeHref: '/earn',
  /** The heading over the coin's offers, before the coin's name. */
  offersHeading: "Every app's offer for",
  /** The link to the finder with the coin picked. */
  finder: (symbol: string) => `What your ${symbol} would earn`,
  /** The heading over the loops from the coin. */
  loopsHeading: (symbol: string) => `Earn more on ${symbol} with a loop`,
  /** Under the loops' heading. */
  loopsLead: 'A loop borrows against your deposit to earn on more of it. It can be liquidated if prices move.',
  /** The heading in place of `loopsHeading` for a coin no loop can hold; `soloReason` stands under it. */
  looplessHeading: (symbol: string) => `Why there is no ${symbol} loop`,
  /** When no loop from the coin pays. */
  loopsNone: (symbol: string) => `No loop that starts from ${symbol} pays right now.`,
  /** The heading over the apps' profiles. */
  appsHeading: 'The apps behind these rates',
  /** Under the apps' heading. */
  appsLead: 'Who runs each app, its audits, admin keys and past incidents.',
  /** The link back to the coin's table among all coins. */
  back: 'Every coin on one page',
  /** The link to what borrowing the coin costs. */
  borrow: (symbol: string) => `What borrowing ${symbol} costs`,
  /** When a refresh no longer has the coin offered by two apps. */
  gone: (symbol: string) => `${symbol} is no longer offered by two apps.`,
} as const;

/** The section of every coin's table on /earn. */
export const EARN_COINS_SECTION = {
  /** The section's id. */
  id: 'coins',
  /** The section heading. */
  heading: 'Every coin, every app',
  /** The line under the heading. */
  lead: 'Each coin with what every lending app pays for it: interest, bonus rewards, room left and when the rewards end. A large deposit lowers the rate it gets, so each table also says what $100K would earn.',
  /** The link from a coin's table to its own page, after the coin's name (which keeps its case inside the link's capitals). */
  pageLinkAfter: ' deposit rates',
} as const;

/** The words of an offer table's columns. */
export const OFFER_TABLE_TEXT = {
  app: 'App',
  interest: 'Interest',
  rewards: 'Bonus rewards',
  growth: 'Price growth',
  total: 'Rate a year',
  room: 'Room left',
  /** What a deposit of `LARGE_DEPOSIT_USD` gets. */
  large: `At ${LARGE_DEPOSIT_TEXT}`,
  noRoom: 'no room',
  ends: 'Rewards end',
  noLimit: 'No limit',
  none: '—',
  /** A reward program that states no end. */
  noEnd: 'no set end',
  caption: (symbol: string) => `Deposit rates for ${symbol} on every Sui lending app, best first`,
} as const;
