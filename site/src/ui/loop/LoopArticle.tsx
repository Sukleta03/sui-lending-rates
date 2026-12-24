import { useCallback } from 'react';
import type { SiteRates } from '../../core/backend.ts';
import { useRatesData } from '../../core/data/store.ts';
import { LOOP_COPY } from '../../core/views/loop/copy.ts';
import { useLoopPage } from '../../core/views/loop/hooks.ts';
import type { BuiltHistory } from '../../core/views/loop/history.ts';
import type { LoopReadyView } from '../../core/views/loop/page.ts';
import { pileUsd } from '../../core/views/loop/position.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { typeset } from '../../lib/typeset.ts';
import LoopHistory from './LoopHistory.tsx';
import MoneyPath from '../../viz/MoneyPath.tsx';
import ResultLedger from '../../viz/ResultLedger.tsx';
import Crumbs from '../Crumbs.tsx';
import TryPanel from './TryPanel.tsx';
import ListingTable from '../ListingTable.tsx';
import LoopHead from './LoopHead.tsx';
import Notes from './LoopNotes.tsx';
import { rewardColumns } from './rewardColumns.tsx';
import './LoopArticle.css';

/**
 * The page of one loop, set as an article with a working calculator (useLoopPage drives all of it):
 *
 * - the head: where you are, the kicker (family · kind), the pair as the headline, the dated answer
 *   in a sentence (the core's `asOf`) in roman right under it, the loop in a sentence as the deck,
 *   the apps as the byline, the coins; the four figures at the highest leverage as a quote strip;
 * - "Try it": the position as a clipping to cut out: the net APR as a big split-flap figure that
 *   answers to the leverage, the amount, the leverage on a slide rule (the APR read off under it at
 *   each whole leverage, the health's watch and tight stretches marked along it), and beside it what
 *   it earns, what it costs to open (and to close), the health with its mark and where each loan is
 *   liquidated; then where the money sits and the buttons that open the apps;
 * - the path of the money (MoneyPath), the history (HistoryChart, with the averages as the range
 *   buttons), where the result comes from (ResultLedger), the bonus programs as a listing, and the
 *   notes as numbered footnotes.
 *
 * `built` is the loop's history at build time, at the leverage the page opens at: the page shows it
 * (and reads without scripts) until the browser's history arrives, as long as the leverage is that.
 *
 *   <LoopArticle client:load loopId={id} built={points} />      // a loop's page
 *   <LoopArticle client:only="react" />                         // the old ?s= address, the 404 page
 */

export default function LoopArticle({ loopId, built = null }: { loopId?: string; built?: BuiltHistory | null }) {
  const initial = pageRates();
  // The figures only: a refresh that brings nothing but a new time leaves the page be (the parts that
  // print the time read it themselves).
  const rates = useRatesData(initial);
  const { view, range, setAmountText, setLeverage, setRange } = useLoopPage(initial, loopId, built?.average ?? null);

  if (view.status === 'waiting') return <div className="article article--waiting" aria-busy="true" />;
  // No loop at this address ('missing'), or one that cannot be built now ('unavailable').
  if (view.status !== 'ready') {
    return (
      <div className="article">
        <p className="article__unavailable">
          {view.text} <a href={view.href}>{view.linkText}</a>
        </p>
        {view.instead && (
          <>
            <h2 className="section-head">{view.instead.heading}</h2>
            <ul className="article__instead" role="list">
              {view.instead.loops.map((loop) => (
                <li key={loop.href}>
                  {loop.why}: <a href={loop.href}>{loop.title}</a> {loop.appsText}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    );
  }
  return <Ready view={view} rates={rates} built={built} range={range} onRange={setRange} setAmountText={setAmountText} setLeverage={setLeverage} />;
}

function Ready({
  view,
  rates,
  built,
  range,
  onRange,
  setAmountText,
  setLeverage,
}: {
  view: LoopReadyView;
  rates: SiteRates;
  built: BuiltHistory | null;
  range: number;
  onRange: (days: number) => void;
  setAmountText: (raw: string) => void;
  setLeverage: (wanted: number) => void;
}) {
  const { crumbs, howItWorks, diagram, parts, rewards, notes, position } = view;
  const { leverage } = position;

  const usdOf = useCallback((protocol: string, symbol: string, coins: number) => pileUsd(rates, protocol, symbol, coins), [rates]);

  return (
    <article className="article">
      <Crumbs crumbs={crumbs} label={LOOP_COPY.crumbsLabel} separator={LOOP_COPY.crumbsSeparator} className="article__crumbs" />

      <LoopHead view={view} />

      <TryPanel view={view} rates={rates} setAmountText={setAmountText} setLeverage={setLeverage} />

      {/* ------------------------------------------------------------ how it works */}
      <section className="article__section" aria-labelledby="works-title">
        <h2 className="section-head" id="works-title">
          {howItWorks.heading}
        </h2>
        <MoneyPath diagram={diagram} spread={position.spread} fill={leverage.fill} usdOf={usdOf} />
      </section>

      <LoopHistory view={view} built={built} range={range} onRange={onRange} />

      {/* ------------------------------------------------------------ result, rewards, notes */}
      <div className={`article__back${rewards ? ' has-rewards' : ''}`}>
        <section className="article__section article__parts" aria-labelledby="parts-title">
          <h2 className="section-head" id="parts-title">
            {typeset(parts.heading)}
          </h2>
          <ResultLedger parts={parts} />
        </section>

        {rewards && (
          <section className="article__section article__rewards" aria-labelledby="rewards-title">
            <header className="section-top">
              <h2 className="section-head" id="rewards-title">
                {rewards.heading}
              </h2>
              <p className="section-hint article__rewards-hint">{rewards.hint}</p>
            </header>
            <ListingTable caption={rewards.heading} columns={rewardColumns(rewards.columns)} rows={rewards.rows} rowKey={(row) => row.key} plain className="rewards" />
            <p className="article__explainer">{typeset(rewards.explainer)}</p>
          </section>
        )}

        <section className="article__section article__notes" aria-labelledby="notes-title">
          <h2 className="section-head" id="notes-title">
            {notes.heading}
          </h2>
          <Notes notes={notes} />
        </section>
      </div>
    </article>
  );
}
