import { useId, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { dayText, percent } from '../core/data/format.ts';
import { type HistoryPoint, averageOf } from '../core/data/strategy.ts';
import { LOOP_COPY } from '../core/views/loop/copy.ts';
import { historyChart, lastDays } from '../core/views/loop/history.ts';
import type { SeriesPoint } from '../lib/edition.ts';
import { typeset } from '../lib/typeset.ts';
import { useActive } from '../motion/active.ts';
import { useDrawOnView } from '../motion/draw.ts';
import { ms } from '../motion/tokens.ts';
import { RUN_LEAP, runPeriodMs, runStrip } from './Sparkline.run.ts';
import './Sparkline.css';

/**
 * Sparkline: a small chart of a daily APR, the way the paper prints a price chart in a story.
 * Scale, runs, highest, lowest and summary come from core's `historyChart`; the average from
 * `averageOf`. Days above zero are screened in blue, days below zero (the loop cost money) in red.
 * Labelled directly, FT-style, never over the line: the highest day is named in a lane above the
 * plot and the lowest in a lane below it, each with an ink tick to its day;
 * the dashed line is the average over the window (named under the chart).
 *
 * Motion: the line is uncovered from the first day to the last the first time it is seen; a dotted
 * blue line at the last day's level runs toward today at a speed set by that rate (a loop paying
 * twice as much runs twice as fast), and stops off screen, in a hidden tab and with reduced motion.
 * The dots are an HTML strip moved by transform (see Sparkline.run.ts), so they cost no main thread.
 *
 * States: `points` undefined = loading, null = could not be loaded, fewer than two days = empty.
 * The chart keeps its height in every state, so nothing moves when the data arrives.
 *
 *   <Sparkline points={series.points} days={90} />
 */

const W = 320;
const H = 88;
const PAD = 6;
/** The end square, kept inside the plot. */
const END = 6;
/** The ink tick between a labelled day and its label. */
const TICK = { gap: 4, length: 5 };

export interface SparklineProps {
  points: SeriesPoint[] | null | undefined;
  /** The window, in days back from the last point. */
  days?: number;
  /** Shown above the chart; the core summary is always given to screen readers. */
  title?: ReactNode;
  /** Said while there are fewer than two days: about a loop unless given. */
  emptyText?: string;
  /** A prefix for the chart's clip ids, when several charts are rendered outside one island. */
  idPrefix?: string;
}

/** Words of the direct labels (design labels; the figures are core's). */
const SPARK_WORDS = { high: 'high', low: 'low' } as const;

export default function Sparkline({ points, days = 90, title, emptyText = LOOP_COPY.historyEmpty, idPrefix }: SparklineProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const id = idPrefix ?? `spark${reactId}`;
  const figure = useRef<HTMLElement>(null);
  const plot = useRef<HTMLDivElement>(null);
  // Watched on the figure: the plot is a new element in every state.
  const active = useActive(figure);
  const model = useMemo(() => {
    if (!points || points.length < 2) return null;
    const all: HistoryPoint[] = points.map(([atMs, netApr]) => ({ atMs, netApr }));
    const shown = lastDays(all, days);
    if (shown.length < 2) return null;
    const chart = historyChart(shown);
    const average = averageOf(shown, days);
    const low = chart.domain.low;
    const high = chart.domain.high;
    const first = chart.first.atMs;
    const span = Math.max(1, chart.last.atMs - first);
    const x = (atMs: number) => ((atMs - first) / span) * W;
    const y = (value: number) => PAD + (1 - (value - low) / (high - low || 1)) * (H - 2 * PAD);
    const zero = y(Math.min(Math.max(0, low), high));
    const lines = chart.runs.map((run) => run.map((point, i) => `${i === 0 ? 'M' : 'L'}${x(point.atMs).toFixed(1)} ${y(point.value).toFixed(1)}`).join(''));
    const areas = chart.runs.map(
      (run) =>
        `M${x(run[0]!.atMs).toFixed(1)} ${zero.toFixed(1)}` +
        run.map((point) => `L${x(point.atMs).toFixed(1)} ${y(point.value).toFixed(1)}`).join('') +
        `L${x(run[run.length - 1]!.atMs).toFixed(1)} ${zero.toFixed(1)}Z`,
    );
    const last = chart.last;
    const point = (p: { atMs: number; value: number; valueText: string }) => ({ x: x(p.atMs), y: y(p.value), text: typeset(p.valueText) });
    return {
      chart,
      lines,
      areas,
      zero,
      crossesZero: low < 0,
      averageY: average ? y(average.apr) : null,
      averageText: average ? `Average, ${average.days} days: ${typeset(`${percent(average.apr)}%`)}` : null,
      lastValue: last.value,
      lastX: Math.min(x(last.atMs), W - END / 2),
      lastY: y(last.value),
      firstText: dayText(chart.first.atMs),
      lastText: dayText(last.atMs),
      highest: point(chart.highest),
      lowest: point(chart.lowest),
      // A flat line has one level: label it once.
      flat: chart.highest.value === chart.lowest.value,
    };
  }, [points, days]);

  const state = points === undefined ? 'loading' : points === null ? 'failed' : model === null ? 'empty' : 'ready';
  useDrawOnView(plot, state);
  const message = state === 'loading' ? LOOP_COPY.historyLoading : state === 'failed' ? LOOP_COPY.historyFailed : state === 'empty' ? emptyText : null;

  // The rate line's speed: --spark-run px a second at 100 % a year, in proportion below and above.
  const runStyle = model ? ({ '--run-period': `${runPeriodMs(model.lastValue, ms('--spark-run'))}ms`, '--run-leap': `${RUN_LEAP}px` } as CSSProperties) : undefined;

  return (
    <figure ref={figure} className={`spark spark--${state}`} aria-busy={state === 'loading' || undefined}>
      {title && <figcaption className="spark__title">{title}</figcaption>}
      <div ref={plot} key={state} className="spark__plot" data-active={active ? '' : undefined} data-draw="" style={runStyle}>
        {model ? (
          <>
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${model.chart.summary}.${model.averageText ? ` ${model.averageText}.` : ''}`} focusable="false">
              <clipPath id={`${id}-up`}>
                <rect x="0" y="0" width={W} height={model.zero} />
              </clipPath>
              <clipPath id={`${id}-down`}>
                <rect x="0" y={model.zero} width={W} height={H - model.zero} />
              </clipPath>
              <g className="spark__areas">
                {model.areas.map((d, i) => (
                  <g key={i}>
                    <path d={d} className="spark__area--up" clipPath={`url(#${id}-up)`} />
                    <path d={d} className="spark__area--down" clipPath={`url(#${id}-down)`} />
                  </g>
                ))}
              </g>
              <line className={model.crossesZero ? 'spark__zero spark__zero--crossed' : 'spark__zero'} x1="0" x2={W} y1={model.zero} y2={model.zero} />
              {model.averageY !== null && <line className="spark__average" x1="0" x2={W} y1={model.averageY} y2={model.averageY} />}
              {model.lines.map((d, i) => (
                <path key={i} d={d} className="spark__line" />
              ))}
              {/* Ticks from the highest day up to its name in the lane above, the lowest down to the lane below. */}
              <line className="spark__tick" x1={model.highest.x} x2={model.highest.x} y1={Math.max(0, model.highest.y - TICK.gap)} y2={-TICK.length} />
              {!model.flat && <line className="spark__tick" x1={model.lowest.x} x2={model.lowest.x} y1={Math.min(H, model.lowest.y + TICK.gap)} y2={H + TICK.length} />}
              <rect className="spark__end" x={model.lastX - END / 2} y={model.lastY - END / 2} width={END} height={END} />
            </svg>
            <span className="spark__run" style={runStrip(model.lastX, model.lastY, W, H, END)} aria-hidden="true">
              <span className="spark__dots" />
            </span>
            <span className="spark__mark spark__mark--above" style={markStyle(model.highest.x, 0)} aria-hidden="true">
              {SPARK_WORDS.high} <b>{model.highest.text}</b>
            </span>
            {!model.flat && (
              <span className="spark__mark spark__mark--below" style={markStyle(model.lowest.x, H)} aria-hidden="true">
                {SPARK_WORDS.low} <b>{model.lowest.text}</b>
              </span>
            )}
          </>
        ) : (
          <div className="spark__state">
            <span className="spark__baseline" aria-hidden="true" />
            <p className="spark__message" role={state === 'failed' ? 'alert' : 'status'}>
              {message}
            </p>
          </div>
        )}
      </div>
      {model && (
        <div className="spark__axis" aria-hidden="true">
          <span>{model.firstText}</span>
          <span>{model.lastText}</span>
        </div>
      )}
      {model?.averageText && (
        <p className="spark__average-text">
          <span className="spark__key" aria-hidden="true" />
          {model.averageText}
        </p>
      )}
    </figure>
  );
}

/** Where a direct label sits: at its point, anchored left, centre or right as the point is near an edge. */
function markStyle(x: number, y: number): CSSProperties {
  const left = (x / W) * 100;
  const anchor = left < 18 ? '0%' : left > 82 ? '-100%' : '-50%';
  return { left: `${left}%`, top: `${(y / H) * 100}%`, '--anchor': anchor } as CSSProperties;
}
