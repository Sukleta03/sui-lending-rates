import { useMemo } from 'react';
import type { BuiltHistory } from '../../core/views/loop/history.ts';
import { builtHistoryView, type LoopReadyView } from '../../core/views/loop/page.ts';
import { typeset } from '../../lib/typeset.ts';
import HistoryChart from '../../viz/HistoryChart.tsx';
import Flap from '../Flap.tsx';
import { ARTICLE_WORDS } from './LoopArticle.words.ts';

/** The loop's history: the chart, with the averages as the buttons that pick its range. */
export default function LoopHistory({
  view,
  built,
  range,
  onRange,
}: {
  view: LoopReadyView;
  /** The history of the build; null without one. */
  built: BuiltHistory | null;
  range: number;
  onRange: (days: number) => void;
}) {
  const { leverage } = view.position;

  // Until the browser's history arrives, the build's (at the leverage the page opens at).
  const history = useMemo(
    () => builtHistoryView(view, built, range),
    [view.history, built, leverage.value, leverage.opening, range],
  );

  return (
    <section className="article__section" aria-labelledby="history-title">
      <header className="section-top">
        <h2 className="section-head" id="history-title">
          {history.heading}
        </h2>
        <p className="section-hint">{history.hint}</p>
      </header>
      {history.state === 'ready' ? (
        <div className="history">
          <div className="history__quotes" role="group" aria-label={ARTICLE_WORDS.averages}>
            {history.averages.map((average) => (
              <button key={average.days} type="button" className="history__average" aria-pressed={average.active} onClick={() => onRange(average.days)}>
                <span className="history__label">{average.label}</span>
                <Flap value={typeset(average.aprText)} className="flap--head history__figure" />
              </button>
            ))}
            <p className="history__last">
              <span className="history__label">{history.lastDay.label}</span>
              <Flap value={typeset(history.lastDay.aprText)} className="flap--head history__figure" />
            </p>
            {history.caveat && <p className="history__caveat">{history.caveat}</p>}
          </div>
          <HistoryChart
            className="history__chart"
            chart={history.chart}
            average={history.averages.find((average) => average.active) ?? null}
          />
        </div>
      ) : (
        <div className={`history history--${history.state}`}>
          <p className="history__message" role={history.state === 'failed' ? 'alert' : 'status'}>
            {history.message}
          </p>
        </div>
      )}
    </section>
  );
}
