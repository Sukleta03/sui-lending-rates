import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { percent, dayText } from '../core/data/format.ts';
import { nearestPointIndex } from '../core/data/series-chart.ts';
import { historyChart } from '../core/views/loop/history.ts';
import type { SeriesPoint } from '../lib/edition.ts';
import { typeset } from '../lib/typeset.ts';
import { useDrawOnView } from '../motion/draw.ts';
import { round2, stepIndex, useMeasuredSize } from './plot.ts';
import './RateLines.css';

/**
 * RateLines: several rates on one scale with one line in focus, the way a business paper follows
 * one yield against the field: the line in `focus` in Sui blue, heavy, with a dot and its last
 * figure at its end; every other line a thin stroke of ink at a fifth of its strength, so the
 * field reads as a ground and no key is needed to tell the lines apart. Which line is in focus is
 * the caller's (a key under the chart picks it). Days missing from a series are not bridged; a
 * lone day is a dot.
 *
 * Scale and day labels are core's `historyChart` over every day of every line. Under the pointer, or
 * with the arrow keys once the plot has focus, a hairline stands on a day and the callout lists what
 * each line stood at that day.
 *
 * The plot's height is set by CSS and its drawing is stretched to it (strokes keep their width),
 * so the build's markup draws right at any width before scripts measure the plot; the figure at
 * the end of the focus line sits in a gutter of fixed width. `stage` (the coin, say) redraws the
 * lines from the left when it changes.
 *
 *   <RateLines lines={[{ key: 'navi', label: 'NAVI', points }, …]} focus="navi" summary="…" stage="USDC" />
 */

export interface RateLine {
  key: string;
  label: string;
  points: SeriesPoint[];
}

export interface RateLinesProps {
  lines: RateLine[];
  /** The key of the line in focus (blue); none when it matches no line. */
  focus: string | null;
  /** The chart's accessible name. */
  summary: string;
  /** What every figure of the lines is, said beside the last one and in the callout: "7-day avg". */
  unit?: string;
  /** What to say when no line has two days. */
  emptyText: string;
  stage?: string;
  className?: string;
}

/** The plot's height in px, as RateLines.css sets it (phones below 640 px get the lower one). */
const H = 300;
const H_PHONE = 220;
const TOP = 18;

