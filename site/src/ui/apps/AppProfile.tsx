import { Fragment, useEffect, useRef, type CSSProperties } from 'react';
import type { SiteProfiles } from '../../core/backend.ts';
import { BATTERY_DISCLAIMER } from '../../core/views/apps/battery.ts';
import type { ExternalLink } from '../../core/views/apps/copy.ts';
import { useAppProfile, useAppRates } from '../../core/views/apps/hooks.ts';
import { CHANGES_SHOWN, type ControlRowView } from '../../core/views/apps/panels.ts';
import type { AppRatesView } from '../../core/views/apps/rates.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { typeset } from '../../lib/typeset.ts';
import HistoryChart from '../../viz/HistoryChart.tsx';
import ChoiceTabs from '../ChoiceTabs.tsx';
import Flap from '../Flap.tsx';
import { InkButton, JumpLink, OpenLink } from '../Links.tsx';
import { CoinIcon, LogoName } from '../Logo.tsx';
import TrustBlocks from '../TrustBlocks.tsx';
import KeyMark from './KeyMark.tsx';
import './AppProfile.css';
import '../Type.css';

/**
 * AppProfile: an app's profile as a company report, everything from core's `useAppProfile` (rates,
 * profiles and clock refreshed every minute). The page prints the crumbs and the name; this island
 * prints the rest:
 *
 * - the fact box: the level as three big ink blocks with its name, the score out of 100, the
 *   disclaimer with the way to how the rating is made, the button to the app itself, the
 *   app's own links, and the four figures (held, lent out or, for a vault provider, its vaults on
 *   this site, 90 days, live since) as split-flap quotes;
 * - its rates: the best deposits, loans and loops, or a vault provider's vaults (`Rates`);
 * - money held: the ranges as tabs, each with its change, all of Sui's change beside them, and the
 *   day-by-day chart (HistoryChart, its highest and lowest days named); no chart under two days;
 * - where it loses points: every loss with its factor and its points, the most first (a loss to a
 *   fact not known in grey, marked so), then what the rating looks at: the seven factors with their
 *   points and facts;
 * - the admin changes as a dated wire column, with show all / fewer (show all takes the focus to the
 *   first entry it shows, show fewer keeps the button in view), the fine print;
 * - can you withdraw: every pool with a bar of what is free (under a quarter in red);
 * - the side column: who can change it (each signer setup drawn as k of n keys), security reviews
 *   and bounty, incidents (red-ruled), price sources with their source (for a vault provider: its
 *   share price and withdrawals, and the way to its vaults), money and team, notes with sources,
 *   and the logo's credit;
 * - DefiLlama credited in fine print under the incidents it summarises and for the logo;
 * - last of all, the key of the three levels with this app's marked and the rating's fine print:
 *   it only explains the verdict printed at the top, so it closes the page as a legend.
 * The page prints the answer-first lead under the name (core's `lead`), not this island.
 * It sets the document title once the profile is found. An app with no profile prints the core's
 * missing text and the way back.
 *
 *   <AppProfile client:load id="navi" name="NAVI" initialProfiles={profiles} rates={appRatesView('navi', 'NAVI', rates)} />
 */

/** Design words of the profile (facts, titles and sentences are the core's). */
const APP_PROFILE_WORDS = {
  level: 'Our reading',
  figures: 'In figures',
  ranges: 'Range of the chart',
  legend: 'The three levels of the rating',
  thisApp: 'this app',
  points: 'points',
  links: 'Links',
  noChart: 'Fewer than two days on record in this range: no line to draw yet.',
} as const;

function Out({ link, className = '' }: { link: ExternalLink; className?: string }) {
  return (
    <a className={className} href={link.href} target="_blank" rel="noopener noreferrer">
      {link.label}
    </a>
  );
}

/** A source credit in fine print: "Incident summary: DefiLlama", the source linked. */
function Credit({ credit }: { credit: { before: string; link: ExternalLink } }) {
  return (
    <p className="psection__fine pcredit">
      {credit.before}
      <Out link={credit.link} />
    </p>
  );
}

