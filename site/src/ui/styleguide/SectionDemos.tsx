import { useMemo } from 'react';
import type { SiteProfiles, SiteSigners } from '../../core/backend.ts';
import { trailingAverages } from '../../core/data/history.ts';
import { useHistory, useRates } from '../../core/data/store.ts';
import { lastDays } from '../../core/views/apps/series.ts';
import { finderView, FINDER_DEFAULT_AMOUNT } from '../../core/views/earn/finder.ts';
import { vaultGroups, vaultGrowthView, vaultMapView } from '../../core/views/vaults.ts';
import { depositSeries, RATE_HISTORY_DAYS } from '../../lib/charts.ts';
import { pageRates } from '../../lib/page-rates.ts';
import AllocationBar from '../../viz/AllocationBar.tsx';
import HistoryChart from '../../viz/HistoryChart.tsx';
import RateLines from '../../viz/RateLines.tsx';
import TvlSpark from '../../viz/TvlSpark.tsx';
import YieldMap from '../../viz/YieldMap.tsx';
import KeyMark from '../apps/KeyMark.tsx';
import { VAULT_MAP_WORDS, vaultMapPoints, vaultMapQuadrants } from '../vaults/mapData.ts';

/**
 * Specimens of the drawings of the rates-table, funds and directory sections, on the build's real
 * rates (and, once loaded, history), in their states.
 */

/** The deposit-rate lines (ready with the best app in focus, another app in focus, loading, empty). */
export function EarnDemo() {
  const rates = useRates(pageRates());
  const history = useHistory();
  const finder = useMemo(() => finderView(rates, null, FINDER_DEFAULT_AMOUNT), [rates]);
  const lines = useMemo(
    () =>
      finder
        ? finder.offers.map((offer) => ({
            key: offer.protocol,
            label: offer.name,
            points: history ? trailingAverages(depositSeries(rates, history, offer.protocol, finder.symbol, RATE_HISTORY_DAYS)) : [],
          }))
        : [],
    [finder, history, rates],
  );
  return (
    <div className="sg-loop">
      <p className="sg-label">Rate lines: 7-day averages, the best app in focus; the last app in focus; loading; empty</p>
      <RateLines lines={lines} focus={lines[0]?.key ?? null} summary="Deposit rates by app, 90 days" emptyText="Printing the last 90 days…" stage={finder?.symbol ?? ''} />
      <RateLines lines={lines} focus={lines[lines.length - 1]?.key ?? null} summary="Deposit rates by app, 90 days" emptyText="Printing the last 90 days…" stage="other" />
      <RateLines lines={[]} focus={null} summary="Loading" emptyText="Printing the last 90 days…" stage="loading" />
      <RateLines lines={lines.map((line) => ({ ...line, points: [] }))} focus={null} summary="Empty" emptyText="No daily record of these offers yet." stage="empty" />
    </div>
  );
}

/** The funds map, allocation bars (one place, many places with idle, side markets, many parts) and a share price's line. */
export function VaultsDemo() {
  const rates = useRates(pageRates());
  const history = useHistory();
  const groups = useMemo(() => vaultGroups(rates, rates.updatedAtMs), [rates]);
  const map = useMemo(() => vaultMapView(groups), [groups]);
  const vaults = groups.flatMap((group, g) => group.vaults.map((vault) => ({ vault, g })));
  const withPlaces = vaults.map(({ vault }) => vault).filter((vault) => vault.allocations !== null);
  const withSide = withPlaces.find((vault) => vault.allocations!.some((part) => part.secondary) && vault.allocations!.some((part) => !part.secondary));
  const growth = useMemo(() => {
    if (!history) return null;
    for (const vault of groups.flatMap((group) => group.vaults)) {
      const view = vaultGrowthView(vault, history);
      if (view) return { name: vault.name, view };
    }
    return null;
  }, [history, groups]);
  return (
    <div className="sg-loop">
      <p className="sg-label">Yield map: axes in words, four captioned quarters, the notable vaults named; every mark’s facts on hover or focus</p>
      <YieldMap
        points={vaultMapPoints(map).map((point) => ({ ...point, href: '#' }))}
        summary="Vaults by dollars held and growth"
        axes={VAULT_MAP_WORDS.axes}
        quadrants={vaultMapQuadrants(map)}
      />
      <div className="sg-grid sg-grid--wide">
        {withPlaces.slice(0, 2).map((vault) => (
          <div key={vault.id} className="sg-cell">
            <p className="sg-label">{vault.name}</p>
            <AllocationBar label="Where the deposits are" parts={vault.allocations!} />
          </div>
        ))}
        <div className="sg-cell">
          <p className="sg-label">Six parts: the inks go round</p>
          <AllocationBar
            label="Where the deposits are"
            parts={[0.3, 0.22, 0.18, 0.12, 0.1, 0.08].map((share, i) => ({
              app: `p${i}`,
              name: `Place ${i + 1}`,
              href: null,
              color: null,
              share,
              shareText: `${Math.round(share * 100)}%`,
              target: 0,
              secondary: false,
            }))}
          />
        </div>
        {withSide && (
          <div className="sg-cell">
            <p className="sg-label">{withSide.name}: the main market solid, NAVI Prime markets in the lighter tones</p>
            <AllocationBar label="Where the deposits are" parts={withSide.allocations!} />
          </div>
        )}
        <div className="sg-cell">
          <p className="sg-label">
            Compact history chart (a vault entry): {growth ? `${growth.name}, ${growth.view.sinceText.toLowerCase()}` : 'waiting for history.json'}; scale and latest day in the gutter, high and low in the lanes
          </p>
          {growth && <HistoryChart chart={growth.view.chart} size="compact" />}
        </div>
      </div>
    </div>
  );
}

const SIGNERS: Array<{ label: string; signers: SiteSigners }> = [
  { label: 'One key', signers: { address: '0x0', kind: 'single', threshold: null, keys: null, digest: '', atMs: 0 } },
  { label: '2 of 3', signers: { address: '0x0', kind: 'multisig', threshold: 2, keys: 3, digest: '', atMs: 0 } },
  { label: '4 of 6', signers: { address: '0x0', kind: 'multisig', threshold: 4, keys: 6, digest: '', atMs: 0 } },
  { label: '31 of 63: too many to draw, told in words', signers: { address: '0x0', kind: 'multisig', threshold: 31, keys: 63, digest: '', atMs: 0 } },
];

/** Money held over a year (ready and one day), and signer setups drawn as keys. */
export function AppsDemo({ profiles }: { profiles: SiteProfiles }) {
  const first = profiles.protocols[0];
  return (
    <div className="sg-grid sg-grid--wide">
      <div className="sg-cell">
        <p className="sg-label">Money held, a year: {first?.name ?? 'none'}</p>
        <TvlSpark series={first ? lastDays(first.tvl, 365) : []} label="Held, last year" emptyText="One day on record: no line yet" />
      </div>
      <div className="sg-cell">
        <p className="sg-label">Fewer than two days</p>
        <TvlSpark series={first ? first.tvl.slice(-1) : []} label="Held, last year" emptyText="One day on record: no line yet" />
      </div>
      <div className="sg-cell">
        <p className="sg-label">Signers: the keys that must sign filled</p>
        {SIGNERS.map((item) => (
          <p key={item.label} className="sg-note">
            <KeyMark signers={item.signers} /> {item.label}
          </p>
        ))}
      </div>
    </div>
  );
}
