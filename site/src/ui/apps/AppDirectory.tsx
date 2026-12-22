import { shortUsd, type SiteProfiles } from '../../core/backend.ts';
import { useProfiles } from '../../core/data/store.ts';
import { APPS_LIST_COPY } from '../../core/views/apps/copy.ts';
import { useAppList } from '../../core/views/apps/hooks.ts';
import { appSharesView, type AppCardView } from '../../core/views/apps/list.ts';
import { changeText, lastDays } from '../../core/views/apps/series.ts';
import { shareText, type AllocationView } from '../../core/views/vaults.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { typeset } from '../../lib/typeset.ts';
import AllocationBar from '../../viz/AllocationBar.tsx';
import TvlSpark from '../../viz/TvlSpark.tsx';
import { AppIcon } from '../Logo.tsx';
import TrustBlocks from '../TrustBlocks.tsx';
import './AppDirectory.css';
import '../Type.css';

/**
 * The apps directory's islands, both following the profiles file (the directory also the rates and
 * the clock every minute, through core's `useAppList`):
 *
 * - `AppShares`: the money held by the tracked lending apps as one stacked bar (core's
 *   `appSharesView`), each app a part with its share, the key linking to the profiles;
 * - `AppDirectory` (default): the apps by kind (the kind's title and sentence), largest first, each
 *   entry a company-report line and one link to the profile: the logo and name (the name flies
 *   into the profile's headline on the way there), the level as three ink blocks with its name and plain meaning, the facts, and
 *   the money held over a year as a small halftone area with its change. On a phone an entry is the
 *   name, the blocks, what is held and its change over the year, and what costs it points (the other
 *   facts and the area are the profile's).
 *
 * Each is given only what it reads (core's `appSharesProps` and `appListProps`), so the page does
 * not carry the profiles file twice:
 *
 *   <AppShares client:load initialProfiles={appSharesProps(profiles)} />
 *   <AppDirectory client:load initialProfiles={appListProps(profiles)} />
 */

/** Design words of the directory (facts and sentences are the core's). */
const APP_DIRECTORY_WORDS = {
  sharesLabel: (usd: string) => `Money held by the lending apps we track: ${usd}`,
  year: 'Held, last year',
  yearChange: (text: string) => `${text} over the year`,
  oneDay: 'One day on record: no line yet',
} as const;

const YEAR = 365;

/** The head's box: each app's share of the money held. */
export function AppShares({ initialProfiles }: { initialProfiles: SiteProfiles }) {
  const cards = appSharesView(useProfiles(initialProfiles));
  const total = cards.reduce((sum, card) => sum + card.tvlUsd, 0);
  if (cards.length === 0 || total <= 0) return null;
  const parts: AllocationView[] = cards.map((card) => ({
    app: card.id,
    name: `${card.name} ${shortUsd(card.tvlUsd)}`,
    href: card.href,
    color: card.color,
    share: card.tvlUsd / total,
    shareText: shareText(card.tvlUsd / total),
    target: 0,
    secondary: false,
  }));
  return <AllocationBar label={APP_DIRECTORY_WORDS.sharesLabel(shortUsd(total))} parts={parts} className="appshares" />;
}

function Entry({ card, series }: { card: AppCardView; series: Array<[number, number]> }) {
  const year = lastDays(series, YEAR);
  const change = year.length >= 2 ? changeText(series, YEAR, card.tvlUsd) : null;
  return (
    <li className={`appentry appentry--${card.battery.level}`}>
      <div className="appentry__who">
        <h3 className="appentry__name">
          {/* The logo and the name are the one link, stretched over the whole entry. */}
          <a href={card.href}>
            <AppIcon protocol={card.icon} size="l" decorative />
            <span data-shared-name={`app-${card.id}`}>{card.name}</span>
          </a>
        </h3>
      </div>
      <div className="appentry__level">
        <TrustBlocks battery={card.battery} className="appentry__blocks" />
        <div className="appentry__meaning">
          {card.losses.length === 0 ? (
            <p>{APPS_LIST_COPY.losesNothing}</p>
          ) : (
            <>
              <p className="appentry__loses">{APPS_LIST_COPY.losesFor}:</p>
              <ul className="appentry__losses" role="list">
                {card.losses.map((text, i) => (
                  <li key={i}>{typeset(text)}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
      <dl className="appentry__facts">
        {card.facts.map((fact) => (
          <div key={fact.key} className={`appentry__fact appentry__fact--${fact.key}`}>
            <dt>{fact.label}</dt>
            <dd className={fact.numeric ? 'is-figure' : ''}>{fact.text}</dd>
          </div>
        ))}
      </dl>
      <div className="appentry__year">
        <p className="appentry__year-label">
          <span className="appentry__year-words">{APP_DIRECTORY_WORDS.year}</span>
          {/* The space keeps the words apart in the page's text; the flex row ignores it. */}
          {change && <> <span className="appentry__change">{APP_DIRECTORY_WORDS.yearChange(change)}</span></>}
        </p>
        <TvlSpark series={year} label={`${card.name}, ${APP_DIRECTORY_WORDS.year.toLowerCase()}`} emptyText={APP_DIRECTORY_WORDS.oneDay} />
      </div>
    </li>
  );
}

export default function AppDirectory({ initialProfiles }: { initialProfiles: SiteProfiles }) {
  const view = useAppList(pageRates(), initialProfiles);
  const profiles = useProfiles(initialProfiles);
  return (
    <div className="appdir">
      {view.groups.map((group) => (
        <section key={group.category} className="appdir__group" aria-labelledby={`apps-${group.category}`}>
          <div className="appdir__top">
            <h2 className="headline headline--band" id={`apps-${group.category}`}>
              {group.title}
            </h2>
            <p className="appdir__text">{group.text}</p>
          </div>
          <ol className="appdir__list" role="list">
            {group.cards.map((card) => (
              <Entry key={card.id} card={card} series={profiles.protocols.find((profile) => profile.id === card.id)?.tvl ?? []} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