function ControlRow({ row }: { row: ControlRowView }) {
  return (
    <div className="pcontrol__row">
      <dt>{row.label}</dt>
      <dd>
        <span className="pcontrol__value">
          {row.key !== 'codeVersion' && <KeyMark signers={row.signers} />}
          <span>{row.text}</span>
        </span>{' '}
        <span className="pcontrol__detail">
          {row.detail.before}
          <a href={row.detail.href} target="_blank" rel="noopener noreferrer">
            {row.detail.linkText}
          </a>
        </span>
      </dd>
    </div>
  );
}

/** The app's rates, each leading to the site's page about it and into the app. */
function Rates({ view }: { view: AppRatesView }) {
  return (
    <section className="prates" aria-labelledby="prates-title">
      <h2 className="headline headline--band" id="prates-title">
        {view.title}
      </h2>
      <div className="prates__lists">
        {view.lists.map((list) => (
          <div key={list.key} className="prates__list">
            <h3 className="pside__title">{list.title}</h3>
            <ul role="list">
              {list.rows.map((row) => (
                <li key={row.key} className="prates__row">
                  <span className="prates__name">
                    <LogoName href={row.href} className="prates__coin hit" icon={row.symbol === null ? null : <CoinIcon symbol={row.symbol} size="s" decorative />}>
                      {row.name}
                    </LogoName>
                    {row.marketName !== null && <> <span className="prates__market">{row.marketName}</span></>}
                  </span>{' '}
                  <span className="prates__rate">{typeset(row.rateText)}</span>{' '}
                  {row.open && <OpenLink link={row.open} />}
                </li>
              ))}
            </ul>
            <JumpLink href={list.more.href}>{list.more.label}</JumpLink>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function AppProfile({ id, name, initialProfiles, rates: builtRates }: { id: string; name: string; initialProfiles: SiteProfiles; rates: AppRatesView | null }) {
  const rates = useAppRates(id, name, pageRates(), builtRates);
  const { view, setRange, toggleChanges } = useAppProfile(id, pageRates(), initialProfiles);
  const wire = useRef<HTMLOListElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const toggled = useRef(false);
  const expanded = view.found && view.changes.expanded;
  const title = view.found ? view.documentTitle : null;

  useEffect(() => {
    if (title !== null) document.title = title;
  }, [title]);

  // After show all / fewer: go on from the first entry it showed, or keep the button in view.
  useEffect(() => {
    if (!toggled.current) return;
    toggled.current = false;
    if (expanded) wire.current?.querySelector<HTMLElement>(`:scope > li:nth-child(${CHANGES_SHOWN + 1})`)?.focus();
    else more.current?.scrollIntoView({ block: 'nearest' });
  }, [expanded]);

  if (!view.found) {
    return (
      <p className="profile__missing">
        {view.missing.text}{' '}
        <a href={view.missing.href} className="profile__back">
          {view.missing.linkText}
        </a>
      </p>
    );
  }

  const { tvl, factors, losses, changes, pools, security, control, incidents, oracles, vaultFacts, money, notes } = view;
  const chart = tvl.chart;

  return (
    <div className="profile">
      {/* ---------- the fact box */}
      <section className="pbox" aria-label={APP_PROFILE_WORDS.level}>
        <div className={`pbox__level pbox__level--${view.battery.level}`}>
          <p className="pbox__label">{APP_PROFILE_WORDS.level}</p>
          <TrustBlocks battery={view.battery} className="pbox__blocks" />
          <p className="pbox__meaning">
            <span className="pbox__score">{view.scoreText}</span> {APP_PROFILE_WORDS.points}
          </p>
          <p className="pbox__fine">
            {BATTERY_DISCLAIMER} <a href={factors.method.href}>{factors.method.label}</a>
          </p>
          <p>
            <InkButton href={view.open.href} external>
              {view.open.label}
            </InkButton>
          </p>
          <p className="pbox__links">
            <span className="sr-only">{APP_PROFILE_WORDS.links}: </span>
            {/* Spaces between the links keep their words apart in the page's text (the flex row ignores them). */}
            {view.links.map((link, i) => (
              <Fragment key={link.label}>
                {i > 0 && ' '}
                <Out link={link} className="pbox__link" />
              </Fragment>
            ))}
          </p>
        </div>
        <dl className="pbox__tiles" aria-label={APP_PROFILE_WORDS.figures}>
          {view.tiles.map((tile) => (
            <div key={tile.key} className="pbox__tile">
              <dt>{tile.label}</dt>
              <dd>
                <Flap value={tile.text} className="flap--head pbox__figure" mount="view" />
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {rates && <Rates view={rates} />}

      {/* ---------- money held */}
      <section className="ptvl" aria-labelledby="ptvl-title">
        <div className="psection__top">
          <h2 className="headline headline--band" id="ptvl-title">
            {tvl.title}
          </h2>
          <p className="psection__hint">{tvl.hint}</p>
        </div>
        <div className="ptvl__ranges">
          <ChoiceTabs
            label={APP_PROFILE_WORDS.ranges}
            size="s"
            options={tvl.ranges.map((range) => ({ id: range.days, label: range.label, pressed: range.active }))}
            onChoose={setRange}
            render={(option) => {
              const range = tvl.ranges.find((candidate) => candidate.days === option.id)!;
              return (
                <>
                  <span className="ptvl__range">{range.label}</span>
                  <span className="ptvl__change">{range.text}</span>
                </>
              );
            }}
          />
          <p className="ptvl__chain">
            {tvl.chain.label} <strong>{tvl.chain.text}</strong>
          </p>
        </div>
        {chart ? <HistoryChart chart={chart} /> : <p className="ptvl__none">{APP_PROFILE_WORDS.noChart}</p>}
      </section>

      <div className="profile__body">
        <div className="profile__main">
          {/* ---------- what costs it points */}
          <section className="plosses" aria-labelledby="plosses-title">
            <div className="psection__top">
              <h2 className="headline headline--band" id="plosses-title">
                {losses.title}
              </h2>
              <p className="psection__hint">{losses.scoreText}</p>
            </div>
            {losses.items.length === 0 ? (
              <p className="plosses__none">{losses.empty}</p>
            ) : (
              <ol className="plosses__list" role="list">
                {losses.items.map((item, i) => (
                  <li key={i} className={item.unknown ? 'plosses__item is-unknown' : 'plosses__item'}>
                    <span className="plosses__points">{item.pointsText}</span>
                    <span className="plosses__what">
                      <span className="plosses__text">
                        {typeset(item.text)}
                        {item.unknown && (
                          <>
                            {' '}
                            <span className="plosses__unknown">{losses.unknownWord}</span>
                          </>
                        )}
                      </span>
                      <span className="plosses__factor">{item.factor}</span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* ---------- the factors */}
          <section className="pfactors" aria-labelledby="pfactors-title">
            <div className="psection__top">
              <h2 className="headline headline--band" id="pfactors-title">
                {factors.title}
              </h2>
            </div>
            <dl className="pfactors__grid">
              {factors.factors.map((factor) => (
                <div key={factor.key} className="pfactors__factor">
                  <dt>
                    {factor.label} <span className="pfactors__points">{factor.pointsText}</span>
                  </dt>
                  <dd>
                    <ul role="list">
                      {factor.why.map((line) => (
                        <li key={line}>{typeset(line)}</li>
                      ))}
                    </ul>
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          {/* ---------- the wire */}
          <section className="pwire" aria-labelledby="pwire-title">
            <div className="psection__top">
              <h2 className="headline headline--band" id="pwire-title">
                {changes.title}
              </h2>
              <p className="psection__hint">{changes.hint}</p>
            </div>
            {changes.emptyText !== null ? (
              <p className="psection__empty">{changes.emptyText}</p>
            ) : (
              <ol ref={wire} className="pwire__list" role="list">
                {changes.rows.map((row, i) => (
                  <li key={row.key} className="pwire__item" style={{ '--i': i } as CSSProperties} tabIndex={i === CHANGES_SHOWN ? -1 : undefined}>
                    <p className="pwire__day">{row.dayText}</p>
                    <div className="pwire__body">
                      <h3 className="pwire__title">
                        {row.title}
                        {row.coinsText !== null && <span className="pwire__coins"> {row.coinsText}</span>}
                      </h3>
                      <p className="pwire__effect">
                        {typeset(row.effect)}
                        {row.calledText !== null && <span className="pwire__called"> {row.calledText}</span>}
                      </p>
                      <a className="pwire__tx" href={row.txHref} target="_blank" rel="noopener noreferrer">
                        {row.txText}
                      </a>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {changes.more && (
              <button
                ref={more}
                type="button"
                className="pwire__more"
                onClick={() => {
                  toggled.current = true;
                  toggleChanges();
                }}
                aria-expanded={changes.expanded}
              >
                {changes.more.text}
              </button>
            )}
            <p className="psection__fine">{changes.fine}</p>
          </section>

          {/* ---------- can you withdraw */}
          {pools && (
            <section className="ppools" aria-labelledby="ppools-title">
              <div className="psection__top">
                <h2 className="headline headline--band" id="ppools-title">
                  {pools.title}
                </h2>
                <p className="psection__hint">{pools.hint}</p>
              </div>
              <p className="ppools__text">{typeset(pools.text)}</p>
              <ul className="ppools__list" role="list">
                {pools.pools.map((pool) => (
                  <li key={pool.symbol} className={`ppools__pool${pool.tight ? ' is-tight' : ''}`}>
                    {/* The spaces keep the cells apart in the page's text; the grid ignores them. */}
                    <LogoName href={pool.href} className="ppools__coin hit" icon={<CoinIcon symbol={pool.symbol} size="s" decorative />}>
                      {pool.symbol}
                    </LogoName>{' '}
                    <span className="ppools__supplied">{pool.suppliedText}</span>{' '}
                    <span className="ppools__bar" aria-hidden="true">
                      <span className="ppools__free" style={{ '--free': pool.free } as CSSProperties} />
                    </span>{' '}
                    <span className="ppools__free-text">{pool.freeText}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* ---------- the side column */}
        <aside className="profile__side">
          <section className="pside" aria-labelledby="pcontrol-title">
            <h2 className="pside__title" id="pcontrol-title">
              {control.title}
            </h2>
            {control.emptyText !== null ? (
              <p className="psection__empty">{control.emptyText}</p>
            ) : (
              <>
                <dl className="pcontrol">
                  {control.rows.map((row, i) => (
                    <ControlRow key={`${row.key}${i}`} row={row} />
                  ))}
                </dl>
                {control.fine && <p className="psection__fine">{control.fine}</p>}
              </>
            )}
          </section>

          <section className="pside" aria-labelledby="psecurity-title">
            <h2 className="pside__title" id="psecurity-title">
              {security.title}
            </h2>
            {security.emptyText !== null ? (
              <p className="psection__empty">{security.emptyText}</p>
            ) : (
              <ul className="paudits" role="list">
                {security.audits.map((audit, i) => (
                  <li key={`${audit.firm}${audit.dateText}${i}`} className="paudits__audit">
                    <span className="paudits__firm">{audit.firm}</span>{' '}
                    {audit.scope !== null && <><span className="paudits__scope">{audit.scope}</span> </>}
                    {audit.href !== null ? (
                      <a className="paudits__date hit" href={audit.href} target="_blank" rel="noopener noreferrer">
                        {audit.dateText}
                      </a>
                    ) : (
                      <span className="paudits__date">{audit.dateText}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className="pside__text">
              {security.bounty.platform === null ? (
                security.bounty.text
              ) : (
                <>
                  {security.bounty.before}
                  {security.bounty.href !== null ? (
                    <a href={security.bounty.href} target="_blank" rel="noopener noreferrer">
                      {security.bounty.platform}
                    </a>
                  ) : (
                    security.bounty.platform
                  )}
                  {security.bounty.after}
                </>
              )}
            </p>
          </section>

          <section className="pside" aria-labelledby="pincidents-title">
            <h2 className="pside__title" id="pincidents-title">
              {incidents.title}
            </h2>
            {incidents.emptyText !== null ? (
              <p className="psection__empty">{incidents.emptyText}</p>
            ) : (
              <ul className="pincidents" role="list">
                {incidents.incidents.map((incident) => (
                  <li key={incident.key} className="pincidents__incident">
                    <h3 className="pincidents__head">{incident.headText}</h3>
                    <p className="pincidents__where">{incident.whereText}</p>
                    {incident.what !== null && <p className="pincidents__what">{incident.what}</p>}
                    {incident.description !== null && <p className="pincidents__text">{typeset(incident.description)}</p>}
                    {incident.source !== null && (
                      <a className="pincidents__source hit" href={incident.source.href} target="_blank" rel="noopener noreferrer">
                        {incident.source.label}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {incidents.credit && <Credit credit={incidents.credit} />}
          </section>

          {oracles && (
            <section className="pside" aria-labelledby="poracles-title">
              <h2 className="pside__title" id="poracles-title">
                {oracles.title}
              </h2>
              <p className="pside__text">
                {oracles.text}
                {oracles.source && (
                  <>
                    {' '}
                    <Out link={oracles.source} />
                  </>
                )}
              </p>
            </section>
          )}

          {vaultFacts && (
            <section className="pside" aria-labelledby="pvault-title">
              <h2 className="pside__title" id="pvault-title">
                {vaultFacts.title}
              </h2>
              <ul className="pnotes" role="list">
                {vaultFacts.items.map((item) => (
                  <li key={item}>{typeset(item)}</li>
                ))}
              </ul>
              {vaultFacts.link && (
                <p className="pside__text">
                  <a href={vaultFacts.link.href}>{vaultFacts.link.label}</a>
                </p>
              )}
            </section>
          )}

          <section className="pside" aria-labelledby="pmoney-title">
            <h2 className="pside__title" id="pmoney-title">
              {money.title}
            </h2>
            <dl className="pmoney">
              {money.rows.map((row) => (
                <div key={row.key} className="pmoney__row">
                  <dt>{row.label}</dt>
                  <dd>
                    <span className={row.numeric ? 'pmoney__figure' : ''}>{row.text}</span>
                    {row.small !== null && <span className="pmoney__small"> {row.small}</span>}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          {notes && (
            <section className="pside" aria-labelledby="pnotes-title">
              <h2 className="pside__title" id="pnotes-title">
                {notes.title}
              </h2>
              <ul className="pnotes" role="list">
                {notes.items.map((note) => (
                  <li key={note.text}>
                    {typeset(note.text)}{' '}
                    {note.href !== null && (
                      <a href={note.href} target="_blank" rel="noopener noreferrer">
                        {note.linkText}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {view.logoCredit && <Credit credit={view.logoCredit} />}
        </aside>
      </div>

      {/* ---------- the key of the levels: fine print at the very bottom, the verdict is read at the top */}
      <section className="plegend" aria-label={APP_PROFILE_WORDS.legend}>
        <ul className="plegend__list" role="list">
          {factors.legend.map((item) => (
            <li key={item.battery.level} className={item.battery.level === view.battery.level ? 'is-own' : ''}>
              <TrustBlocks battery={item.battery} />{' '}
              <span className="plegend__text">{item.text}</span>
              {item.battery.level === view.battery.level && (
                <>
                  {' '}
                  <span className="plegend__own">{APP_PROFILE_WORDS.thisApp}</span>
                </>
              )}
            </li>
          ))}
        </ul>
        <p className="plegend__fine">
          {factors.fine} <a href={factors.method.href}>{factors.method.label}</a>
        </p>
      </section>
    </div>
  );
}
