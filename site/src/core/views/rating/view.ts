import { levelOf, pointsText, trustScoreOf, type SiteProfiles, type SiteRates, type TrustScore } from '../../backend.ts';
import { appPageIds, lookOf } from '../../data/apps.ts';
import { stamp, type DatedText } from '../../data/format.ts';
import { BATTERY_LEVELS, lossesOf, scoreText } from '../apps/battery.ts';
import { link, list, p, type ProseSection, type Run } from '../prose.ts';
import { RATING_PAGE, RULES_SINCE, RATING_RULES } from './copy.ts';

/**
 * /apps/rating: how the apps' rating is made, in words, with every app's points and what costs
 * them. The figures come from the same profiles and rates as the apps pages, so the page is dated by
 * the profiles' read. No markup and no React, so the social posts read it too.
 */

/** One app's rating as the page and llms.txt state it. */
export interface RatedApp {
  id: string;
  name: string;
  /** Its profile page: "/apps/navi". */
  href: string;
  score: TrustScore;
  /** "Strong". */
  level: string;
  /** "79 of 100". */
  scoreText: string;
  /** What costs it points, in words, the most first: "−10 One key can change its settings, at once (admin keys)". */
  losses: string[];
}

/** Every app with a profile, rated, the highest first (ties by name). */
export function ratedApps(profiles: SiteProfiles, rates: Pick<SiteRates, 'legs' | 'vaults'>): RatedApp[] {
  const pages = new Set(appPageIds());
  return profiles.protocols
    .map((profile) => {
      const score = trustScoreOf(profile, profiles.suiTvl, rates, profiles.updatedAtMs);
      return {
        id: profile.id,
        name: lookOf(profile.id, profile).name,
        href: pages.has(profile.id) ? `/apps/${profile.id}` : '/apps',
        score,
        level: BATTERY_LEVELS[levelOf(score.total)].label,
        scoreText: scoreText(score.total),
        losses: lossesOf(score).map((loss) => `${loss.pointsText} ${loss.text}${loss.unknown ? ' (not known)' : ''} (${loss.factor.toLowerCase()})`),
      };
    })
    .sort((a, b) => b.score.total - a.score.total || a.name.localeCompare(b.name));
}

export interface RatingView {
  kicker: string;
  heading: string;
  /** "As of <time>, we rate the 10 apps ..." with the profiles' time. */
  lead: DatedText;
  contentsHeading: string;
  sections: ProseSection[];
}

/** The method page: its lead and its sections, with every app's points as of the profiles' read. */
export function ratingView(profiles: SiteProfiles, rates: Pick<SiteRates, 'legs' | 'vaults'>): RatingView {
  const apps = ratedApps(profiles, rates);
  const factorNames = RATING_RULES.map((factor) => factor.name.replace(/ \(.*\)$/, '').toLowerCase());
  const row = (app: RatedApp): Run[][] => [
    [link(app.name, app.href)],
    [`${app.score.total}, ${app.level}`],
    ...app.score.factors.map((factor) => [pointsText(factor.points)]),
  ];
  return {
    kicker: 'Apps · Method',
    heading: RATING_PAGE.heading,
    lead: {
      before: 'As of ',
      atMs: profiles.updatedAtMs,
      after: `, we rate the ${apps.length} apps we track on Sui out of 100 points, on seven open factors: ${factorNames.slice(0, -1).join(', ')} and ${factorNames.at(-1)}. Below are the rules, every app's points and what costs each app its points. It is our own opinion, not the final word.`,
    },
    contentsHeading: 'On this page',
    sections: [
      {
        id: 'points',
        heading: "Every app's points",
        blocks: [
          {
            kind: 'table',
            caption: `Points per factor, as of ${stamp(profiles.updatedAtMs)}`,
            head: ['App', 'Points', ...RATING_RULES.map((factor) => `${factor.short} (${factor.max})`)],
            rows: apps.map(row),
          },
          p(
            'Keys: admin keys. Record: track record. Security: security reviews. Liquidity: withdrawals for a vault provider. Size: size and stability. Prices: price sources, or who sets the share price for a vault provider. Points are rounded to one decimal; the total adds them up unrounded and rounds it.',
          ),
        ],
      },
      {
        id: 'losses',
        heading: 'What costs each app points',
        blocks: [
          list(...apps.map((app): Run[] => [link(app.name, app.href), `, ${app.level}, ${app.scoreText}: `, app.losses.length === 0 ? 'loses no points.' : `${app.losses.join('; ')}.`])),
          p('A loss marked "not known" is a fact we could not find or read: it costs half of its points, so a missing fact neither sinks an app nor lifts it.'),
        ],
      },
      {
        id: 'levels',
        heading: 'The three levels',
        blocks: [list(...([3, 2, 1] as const).map((level): Run[] => [`${BATTERY_LEVELS[level].label}: ${BATTERY_LEVELS[level].text}`]))],
      },
      {
        id: 'factors',
        heading: 'The seven factors',
        blocks: [
          p('Each factor has its points at most; together they make 100. A fact we could not find or read gets half of its points and is shown as not known.'),
          list(...RATING_RULES.map((factor): Run[] => [`${factor.name}, ${factor.max} points. ${factor.rule}`])),
        ],
      },
      {
        id: 'sources',
        heading: 'Where the facts come from',
        blocks: [
          list(
            ['Money held, its history, fees, income, incidents and the age of each team: ', link('DefiLlama', 'https://defillama.com'), ', read daily; for DeepBook Margin and Volo, money held is our own daily read of the chain.'],
            ['Who holds the admin keys and what they changed: read from the Sui chain, daily.'],
            ['Liquidity and withdrawals: our own reads of each pool and vault, every few minutes.'],
            ["Audits, bug bounties, timelocks, public source code and incidents DefiLlama does not list: kept by hand from the app's own documents, its code repository, the bounty platform or the news, each with its link on the app's profile."],
          ),
          p('The points are worked out again each time the pages are rebuilt, every few hours.'),
        ],
      },
      {
        id: 'changes',
        heading: 'Changes to these rules',
        blocks: [
          p(
            `These rules apply from ${RULES_SINCE}. Before, admin keys were shown but not scored, the rating had six factors, and the apps showed a level without saying what cost them points.`,
          ),
        ],
      },
      {
        id: 'not-advice',
        heading: 'Our opinion, not the final word',
        blocks: [
          p(
            'This rating is our own opinion: one way of reading open data, with factors and weights we chose. We do not claim it is the final word on any app. Others may weigh the same facts differently, and we will change these rules when we find a better way, saying so on this page.',
          ),
          p(
            "It is not advice and not an audit. A high rating does not make a deposit safe, and a low one does not say an app will fail. Each app's profile shows the facts behind its points: ",
            link('the apps', '/apps'),
            '.',
          ),
        ],
      },
    ],
  };
}

/** The lines of llms.txt that state each app's rating, the highest first. */
export function ratingLlmsLines(at: (path: string) => string, profiles: SiteProfiles, rates: Pick<SiteRates, 'legs' | 'vaults'>): string[] {
  return ratedApps(profiles, rates).map((app) => {
    const top = app.losses.slice(0, 3).join('; ');
    return `- [${app.name}](${at(app.href)}): ${app.level}, ${app.scoreText}${top ? `; loses most for: ${top}` : ''}`;
  });
}
