import { memo, useMemo, useState } from 'react';
import { shortUsd } from '../../core/backend.ts';
import { useHistory } from '../../core/data/store.ts';
import type { BatteryLevel } from '../../core/views/apps/battery.ts';
import type { AppRatings } from '../../core/views/apps/ratings.ts';
import {
  ALLOCATIONS_LABEL,
  VAULT_NOTE_SEPARATOR,
  shareText,
  useVaults,
  vaultGrowthView,
  vaultMapView,
  type AllocationView,
  type VaultCardView,
  type VaultGroupView,
  type VaultGrowthView,
  type VaultHistory,
} from '../../core/views/vaults.ts';
import { pageRates } from '../../lib/page-rates.ts';
import AllocationBar from '../../viz/AllocationBar.tsx';
import HistoryChart from '../../viz/HistoryChart.tsx';
import YieldMap from '../../viz/YieldMap.tsx';
import Flap from '../Flap.tsx';
import { AppIcon, LogoName } from '../Logo.tsx';
import RatingLink from '../RatingLink.tsx';
import { VAULT_MAP_WORDS, vaultMapKey, vaultMapPoints, vaultMapQuadrants } from './mapData.ts';
import './Vaults.css';
import '../Type.css';

/**
 * The funds page's islands, both on core's `useVaults` (rates every minute, "not moved for N days"
 * on a ticking clock):
 *
 * - `VaultTotals`: the dollars in vaults by coin as one stacked bar with its key (each coin a link
 *   to its group), the head's fact box;
 * - `Vaults` (default): the map of every vault (YieldMap: what it earned against what it holds,
 *   the axes said in words, four captioned quarters split at the core's median size and rate, the
 *   core's notable vaults named and every other on hover and focus, the core's sentence on what it
 *   shows under it), then the groups, largest first, each a run of classified entries in columns between column
 *   rules. An entry: the provider (logo and name, a link to its profile), the vault's name, our
 *   rating of the provider with a link to its reasons (or why there is none), the
 *   rate as a split-flap numeral with the window it was measured over, the share price's growth
 *   day by day under it (a compact HistoryChart: the scale and the latest day in the gutter, the
 *   high and the low in the lanes), its facts with their notes (a share price that has not moved
 *   for a week is printed as a warning, in red), where the deposits are (AllocationBar; NAVI Prime
 *   markets in the secondary tones), and the provider's site. On a phone an entry folds to
 *   provider, name, rate and its dates, holdings, how the money comes back, who sets the price and
 *   the price line, with a button that opens the rest; without
 *   JavaScript every entry is open. The price lines are printed from the build's history
 *   (`built`) and redrawn from history.json once it loads.
 *
 *   <VaultTotals client:load />  <Vaults client:load built={vaultHistoryOf(history)} ratings={ratings} />
 */

/** Design words of the funds page (facts and sentences are the core's). */
const VAULTS_WORDS = {
  totalsLabel: (usd: string) => `Dollars in vaults, by coin: ${usd}`,
  totalsMeta: (vaults: number, providers: number) => `${vaults} vaults from ${providers} providers`,
  mapTitle: 'What each vault earned, against what it holds',
  mapHint: 'Each square is a vault. Higher: it earned more last month (its share price’s growth, as a yearly figure). Further right: it holds more money. Point at a square, tap it or tab to it for its name and figures.',
  mapSummary: (count: number) => `${count} vaults by dollars held and share price growth; each mark links to its entry below`,
  unmeasured: (names: string) => `Not on the map, no share price growth measured: ${names}.`,
  groupMeta: (count: number, usd: string) => `${count} ${count === 1 ? 'vault' : 'vaults'} · ${usd} held`,
  more: 'Facts and terms',
  holds: 'holds',
  paused: 'Takes no deposits now',
  /** In place of a rating where the app's own rates its lending markets, not this vault. */
  unrated: (app: string) => `Not rated: our rating of ${app} is about its lending markets, not this vault.`,
  /** Said once under each coin's head; each entry prints its own dates under its figure. */
  measured: 'Each figure is a year: how much the share price grew between the dates printed under it, not compounded (APR). Past growth, not a promise. Rewards a vault pays apart from its share price are not in it, so its own site may show more, or an APY. A card that says “interest” shows the interest and bonus the vault pays instead; “today” adds the part of a bonus too new, or ending too soon, to count for a full month.',
} as const;

/** A group of at least this many vaults leads with its largest as a wide entry. */
const LEAD_FROM = 3;

/** The facts a folded entry keeps in sight. */
const TERMS_ON_FACE: ReadonlyArray<VaultCardView['facts'][number]['key']> = ['withdrawals', 'priceSource', 'rateSource'];

