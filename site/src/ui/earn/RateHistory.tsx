import { useMemo, useState, type ReactNode } from 'react';
import { percent, dayText } from '../../core/data/format.ts';
import { DEPOSIT_AVERAGE_DAYS, depositAverage, RATE_LINE_AVERAGE_DAYS, trailingAverages, type DepositAverage } from '../../core/data/history.ts';
import { useHistory, useRatesData } from '../../core/data/store.ts';
import { useFinderOffers } from '../../core/views/earn/hooks.ts';
import { lastDaysOf, RATE_HISTORY_DAYS, rateLinesOf, type BuiltRateHistory } from '../../lib/charts.ts';
import type { SeriesPoint } from '../../lib/edition.ts';
import { pageRates } from '../../lib/page-rates.ts';
import RateLines from '../../viz/RateLines.tsx';
import './RateHistory.css';
import '../Type.css';

/**
 * RateHistory: how the deposit rates of the coin in the finder moved over the last 90 days, one
 * line per app (RateLines), each the 7-day average of its daily rate (core's `trailingAverages`
 * over `historyOf` on the plain deposit: interest and that day's bonus rewards, read at the end of
 * each epoch). One app is in focus, in blue: the best app of today until the reader picks another
 * in the key under the chart. Bonus rewards paid off the chain (Merkl: Fluid) have no daily record,
 * so their line is interest only; the hint and the key say so. It follows the finder's coin (the
 * shared store): a new coin redraws the lines and puts its best app in focus.
 *
 * The key is a table, one row per app: a button with its name (aria-pressed), the last day of its
 * record and its average over 30 and 90 days (the chart in figures for readers that do not draw it);
 * it says which apps have no daily record. The figure on the chart itself is a 7-day average and is
 * labelled so. Until
 * history.json arrives the build's series of the default coin is shown; another coin waits for the
 * file (loading), and a failed load says so. With `symbol` (a coin's own page) it shows that coin
 * and does not follow the finder.
 *
 *   <RateHistory client:load built={{ symbol: 'USDC', lines: { navi: [[ms, apr], …] } }} />
 *   <RateHistory symbol="WAL" built={…} />
 */

/** Design words of the chart. */
const RATE_HISTORY_WORDS = {
  title: (symbol: ReactNode) => <>How the {symbol} rates moved</>,
  hint: `${RATE_LINE_AVERAGE_DAYS}-day average of the daily rate, last ${RATE_HISTORY_DAYS} days: interest, bonus rewards and the coin's own price growth if it has any, read at the end of each epoch`,
  /** Added to the hint when an app's bonus is paid off the chain and has no daily record. */
  offRecord: (names: string) => `. Interest only for ${names}: a bonus paid off the chain has no daily record`,
  /** Ends the hint: which app is in blue. */
  focus: (name: string) => `. ${name} in blue; pick another app below the chart.`,
  interestOnly: 'interest only',
  summary: (symbol: string, from: string, to: string, focus: string) =>
    `Deposit rates of ${symbol} by app, ${RATE_LINE_AVERAGE_DAYS}-day average of the daily rate from ${from} to ${to}, ${focus} in blue`,
  /** Beside the figure at the line's end and in the callout: what the chart's figures are. */
  unit: `${RATE_LINE_AVERAGE_DAYS}-day avg`,
  /** The accessible name of the key's table of apps. */
  key: 'Apps: pick one to show its line in blue',
  loading: `Printing the last ${RATE_HISTORY_DAYS} days…`,
  failed: 'The daily record could not be loaded.',
  empty: 'No daily record of these offers yet.',
  app: 'App',
  /** The column of the record's last day: "Last day, 22 Dec". */
  latest: 'Last day',
  /** The columns of the averages: "30-day avg". */
  average: (days: number) => `${days}-day avg`,
  noRecord: 'no daily record',
  none: '—',
  /** After an average of fewer days than its column's: "9.22% (17 days)". */
  covered: (days: number) => `(${days} days)`,
} as const;

