import type { SiteProfile } from '../../backend.ts';
import { withSite } from '../../data/seo.ts';

/**
 * The words of the apps pages (the list of apps and one app's profile): head tags, headings, panel
 * texts and credits. The rating's own words are in battery.ts.
 */

/** A link that opens in a new tab (target _blank, rel noopener noreferrer). */
export interface ExternalLink {
  /** The link text. */
  label: string;
  /** The address. */
  href: string;
}

/** Head tags of the apps list page. */
export const APPS_LIST_META = {
  /** The page title. */
  title: withSite('Sui lending protocols: TVL, audits, admin keys'),
  /** The meta description. */
  description: 'The apps on Sui we track, side by side: money held, audits, incidents, liquidity, who holds the admin keys and what they changed.',
  /** True: search engines may index the page (in a build with the site's address). */
  index: true,
} as const;

/** DefiLlama, credited where its incident summaries and the app logos are shown. */
export const DEFILLAMA_CREDIT: ExternalLink = { label: 'DefiLlama', href: 'https://defillama.com' };

/** The credit line of the logos and of the incident summaries, before DefiLlama's name. */
export const CREDIT_WORDS = {
  /** Under the apps list, whose entries show the logos. */
  logos: 'Logos: ',
  /** Under a profile, whose head shows the logo. */
  logo: 'Logo: ',
  /** Under the incidents of a profile. */
  incidents: 'Incident summary: ',
  /** The same beside incidents that carry a source of their own. */
  otherIncidents: 'Summary of the incident without a source link: ',
} as const;

/** The apps list page's heading and lead. */
export const APPS_LIST_COPY = {
  /** The page heading. */
  title: 'Apps',
  /** The lead paragraph under the heading. */
  lead: "Where your deposit goes, in facts: each app's size and how it moved, whether you can withdraw now, its audits and incidents, who holds its admin keys and what they changed. The three blocks are our rating out of 100 on seven open factors: admin keys, track record, security reviews, liquidity, size, price sources and income. Each app says what costs it points.",
  /** Before the losses an app card names. */
  losesFor: 'Loses points for',
  /** Said on a card that loses no points. */
  losesNothing: 'Loses no points.',
} as const;

/** Section titles and texts of the kinds of apps, in the order they are shown. */
export const APP_CATEGORIES: Record<SiteProfile['category'], {
  /** The section title. */
  title: string;
  /** The sentence under it. */
  text: string;
}> = {
  lending: { title: 'Lending', text: 'Apps where you deposit coins for interest and others borrow them.' },
  vaults: { title: 'Vaults', text: 'Apps that put your deposit to work for you and pay you a share of what it earns.' },
};

/** True: profile pages may be indexed. A page of an app with no profile stays out (`appPageIndexed`). */
export const APP_PAGE_INDEX = true;

/** What the profile page says when the app has no profile. */
export const APP_MISSING = {
  /** The sentence. */
  text: 'No profile of this app right now.',
  /** The link after it. */
  linkText: 'See the apps.',
  /** Where the link goes. */
  href: '/apps',
} as const;

/** The breadcrumb trail's accessible name (aria-label of its nav). */
export const CRUMBS_LABEL = 'Where you are';

/** The separator shown between breadcrumb steps (hidden from screen readers). */
export const CRUMBS_SEPARATOR = '→';

/** The panel texts of the profile page. */
export const APP_PAGE_COPY = {
  /** Heading of the rating's factors. */
  factorsTitle: 'What the rating looks at',
  /** Fine print under the rating's legend. */
  factorsFine: 'The rating is our own opinion of these facts, not the final word and not advice. Liquidity is read every few minutes; the rest is refreshed daily. What is not known gets half of its points.',
  /** The same for a vault provider, whose withdrawals stand in for liquidity. */
  vaultFactorsFine: 'The rating is our own opinion of these facts, not the final word and not advice. Withdrawals are read every few minutes; the rest is refreshed daily. What is not known gets half of its points.',
  /** Heading of what costs the app points. */
  lossesTitle: 'Where it loses points',
  /** Beside a loss that comes from a fact not known. */
  unknownWord: 'not known',
  /** Said when the app loses nothing. */
  lossesEmpty: 'It loses no points.',
  /** Label of the chain's 90-day change next to the ranges. */
  chainLabel: 'All of Sui, 90 days',
  /** Heading of the changes feed. */
  changesTitle: 'Recent admin changes',
  /** Hint next to it. */
  changesHint: 'From the chain, last 180 days',
  /** Said when no change is read. */
  changesEmpty: 'No admin change read yet.',
  /** Fine print under the changes feed. */
  changesFine:
    "Transactions signed with the app's admin keys. The descriptions are ours and say what the setting does; the transaction shows exactly what was called. Old and new values are not shown yet.",
  /** The button that folds the feed back. */
  changesFewer: 'Show fewer',
  /** Heading of the pools. */
  poolsTitle: 'Can you withdraw?',
  /** Hint next to it. */
  poolsHint: 'Read from the chain',
  /** Explanation above the pools. */
  poolsText:
    'A deposit comes back only from money not lent out. A pool with little free can make you wait until loans are repaid or rates pull money in.',
  /** Heading of the audits. */
  securityTitle: 'Security reviews',
  /** Said when no audit is found. */
  securityEmpty: 'No audit found.',
  /** Said when no bug bounty is found. */
  bountyNone: 'No bug bounty found.',
  /** Heading of who can change it. */
  controlTitle: 'Who can change it',
  /** Said before the chain was read. */
  controlEmpty: 'Not read yet.',
  /** Fine print under who can change it. */
  controlFine:
    "From the chain: who signed the latest transactions made with the app's admin keys (limits, rates, pauses), and who published its current code. A multisig needs that many of its keys to sign.",
  /** Added to the fine print when a row is a role the app names. */
  controlRolesFine: " Roles such as a vault's operator are addresses the app names in its own objects; “Not read” means none of the transactions read was sent by it.",
  /** Heading of the incidents. */
  incidentsTitle: 'Incidents',
  /** Said when there is none. */
  incidentsEmpty: 'We found none. No list of incidents is complete: it does not mean there was none.',
  /** Heading of the price sources. */
  oraclesTitle: 'Price sources',
  /** Heading of a vault provider's share price and withdrawals, in place of the price sources. */
  vaultFactsTitle: 'Share price and withdrawals',
  /** Heading of money and team. */
  moneyTitle: 'Money and team',
  /** Heading of the notes. */
  notesTitle: 'Also worth knowing',
} as const;
