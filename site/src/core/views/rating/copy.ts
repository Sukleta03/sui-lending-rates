import { TRUST_MAX } from '../../backend.ts';
import { withSite } from '../../data/seo.ts';
import { RATING_METHOD_LINK } from '../apps/battery.ts';

/**
 * The words of /apps/rating, how the apps' rating is made: its head tags and the rule of each factor.
 * The rules are src/site/trust.ts's: change the words here with them.
 */

/** Head tags of the method page. No figures: they would go stale between builds. */
export const RATING_PAGE = {
  path: RATING_METHOD_LINK.href,
  title: withSite('How we rate Sui lending apps: rules and points'),
  description: "Our own 100-point rating of Sui lending apps and vaults, an opinion and not the final word: seven open factors, their rules, every app's points.",
  /** The page's heading, also the words of links to it. */
  heading: RATING_METHOD_LINK.label,
  /** True: the page is in search. */
  index: true,
} as const;

/** The day these rules took effect, as the page states it. */
export const RULES_SINCE = '12 Dec 2026';

/** The factors in words, in the order of the score, each with its points at most and its rule. */
export const RATING_RULES: Array<{ key: keyof typeof TRUST_MAX; name: string; short: string; max: number; rule: string }> = [
  {
    key: 'control',
    short: 'Keys',
    name: 'Admin keys',
    max: TRUST_MAX.control,
    rule:
      "Who can change the app's settings (10) and who can replace its code (10), each judged by its weakest signer: one key 0, two signatures 5, three or more signatures 8, and 2 more when such changes wait in a timelock. Keys that can only pause the app or keep its balances in step are left out. A key holder whose signers we could not read is not known: with one, that part gets half (5) at most, unless a known key already scores lower. No signer read at all: half.",
  },
  {
    key: 'record',
    short: 'Record',
    name: 'Track record',
    max: TRUST_MAX.record,
    rule:
      'Age (10), full at three years live; a team that ran an earlier product counts its years at half, where that gives more. Incidents of the last three years (10): each one in the app costs 4, and 1 more for every 1% of its TVL lost, net of what was returned or covered; one in another product of the same team, or in the app on another chain, costs 2.',
  },
  {
    key: 'reviews',
    short: 'Security',
    name: 'Security reviews',
    max: TRUST_MAX.reviews,
    rule:
      'Audit firms (8): three or more 8, two 6, one 3, none 0; reports that name no firm count as one firm together. Bug bounty (4): all 4 at a top reward of $100K or more, in proportion below; a bounty with no stated top reward 2. Public source code (3); not known: half.',
  },
  {
    key: 'liquidity',
    short: 'Liquidity',
    name: 'Liquidity (withdrawals for a vault provider)',
    max: TRUST_MAX.liquidity,
    rule:
      "Whether a deposit can be withdrawn now, pool by pool: a pool with a quarter or more of its deposits not lent out counts in full, a tighter one in proportion, weighted by the dollars in each. For a vault provider, how fast money can leave its vaults: a vault that pays at once counts in full, and where we read how much can leave it now, it is judged like a pool. One that queues withdrawals for its operator with no deadline on chain counts half. No pool or vault large enough for this site to list: half.",
  },
  {
    key: 'size',
    short: 'Size',
    name: 'Size and stability',
    max: TRUST_MAX.size,
    rule:
      "Money held (9), on a log scale: $1M or less 0, $1B or more 9. Its change over 90 days against the change of all of Sui (6): all 6 when it kept up with the chain, 0 when it fell to half of where the chain's move would have put it. Under 90 days of its TVL known: half.",
  },
  {
    key: 'oracles',
    short: 'Prices',
    name: 'Price sources (share price for a vault provider)',
    max: TRUST_MAX.oracles,
    rule: "One price source 5, two 8, three or more 10. For a vault provider, who sets the share price: worked out on chain from what the vault holds 10, posted by the vault's operator 5, also when only some of its vaults work that way.",
  },
  {
    key: 'income',
    short: 'Income',
    name: 'Income',
    max: TRUST_MAX.income,
    rule: 'What the app kept from fees over 30 days, on a log scale: $10K or less 0, $1M or more 5. Not reported: half.',
  },
];