export default function RateHistory({ built = null, symbol: pinned }: { built?: BuiltRateHistory | null; symbol?: string }) {
  const initial = pageRates();
  // Neither the lines nor the key print the rates' time: a refresh that changes only the time skips the chart.
  const rates = useRatesData(initial);
  const view = useFinderOffers(initial, pinned);
  const history = useHistory();
  // The app the reader picked, for the coin it was picked on; the coin's best app otherwise.
  const [picked, setPicked] = useState<{ symbol: string; key: string } | null>(null);

  const symbol = view?.symbol ?? '';
  const series = useMemo<Record<string, SeriesPoint[]> | null | undefined>(() => {
    if (!view) return null;
    if (history)
      return rateLinesOf(rates, history, view.symbol, view.offers.map((offer) => offer.protocol));
    if (built && built.symbol === view.symbol) return built.lines;
    return history;
  }, [view, history, rates, built]);
  // Each app's daily rates over the 90 days (the key and the averages read these) and its line, the week's average by day.
  const apps = useMemo(
    () =>
      (view?.offers ?? []).map((offer) => {
        const read = series?.[offer.protocol] ?? [];
        return {
          key: offer.protocol,
          label: offer.name,
          best: offer.best,
          daily: lastDaysOf(read, RATE_HISTORY_DAYS),
          points: lastDaysOf(trailingAverages(read), RATE_HISTORY_DAYS),
        };
      }),
    [view, series],
  );

  if (!view) return null;

  const focus = (picked?.symbol === symbol ? apps.find((app) => app.key === picked.key) : undefined) ?? apps.find((app) => app.best) ?? apps[0];
  const offRecord = view.offers.filter((offer) => offer.rewardsOffRecord);
  const offRecordNames = offRecord.map((offer) => offer.name).join(' and ');
  const days = apps.flatMap((app) => app.points.map(([atMs]) => atMs));
  const from = days.length ? dayText(Math.min(...days), true) : '';
  const to = days.length ? dayText(Math.max(...days), true) : '';
  const emptyText = series === undefined ? RATE_HISTORY_WORDS.loading : series === null ? RATE_HISTORY_WORDS.failed : RATE_HISTORY_WORDS.empty;
  // The last day of the record: a column's heading; an app whose own record ends earlier names its day.
  const lastMs = Math.max(0, ...apps.map((app) => app.daily[app.daily.length - 1]?.[0] ?? 0));
  const drawable = days.length > 0;

  return (
    <section className="rhist" aria-labelledby="rhist-title">
      <div className="rhist__top">
        <h2 className="headline headline--band" id="rhist-title">
          {RATE_HISTORY_WORDS.title(<span className="headline__keep">{symbol}</span>)}
        </h2>
        <p className="rhist__hint">
          {RATE_HISTORY_WORDS.hint}
          {offRecord.length > 0 && RATE_HISTORY_WORDS.offRecord(offRecordNames)}
          {drawable && focus && RATE_HISTORY_WORDS.focus(focus.label)}
        </p>
      </div>
      <RateLines
        lines={apps}
        focus={focus?.key ?? null}
        unit={RATE_HISTORY_WORDS.unit}
        summary={RATE_HISTORY_WORDS.summary(symbol, from, to, focus?.label ?? '')}
        emptyText={emptyText}
        stage={symbol}
      />
      <table className="rhist__key" aria-label={RATE_HISTORY_WORDS.key}>
        <thead>
          <tr>
            {/* Each cell ends in a space, which parts it from the next in the page's text; the table draws none. */}
            <th scope="col">{RATE_HISTORY_WORDS.app} </th>
            <th scope="col">
              {RATE_HISTORY_WORDS.latest}
              {lastMs > 0 && `, ${dayText(lastMs)}`}{' '}
            </th>
            {DEPOSIT_AVERAGE_DAYS.map((span) => (
              <th key={span} scope="col">
                {RATE_HISTORY_WORDS.average(span)}{' '}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {apps.map((app) => {
            const last = app.daily[app.daily.length - 1];
            const interestOnly = offRecord.some((offer) => offer.protocol === app.key);
            const on = app.key === focus?.key;
            return (
              <tr key={app.key} className={`rhist__row${on ? ' is-focus' : ''}`}>
                <th scope="row">
                  <button type="button" className="rhist__app" aria-pressed={on} onClick={() => setPicked({ symbol, key: app.key })}>
                    <span className="rhist__swatch" aria-hidden="true" />
                    <span className="rhist__name">
                      {app.label}
                      {interestOnly && <span className="rhist__small">, {RATE_HISTORY_WORDS.interestOnly}</span>}
                    </span>{' '}
                  </button>
                </th>
                {last ? (
                  <>
                    <td>
                      {percent(last[1])}%{last[0] !== lastMs && <span className="rhist__small"> ({dayText(last[0])})</span>}{' '}
                    </td>
                    <AverageCells daily={app.daily} />
                  </>
                ) : (
                  <td colSpan={1 + DEPOSIT_AVERAGE_DAYS.length}>{series ? RATE_HISTORY_WORDS.noRecord : ''} </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** An app's averages, one cell per range; a range that covers no more days than the one before has a dash. */
function AverageCells({ daily }: { daily: SeriesPoint[] }) {
  const averages: Array<DepositAverage | null> = DEPOSIT_AVERAGE_DAYS.map((span) => depositAverage(daily, span));
  return averages.map((average, i) => {
    const span = DEPOSIT_AVERAGE_DAYS[i]!;
    if (average === null || average.read === averages[i - 1]?.read) return <td key={span}>{RATE_HISTORY_WORDS.none} </td>;
    return (
      <td key={span}>
        {percent(average.apr)}%{average.days < span && <span className="rhist__small"> {RATE_HISTORY_WORDS.covered(average.days)}</span>}{' '}
      </td>
    );
  });
}
