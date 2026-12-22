import { useCallback, useMemo, useState } from 'react';
import { useRates } from '../../core/data/store.ts';
import { groupPageView, INITIAL_LOOP_TABLE_STATE, loopTableView, NO_MATCH_TEXT, SCOPE_GROUP_LABEL, START_GROUP_LABEL, START_LABEL, useLoopTable } from '../../core/views/loop-table.ts';
import { historyChart } from '../../core/views/loop/history.ts';
import { useLoopPage } from '../../core/views/loop/hooks.ts';
import { pileUsd } from '../../core/views/loop/position.ts';
import { tickerFamilies } from '../../lib/edition.ts';
import { pageRates } from '../../lib/page-rates.ts';
import HistoryChart from '../../viz/HistoryChart.tsx';
import MoneyPath from '../../viz/MoneyPath.tsx';
import ResultLedger from '../../viz/ResultLedger.tsx';
import ChoiceTabs from '../ChoiceTabs.tsx';
import Flap from '../Flap.tsx';
import { ARTICLE_WORDS } from '../loop/LoopArticle.words.ts';
import { ruleOf } from '../loop/slideRule.ts';
import { CoinIcon } from '../Logo.tsx';
import LoopListing from '../LoopListing.tsx';
import RuledSlider from '../RuledSlider.tsx';
import './Styleguide.css';

/**
 * The styleguide's live demos: the parts that only show their states when something changes.
 * Every figure is a real one from the page's rates.
 */

/** A head flap that changes figure on each press: one flap per character, staggered. */
export function FlapDemo() {
  const values = useMemo(() => tickerFamilies(pageRates()).flatMap((family) => family.rows.map((row) => `${row.aprText}%`)), []);
  const [at, setAt] = useState(0);
  const value = values[at % values.length] ?? '0.00%';
  return (
    <div className="sg-demo">
      <p className="sg-demo__figure">
        <Flap value={value} cut className="flap--head" />
      </p>
      <button type="button" className="sg-button" onClick={() => setAt(at + 1)}>
        Next figure
      </button>
    </div>
  );
}

/** The ruled slider: live, and disabled. Arrows, Page keys, Home and End work (native range). */
export function SliderDemo() {
  const [value, setValue] = useState(3.2);
  const marks = [
    { value: 1, text: '×1' },
    { value: 3, text: '×3' },
    { value: 6, text: '×6' },
  ];
  return (
    <div className="sg-sliders">
      <RuledSlider label="Leverage" min={1} max={6} step={0.1} value={value} onChange={setValue} valueText={`×${value.toFixed(1)}`} marks={marks} />
      <RuledSlider label="Leverage (disabled)" min={1} max={6} step={0.1} value={2} onChange={() => {}} valueText="×2.0" marks={marks} disabled />
    </div>
  );
}

/** The listing table: a full family (sorted), the longest titles, and no rows at all. */
export function TableDemo() {
  const rates = useRates(pageRates());
  const rows = useMemo(() => loopTableView(rates, 'stable', INITIAL_LOOP_TABLE_STATE).rows, [rates]);
  const longest = useMemo(() => [...rows].sort((a, b) => b.title.length - a.title.length).slice(0, 3), [rows]);
  const caption = groupPageView('stable', rates).tableHeading;
  return (
    <div className="sg-tables">
      <div>
        <p className="sg-label">Longest titles</p>
        <LoopListing caption={`${caption}: longest titles`} rows={longest} />
      </div>
      <div>
        <p className="sg-label">No rows</p>
        <LoopListing caption={`${caption}: none`} rows={[]} emptyText={NO_MATCH_TEXT} />
      </div>
      <details className="sg-more">
        <summary>A full family, {rows.length} rows, sorted by head click (below 640 px: folded after 12 rows, with "Show all")</summary>
        <LoopListing caption={caption} rows={rows} fold={12} />
      </details>
    </div>
  );
}

/** Section tabs: the kinds of loop (a sliding ink plate) and the coin you hold (chips with logos). */
export function TabsDemo() {
  const { view, setScope, setStart } = useLoopTable(pageRates(), 'sui');
  return (
    <div className="sg-sliders">
      <ChoiceTabs label={SCOPE_GROUP_LABEL} options={view.scopes} onChoose={setScope} />
      {view.startOptions && (
        <ChoiceTabs
          label={START_GROUP_LABEL}
          legend={START_LABEL}
          size="s"
          options={view.startOptions}
          onChoose={setStart}
          render={(option) => (
            <>
              {option.id !== null && <CoinIcon symbol={option.id} size="s" decorative />}
              <span>{option.label}</span>
            </>
          )}
        />
      )}
    </div>
  );
}

/**
 * The loop page's drawings on one real loop (the first stablecoin loop across two apps): the slide
 * rule with its APR scale and health bands, the money path, where the result comes from, and the
 * history ready and with a gap of ten days (not bridged).
 */
export function LoopDemo() {
  const initial = pageRates();
  const rates = useRates(initial);
  const loopId = useMemo(() => {
    const rows = loopTableView(initial, 'stable', INITIAL_LOOP_TABLE_STATE).rows;
    return (rows.find((row) => row.apps.length > 1) ?? rows[0])?.id;
  }, [initial]);
  const { view, setLeverage } = useLoopPage(initial, loopId);
  const usdOf = useCallback((protocol: string, symbol: string, coins: number) => pileUsd(rates, protocol, symbol, coins), [rates]);
  if (view.status !== 'ready') return <p className="sg-note">{view.status === 'unavailable' ? view.text : '…'}</p>;
  const { leverage } = view.position;
  const rule = ruleOf(view.id, rates, leverage.max);
  const history = view.history;
  const gapped =
    history.state === 'ready' && history.chart.points.length > 40
      ? historyChart(history.chart.points.filter((_, index, all) => index < all.length - 30 || index >= all.length - 20).map((point) => ({ atMs: point.atMs, netApr: point.value })))
      : null;
  return (
    <div className="sg-loop">
      <p className="sg-label">Slide rule with the APR scale and the health bands: {view.head.title}</p>
      <RuledSlider
        label={leverage.label}
        min={leverage.min}
        max={leverage.max}
        step={leverage.step}
        keyStep={0.1}
        pageStep={1}
        value={leverage.value}
        valueText={leverage.text}
        onChange={setLeverage}
        marks={rule.marks}
        scale={{ label: ARTICLE_WORDS.scale, marks: rule.scale }}
        zones={rule.zones}
      />
      <p className="sg-label">Money path (moves with the slide rule; at ×1 the borrowed station prints hollow, its arrow dashed, and the coins stop)</p>
      <MoneyPath diagram={view.diagram} spread={view.position.spread} fill={leverage.fill} usdOf={usdOf} />
      <p className="sg-label">Where the result comes from</p>
      <ResultLedger parts={view.parts} />
      <p className="sg-label">History: ready (high and low named in the lanes above and below, ringed; the latest day and the average tagged in the right gutter)</p>
      {history.state === 'ready' ? (
        <HistoryChart chart={history.chart} average={history.averages.find((average) => average.active) ?? null} />
      ) : (
        <p className="sg-note">{history.state}</p>
      )}
      {gapped && (
        <>
          <p className="sg-label">History: ten days missing (the line breaks, the area too)</p>
          <HistoryChart chart={gapped} />
        </>
      )}
    </div>
  );
}