/** How many of the page's three columns a group of `count` vaults takes: small groups share a row. */
function spanOf(count: number): 1 | 2 | 3 {
  return count >= 6 ? 3 : count >= 2 ? 2 : 1;
}

function totalsParts(groups: VaultGroupView[]): AllocationView[] {
  const total = groups.reduce((sum, group) => sum + group.assetsUsd, 0) || 1;
  return groups.map((group) => ({
    app: group.symbol,
    name: `${group.symbol} ${shortUsd(group.assetsUsd)}`,
    href: `#vaults-${group.symbol}`,
    color: null,
    share: group.assetsUsd / total,
    shareText: shareText(group.assetsUsd / total),
    target: 0,
    secondary: false,
  }));
}

/** The head's fact box: dollars in vaults by coin. */
export function VaultTotals() {
  const { groups } = useVaults(pageRates());
  if (groups.length === 0) return null;
  const vaults = groups.flatMap((group) => group.vaults);
  const total = groups.reduce((sum, group) => sum + group.assetsUsd, 0);
  const providers = new Set(vaults.map((vault) => vault.provider)).size;
  return (
    <div className="vtotals">
      <p className="vtotals__figure">{shortUsd(total)}</p>
      <p className="vtotals__meta">{VAULTS_WORDS.totalsMeta(vaults.length, providers)}</p>
      <AllocationBar label={VAULTS_WORDS.totalsLabel(shortUsd(total))} parts={totalsParts(groups)} className="vtotals__bar" />
    </div>
  );
}

/** A vault's price line, drawn again only when its chart changes (the history, not the minute's rates). */
const GrowthChart = memo(HistoryChart);