export default function RateLines({ lines, focus, summary, unit = '', emptyText, stage = '', className = '' }: RateLinesProps) {
  const box = useRef<HTMLDivElement>(null);
  const ink = useRef<HTMLSpanElement>(null);
  const [hover, setHover] = useState<number | null>(null);

  const drawn = useMemo(() => lines.filter((line) => line.points.length > 0), [lines]);
  const days = useMemo(() => [...new Set(drawn.flatMap((line) => line.points.map(([atMs]) => atMs)))].sort((a, b) => a - b), [drawn]);
  const ready = days.length >= 2;

  const { w, h } = useMeasuredSize(box, { full: H, tablet: H, phone: H_PHONE }, ready);
  useDrawOnView(ink, `${stage}|${ready}`);

  const model = useMemo(() => {
    const all = drawn.flatMap((line) => line.points.map(([atMs, netApr]) => ({ atMs, netApr }))).sort((a, b) => a.atMs - b.atMs);
    if (all.length < 2 || days.length < 2) return null;
    const scale = historyChart(all);
    const first = days[0]!;
    const span = Math.max(1, days[days.length - 1]! - first);
    const x = (atMs: number) => round2(((atMs - first) / span) * w);
    const { low, high } = scale.domain;
    const y = (value: number) => round2(TOP + (1 - (value - low) / (high - low || 1)) * (h - TOP));
    const paths = drawn.map((line) => {
      const points = line.points.map(([atMs, netApr]) => ({ atMs, netApr }));
      const runs = points.length >= 2 ? historyChart(points).runs : [points.map((p) => ({ atMs: p.atMs, value: p.netApr, valueText: '', tipText: '' }))];
      const last = line.points[line.points.length - 1]!;
      return {
        key: line.key,
        focus: line.key === focus,
        runs: runs.map((run) => ({
          line: run.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.atMs)} ${y(p.value)}`).join(''),
          lone: run.length === 1 ? { x: x(run[0]!.atMs), y: y(run[0]!.value) } : null,
        })),
        end: { x: x(last[0]), y: y(last[1]), value: last[1] },
      };
    });
    return {
      x,
      y,
      // The line in focus is printed last, over the others.
      paths: [...paths.filter((path) => !path.focus), ...paths.filter((path) => path.focus)],
      end: paths.find((path) => path.focus)?.end ?? null,
      ticksY: scale.ticksY.map((tick) => ({ y: y(tick.value), text: tick.text })),
      ticksX: scale.ticksX.map((tick) => ({ x: x(tick.atMs), text: tick.text })),
    };
  }, [drawn, days, w, h, focus]);

  if (model === null) {
    return (
      <figure className={`rlines rlines--empty ${className}`.trim()}>
        <p className="rlines__empty">{emptyText}</p>
      </figure>
    );
  }

  const day = hover === null ? null : (days[hover] ?? null);
  const values =
    day === null
      ? []
      : drawn
          .map((line) => ({ key: line.key, label: line.label, value: line.points.find(([atMs]) => atMs === day)?.[1] ?? null }))
          .filter((entry): entry is { key: string; label: string; value: number } => entry.value !== null)
          .sort((a, b) => b.value - a.value);
  const dayName = day === null ? '' : `${dayText(day)}${unit && `, ${unit}`}`;
  const callout = day === null ? '' : `${dayName}: ${values.map((entry) => `${entry.label} ${percent(entry.value)}%`).join(', ')}`;

  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const share = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const atMs = days[0]! + share * (days[days.length - 1]! - days[0]!);
    setHover(nearestPointIndex(days.map((each) => ({ atMs: each })), atMs));
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = days.length - 1;
    const now = hover ?? last;
    const next = stepIndex(event.key, now, last);
    if (next === null) return;
    event.preventDefault();
    setHover(next);
  };

  const pct = (px: number, of: number) => `${round2((px / of) * 100)}%`;
  const calloutLeft = day === null ? 0 : model.x(day) / w;

  return (
    <figure className={`rlines ${className}`.trim()}>
      <div
        ref={box}
        className="rlines__plot"
        tabIndex={0}
        role="img"
        aria-label={summary}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKey}
        onBlur={() => setHover(null)}
      >
        <span ref={ink} key={stage} className="rlines__ink" data-draw="">
          <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" focusable="false" aria-hidden="true">
            {model.ticksY.map((tick) => (
              <line key={tick.y} className="rlines__grid" x1={0} x2={w} y1={tick.y} y2={tick.y} />
            ))}
            {model.paths.map((path) => (
              <g key={path.key} className={`rlines__series${path.focus ? ' is-focus' : ''}`}>
                {path.runs.map((run, i) =>
                  run.lone ? (
                    <rect key={i} className="rlines__lone" x={run.lone.x - 2.5} y={run.lone.y - 2.5} width={5} height={5} />
                  ) : (
                    <path key={i} d={run.line} className="rlines__line" pathLength={1} />
                  ),
                )}
              </g>
            ))}
            {day !== null && (
              <g className="rlines__hover">
                <line x1={model.x(day)} x2={model.x(day)} y1={0} y2={h} />
                {values.map((entry) => (
                  <rect
                    key={entry.key}
                    className={entry.key === focus ? 'is-focus' : undefined}
                    x={model.x(day) - 3}
                    y={model.y(entry.value) - 3}
                    width={6}
                    height={6}
                  />
                ))}
              </g>
            )}
          </svg>
          {/* The end of the line in focus: a dot and its last figure, in the gutter. Spans, so they keep their shape and size. */}
          {model.end && (
            <>
              <span className="rlines__dot" style={{ left: pct(model.end.x, w), top: pct(model.end.y, h) }} aria-hidden="true" />
              <span className="rlines__end" style={{ left: pct(model.end.x, w), top: pct(model.end.y, h) }} aria-hidden="true">
                {percent(model.end.value)}%{unit && <span className="rlines__unit"> {unit}</span>}
              </span>
            </>
          )}
        </span>
        {model.ticksY.map((tick) => (
          <span key={tick.y} className="rlines__tick-y" style={{ top: pct(tick.y, h) }} aria-hidden="true">
            {typeset(tick.text)}
          </span>
        ))}
        {day !== null && (
          <span
            className="rlines__callout"
            style={{ left: `${round2(calloutLeft * 100)}%`, '--anchor': calloutLeft > 0.6 ? '-100%' : '0%' } as CSSProperties}
            aria-hidden="true"
          >
            <b>{dayName}</b>
            {values.map((entry) => (
              <span key={entry.key} className={entry.key === focus ? 'is-focus' : ''}>
                {entry.label} {percent(entry.value)}%
              </span>
            ))}
          </span>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {callout}
      </p>
      <div className="rlines__axis" aria-hidden="true">
        {model.ticksX.map((tick) => (
          <span key={tick.text + tick.x} className="rlines__tick-x" style={{ left: pct(tick.x, w) }}>
            {tick.text}
          </span>
        ))}
      </div>
    </figure>
  );
}
