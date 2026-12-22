import { useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { nearestPointIndex, type HistoryChartView } from '../core/data/series-chart.ts';
import { typeset } from '../lib/typeset.ts';
import { useDrawOnView } from '../motion/draw.ts';
import { Annotation } from '../ui/Annotation.tsx';
import { round2, stepIndex, useMeasuredSize } from './plot.ts';
import './HistoryChart.css';

/**
 * HistoryChart: a daily series printed the way a business paper prints a price chart. The area
 * under the line is screened in a blue halftone (red under zero), the scale is a real axis (the
 * core's grid lines; the core's day labels under a ticked base line). Nothing is written on the
 * plot itself, so no label ever covers the line:
 *
 * - the right-hand gutter holds the scale's figures, the latest day's figure as an ink tag at its
 *   height and the picked average as a dashed tag at the dashed rule's height (the key of the
 *   average is its pressed button); a scale figure a tag would touch is left out;
 * - the highest and the lowest day are ringed by the blue pencil and named in a lane reserved
 *   above and below the plot, a hairline down (or up) to the ring.
 *
 * Days missing from the history are not bridged: each run of days is drawn on its own, a lone day
 * as a dot. Under the pointer (or with the arrow keys once the chart has focus) a hairline stands
 * on the nearest day (core's nearestPointIndex) and its figure is called out. The chart is an
 * image to screen readers, named with the core's summary.
 *
 * The plot is drawn at the width it is given (measured), so the halftone and the strokes keep their
 * size; before it is measured (and without scripts) it is drawn 1000 wide and scaled.
 *
 * `size="compact"` prints the same chart lower, for a column entry (a vault's share price): the
 * lanes, the gutter and the tags keep their size, so its labels stay as legible as the full chart's.
 *
 *   <HistoryChart chart={view.history.chart} average={{ apr, label, aprText }} />
 *   <HistoryChart chart={growth.chart} size="compact" />
 */

/** The plot's height: about 2.7 : 1 on a desktop column, lower on tablets and phones. */
const H = 360;
const H_TABLET = 300;
const H_PHONE = 240;
/** The compact chart's heights, by the same breakpoints. */
const COMPACT = { H: 210, H_TABLET: 190, H_PHONE: 176 } as const;
/** The lanes above and below the data, where the highest and lowest days are named. */
const LANE = 24;
/** The right-hand gutter the figures and tags stand in (the line stops short of them). */
const GUTTER = 64;
/** The height of one gutter label, and the least distance between two. */
const TAG = 16;

export interface HistoryChartProps {
  chart: HistoryChartView;
  /** The average drawn as the dashed rule, with its words. */
  average?: { apr: number; label: string; aprText: string } | null;
  /** 'compact': a lower plot for a column entry. */
  size?: 'full' | 'compact';
  className?: string;
}

interface Tag {
  key: string;
  y: number;
  text: string;
  kind: 'latest' | 'average';
}

/** Two tags pushed apart to at least a tag's height, the latest day's keeping its place. */
function placeTags(tags: Tag[], top: number, bottom: number): Array<Tag & { at: number }> {
  const placed = tags.map((tag) => ({ ...tag, at: Math.min(bottom, Math.max(top, tag.y)) }));
  const [latest, average] = [placed.find((tag) => tag.kind === 'latest'), placed.find((tag) => tag.kind === 'average')];
  if (latest && average && Math.abs(latest.at - average.at) < TAG + 2) {
    const below = average.y >= latest.y;
    average.at = below ? latest.at + TAG + 2 : latest.at - TAG - 2;
    if (average.at > bottom) average.at = latest.at - TAG - 2;
    if (average.at < top) average.at = latest.at + TAG + 2;
  }
  return placed;
}

export default function HistoryChart({ chart, average = null, size: kind = 'full', className = '' }: HistoryChartProps) {
  const box = useRef<HTMLDivElement>(null);
  const heights = kind === 'compact' ? COMPACT : { H, H_TABLET, H_PHONE };
  // Clip paths of their own: a page may print several charts.
  const clip = `hchart-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { w, h } = useMeasuredSize(box, { full: heights.H, tablet: heights.H_TABLET, phone: heights.H_PHONE });
  const [hover, setHover] = useState<number | null>(null);
  useDrawOnView(box, chart.summary);

  const top = LANE + 8;
  const bottom = h - LANE - 4;
  const plotW = Math.max(1, w - GUTTER);

  const model = useMemo(() => {
    const first = chart.first.atMs;
    const span = Math.max(1, chart.last.atMs - first);
    const { low, high } = chart.domain;
    const x = (atMs: number) => round2(((atMs - first) / span) * plotW);
    const y = (value: number) => round2(top + (1 - (value - low) / (high - low || 1)) * (bottom - top));
    const floor = y(chart.floor);
    const zero = y(Math.min(Math.max(0, low), high));
    const runs = chart.runs.map((run) => ({
      line: run.map((point, i) => `${i === 0 ? 'M' : 'L'}${x(point.atMs)} ${y(point.value)}`).join(''),
      area: `M${x(run[0]!.atMs)} ${floor}${run.map((point) => `L${x(point.atMs)} ${y(point.value)}`).join('')}L${x(run[run.length - 1]!.atMs)} ${floor}Z`,
      lone: run.length === 1 ? { x: x(run[0]!.atMs), y: y(run[0]!.value) } : null,
    }));
    const at = (point: { atMs: number; value: number }) => ({ x: x(point.atMs), y: y(point.value) });
    const last = at(chart.last);
    const averageY = average ? y(average.apr) : null;

    // The tags first; a scale figure (it stands just above its rule) that a tag would touch is left out.
    // An average that prints as the latest day's figure needs no tag of its own: the latest day's
    // tag already stands at that height, and the dashed rule still runs through it.
    const tags = placeTags(
      [
        { key: 'latest', y: last.y, text: chart.last.valueText, kind: 'latest' as const },
        ...(average && averageY !== null && average.aprText !== chart.last.valueText ? [{ key: 'average', y: averageY, text: average.aprText, kind: 'average' as const }] : []),
      ],
      top + TAG / 2,
      bottom - TAG / 2,
    );
    const ticksY = chart.ticksY
      .map((tick) => ({ y: y(tick.value), text: tick.text, zero: Math.abs(tick.value) < 1e-12 }))
      .map((tick) => ({ ...tick, shown: tags.every((tag) => tick.y - 2 < tag.at - TAG / 2 - 2 || tick.y - TAG - 2 > tag.at + TAG / 2 + 2) }));

    return {
      x,
      y,
      runs,
      zero,
      floor,
      crossesZero: low < 0,
      ticksY,
      ticksX: chart.ticksX.map((tick) => ({ x: x(tick.atMs), text: tick.text })),
      highest: at(chart.highest),
      lowest: at(chart.lowest),
      last,
      flat: chart.highest.value === chart.lowest.value,
      averageY,
      tags,
    };
  }, [chart, plotW, top, bottom, average]);

  const point = hover === null ? null : chart.points[hover] ?? null;

  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const share = Math.min(1, Math.max(0, (event.clientX - rect.left) / (rect.width * (plotW / w))));
    const atMs = chart.first.atMs + share * (chart.last.atMs - chart.first.atMs);
    setHover(nearestPointIndex(chart.points, atMs));
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = chart.points.length - 1;
    const now = hover ?? last;
    const next = stepIndex(event.key, now, last);
    if (next === null) return;
    event.preventDefault();
    setHover(next);
  };

  // A lane label over the plot's columns: centred on its day, kept inside the plot (never in the gutter).
  const lane = (px: number, inLane: 'top' | 'bottom') => {
    const share = px / plotW;
    return {
      left: `${(px / w) * 100}%`,
      top: inLane === 'top' ? '0' : 'auto',
      bottom: inLane === 'bottom' ? '0' : 'auto',
      '--anchor': share < 0.12 ? '-12px' : share > 0.88 ? 'calc(-100% + 12px)' : '-50%',
    } as CSSProperties;
  };
  const pct = (py: number) => `${(py / h) * 100}%`;

  return (
    <figure className={`hchart ${className}`.trim()}>
      <div
        ref={box}
        className="hchart__plot"
        data-draw=""
        tabIndex={0}
        role="img"
        aria-label={`${chart.summary}.${average ? ` ${average.label}: ${average.aprText}.` : ''}`}
        style={{ '--plot-ratio': `${w} / ${h}` } as CSSProperties}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKey}
        onBlur={() => setHover(null)}
      >
        <svg viewBox={`0 0 ${w} ${h}`} focusable="false" aria-hidden="true">
          {model.ticksY.map((tick) => (
            <line key={tick.y} className={tick.zero && model.crossesZero ? 'hchart__grid hchart__grid--zero' : 'hchart__grid'} x1={0} x2={w} y1={tick.y} y2={tick.y} />
          ))}
          <clipPath id={`${clip}-up`}>
            <rect x={0} y={0} width={w} height={model.zero} />
          </clipPath>
          <clipPath id={`${clip}-down`}>
            <rect x={0} y={model.zero} width={w} height={Math.max(0, h - model.zero)} />
          </clipPath>
          <g>
            {model.runs.map((run, i) => (
              <g key={i}>
                <path d={run.area} className="hchart__area--up" clipPath={`url(#${clip}-up)`} />
                <path d={run.area} className="hchart__area--down" clipPath={`url(#${clip}-down)`} />
              </g>
            ))}
          </g>
          {model.averageY !== null && <line className="hchart__average" x1={0} x2={plotW + 6} y1={model.averageY} y2={model.averageY} />}
          {model.runs.map((run, i) =>
            run.lone ? <rect key={i} className="hchart__lone" x={run.lone.x - 2} y={run.lone.y - 2} width={4} height={4} /> : <path key={i} d={run.line} className="hchart__line" />,
          )}
          {/* Hairlines from the lanes' names to the rings. */}
          <line className="hchart__tick" x1={model.highest.x} x2={model.highest.x} y1={LANE - 2} y2={Math.max(LANE - 2, model.highest.y - 9)} />
          {!model.flat && <line className="hchart__tick" x1={model.lowest.x} x2={model.lowest.x} y1={Math.min(h - LANE + 2, model.lowest.y + 9)} y2={h - LANE + 2} />}
          {/* The latest day: a square on the line and a leader to its tag in the gutter. */}
          <line className="hchart__leader" x1={model.last.x + 5} x2={plotW + 6} y1={model.last.y} y2={model.tags[0]!.at} />
          <rect className="hchart__end" x={model.last.x - 4} y={model.last.y - 4} width={8} height={8} />
          {point && (
            <g className="hchart__hover">
              <line x1={model.x(point.atMs)} x2={model.x(point.atMs)} y1={top - 8} y2={h} />
              <rect x={model.x(point.atMs) - 4} y={model.y(point.value) - 4} width={8} height={8} />
            </g>
          )}
        </svg>
        {/* The pencil's rings round the highest and the lowest day. */}
        <span className="hchart__ring" style={{ left: `${(model.highest.x / w) * 100}%`, top: pct(model.highest.y) }} aria-hidden="true">
          <Annotation kind="circle" delay={700} />
        </span>
        {!model.flat && (
          <span className={`hchart__ring${chart.lowest.value < 0 ? ' hchart__ring--risk' : ''}`} style={{ left: `${(model.lowest.x / w) * 100}%`, top: pct(model.lowest.y) }} aria-hidden="true">
            <Annotation kind="circle" delay={900} />
          </span>
        )}
        {model.ticksY.map((tick) =>
          tick.shown ? (
            <span key={tick.y} className="hchart__tick-y" style={{ top: pct(tick.y) }} aria-hidden="true">
              {typeset(tick.text)}
            </span>
          ) : null,
        )}
        {model.tags.map((tag) => (
          <span key={tag.key} className={`hchart__tag hchart__tag--${tag.kind}`} style={{ top: pct(tag.at) }} aria-hidden="true">
            {typeset(tag.text)}
          </span>
        ))}
        <span className="hchart__mark" style={lane(model.highest.x, 'top')} aria-hidden="true">
          high <b>{typeset(chart.highest.valueText)}</b>
        </span>
        {!model.flat && (
          <span className="hchart__mark" style={lane(model.lowest.x, 'bottom')} aria-hidden="true">
            low <b>{typeset(chart.lowest.valueText)}</b>
          </span>
        )}
        {point && (
          <span className="hchart__callout" style={{ ...lane(model.x(point.atMs), 'top'), top: pct(top - 8), bottom: 'auto' }} aria-hidden="true">
            {typeset(point.tipText)}
          </span>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {point ? point.tipText : ''}
      </p>
      <div className="hchart__axis" aria-hidden="true">
        {model.ticksX.map((tick) => (
          <span key={tick.text + tick.x} className="hchart__tick-x" style={{ left: `${(tick.x / w) * 100}%` }}>
            {tick.text}
          </span>
        ))}
      </div>
    </figure>
  );
}