function Entry({ vault, growth, level, lead = false }: { vault: VaultCardView; growth: VaultGrowthView | null; level: BatteryLevel | undefined; lead?: boolean }) {
  const [open, setOpen] = useState(false);
  const more = `vault-more-${vault.id}`;
  // A still share price is a warning: on a folded phone entry it stands on the face (CSS).
  const still = vault.stillText === null ? null : vault.facts.find((fact) => fact.key === 'priceMoved');
  // So do how the money comes back and who sets the price: they matter more than the chart.
  const terms = vault.facts.filter((fact) => TERMS_ON_FACE.includes(fact.key));
  return (
    <article
      id={`vault-${vault.id}`}
      className={`ventry${lead ? ' ventry--lead' : ''}${open ? ' is-open' : ''}${vault.paused ? ' is-paused' : ''}`}
      aria-labelledby={`vault-name-${vault.id}`}
    >
      <div className="ventry__face">
      <p className="ventry__by">
        <LogoName href={vault.providerHref} className="ventry__provider hit" icon={<AppIcon protocol={vault.provider} size="s" decorative />}>
          {vault.providerName}
        </LogoName>
      </p>
      <h3 className="ventry__name" id={`vault-name-${vault.id}`}>
        {vault.name}
      </h3>
      {level !== undefined && vault.providerHref !== null && <RatingLink name={vault.providerName} level={level} href={vault.providerHref} />}
      {vault.ratedBy === null && <p className="ventry__unrated">{VAULTS_WORDS.unrated(vault.providerName)}</p>}
      <p className="ventry__yield">
        <Flap value={vault.aprText} className={`flap--data ventry__apr${vault.apr === null ? ' is-null' : ''}`} />
        {/* A space in the page's text ("9.64% a year"); the grid draws none. */}{' '}
        <span className="ventry__yield-text">{vault.rateLine}</span>
      </p>
      <p className="ventry__brief" aria-hidden="true">
        {VAULTS_WORDS.holds} {vault.assetsText}
        {vault.apr !== null && !vault.paysInterest && `, measured${vault.windowText}`}
      </p>
      <p className="ventry__about">
        {vault.aboutText !== null && <span>{vault.aboutText}</span>}
        {/* A space in the page's text; the grid draws none. */}{' '}
        <span className="ventry__risk">{vault.riskText}</span>
      </p>
      <dl className="ventry__terms">
        {terms.map((fact) => (
          <div key={fact.key}>
            <dt>{fact.label}</dt> <dd>{[fact.value, ...fact.notes].join(VAULT_NOTE_SEPARATOR)}</dd>
          </div>
        ))}
      </dl>
      {growth && (
        <div className="ventry__growth">
          <p className="ventry__since">{growth.sinceText}</p>
          <GrowthChart chart={growth.chart} size="compact" />
        </div>
      )}
      {vault.paused && <p className="ventry__warning">{VAULTS_WORDS.paused}</p>}
      {still && (
        <p className="ventry__warning ventry__warning--still">
          {still.label}: {still.text}
        </p>
      )}
      </div>
      <button type="button" className="ventry__toggle" aria-expanded={open} aria-controls={more} onClick={() => setOpen((value) => !value)}>
        {VAULTS_WORDS.more}
        <span className="ventry__sign" aria-hidden="true" />
      </button>
      <div className="ventry__more" id={more}>
        <p className="ventry__window" aria-hidden="true">
          {vault.aprText} {vault.rateLine}
        </p>
        <dl className="ventry__facts">
          {vault.facts.map((fact) => (
            <div key={fact.key} className={`ventry__fact${fact.key === 'room' && vault.paused ? ' is-warning' : ''}`}>
              <dt>{fact.label}</dt>
              <dd className={fact.numeric ? 'is-figure' : ''}>
                {fact.value}
                {fact.notes.map((note) => (
                  <span key={note} className={`ventry__note${note === vault.stillText ? ' is-warning' : ''}`}>
                    {VAULT_NOTE_SEPARATOR}
                    {note}
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
        {vault.allocations !== null && <AllocationBar label={ALLOCATIONS_LABEL} parts={vault.allocations} />}
        <a className="ventry__link" href={vault.linkHref} target="_blank" rel="noopener noreferrer">
          {vault.linkLabel}
        </a>
      </div>
    </article>
  );
}

/** `ratings`: the apps' rating levels; each entry prints its provider's. */
export default function Vaults({ built = null, ratings = {} }: { built?: VaultHistory | null; ratings?: AppRatings }) {
  const { groups, emptyText } = useVaults(pageRates());
  const history = useHistory();
  // The build's share prices until history.json loads (and if it fails to).
  const source: VaultHistory | null = history ?? built;
  // The price lines read the history and each vault's id and name only: new rates keep them.
  const named = JSON.stringify(groups.flatMap((group) => group.vaults.map((vault) => [vault.id, vault.name])));
  const growth = useMemo(() => {
    const byId = new Map<string, VaultGrowthView | null>();
    if (source !== null) for (const [id, name] of JSON.parse(named) as Array<[string, string]>) byId.set(id, vaultGrowthView({ id, name }, source));
    return byId;
  }, [named, source]);
  if (emptyText !== null) return <p className="vaults__empty">{emptyText}</p>;

  const map = vaultMapView(groups);
  const points = vaultMapPoints(map);

  return (
    <div className="vaults">
      {points.length > 0 && (
        <section className="vmap" aria-labelledby="vmap-title">
          <div className="vmap__top">
            <h2 className="headline headline--band" id="vmap-title">
              {VAULTS_WORDS.mapTitle}
            </h2>
            <p className="vmap__hint">{VAULTS_WORDS.mapHint}</p>
            <ul className="vmap__key" role="list" aria-hidden="true">
              {vaultMapKey(groups).map((heading, g) => (
                <li key={heading}>
                  <span className={`vmap__swatch vmap__swatch--g${g}`} />
                  {heading}
                </li>
              ))}
            </ul>
          </div>
          <YieldMap
            points={points}
            summary={VAULTS_WORDS.mapSummary(points.length)}
            axes={VAULT_MAP_WORDS.axes}
            quadrants={vaultMapQuadrants(map)}
          />
          {map.sentence !== '' && <p className="vmap__said">{map.sentence}</p>}
          {map.unmeasured.length > 0 && <p className="vmap__note">{VAULTS_WORDS.unmeasured(map.unmeasured.join(', '))}</p>}
        </section>
      )}

      <div className="vaults__groups">
        {groups.map((group) => (
          <section
            key={group.symbol}
            id={`vaults-${group.symbol}`}
            className={`vgroup vgroup--${spanOf(group.vaults.length)}`}
            aria-labelledby={`vgroup-${group.symbol}`}
          >
            <div className="vgroup__top">
              <h2 className="headline headline--band" id={`vgroup-${group.symbol}`}>
                {group.coinHref ? (
                  <>
                    <a className="vgroup__coin hit" href={group.coinHref}>
                      {group.symbol}
                    </a>
                    {group.headingAfter}
                  </>
                ) : (
                  group.heading
                )}
              </h2>
              <p className="vgroup__meta">{VAULTS_WORDS.groupMeta(group.vaults.length, shortUsd(group.assetsUsd))}</p>
              {group.vaults.some((vault) => vault.apr !== null) && <p className="vgroup__measured">{VAULTS_WORDS.measured}</p>}
            </div>
            <div className="vgroup__list">
              {group.vaults.map((vault, i) => (
                <Entry key={vault.id} vault={vault} growth={growth.get(vault.id) ?? null} level={vault.ratedBy === null ? undefined : ratings[vault.ratedBy]} lead={i === 0 && group.vaults.length >= LEAD_FROM} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
