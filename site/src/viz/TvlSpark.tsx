import { useRef } from 'react';
import { tvlChartView } from '../core/views/apps/series.ts';
import { useDrawOnView } from '../motion/draw.ts';
import './TvlSpark.css';

/**
 * TvlSpark: money held by day as a small area in ink halftone, the way a company report prints a
 * share price beside its figures. The scale (from zero), runs and gaps are core's `tvlChartView`:
 * missing days are not bridged, a lone day is a dot. The last day carries an ink square; the first
 * and last values and the dates are printed under the plate, never on it. Fewer than two days: an
 * empty plate of the same height with `emptyText`.
 *
 *   <TvlSpark series={lastDays(profile.tvl, 365)} label="Held, 1 year" emptyText="One day on record" />
 */

const W = 240;
const H = 56;
const END = 5;

export default function TvlSpark({
  series,
  label,
  emptyText,
}: {
  series: Array<[number, number]>;
  label: string;
  emptyText: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const chart = tvlChartView(series, label);
  useDrawOnView(ref, `${chart !== null}`);

  if (!chart) {
    return (
      <figure className="tspark tspark--empty">
        <span className="tspark__plate" />
        <figcaption className="tspark__caption">{emptyText}</figcaption>
      </figure>
    );
  }

  const { first, last } = chart;
  const top = chart.domain.high || 1;
  const x = (atMs: number) => (last.atMs === first.atMs ? W : ((atMs - first.atMs) / (last.atMs - first.atMs)) * (W - END));
  const y = (value: number) => H - (value / top) * (H - END);
  const line = (run: typeof chart.points) => run.map((point, i) => `${i ? 'L' : 'M'}${x(point.atMs).toFixed(1)},${y(point.value).toFixed(1)}`).join('');
  const area = (run: typeof chart.points) => `${line(run)}L${x(run[run.length - 1]!.atMs).toFixed(1)},${H}L${x(run[0]!.atMs).toFixed(1)},${H}Z`;
  const lone = chart.runs.filter((run) => run.length === 1).map((run) => run[0]!);

  return (
    <figure className="tspark">
      <span ref={ref} className="tspark__ink" data-draw="0px 0px -4% 0px">
        <svg className="tspark__plate" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={chart.summary}>
          {chart.runs.map((run, i) => (
            <path key={`a${i}`} d={area(run)} className="tspark__area" />
          ))}
          {chart.runs.map((run, i) => (
            <path key={`l${i}`} d={line(run)} className="tspark__line" pathLength={1} />
          ))}
          {lone.map((point) => (
            <rect key={point.atMs} x={x(point.atMs) - 1.5} y={y(point.value) - 1.5} width={3} height={3} className="tspark__dot" />
          ))}
          <rect x={x(last.atMs) - END / 2} y={y(last.value) - END / 2} width={END} height={END} className="tspark__end" />
        </svg>
      </span>
      <figcaption className="tspark__caption" aria-hidden="true">
        <span>{first.tipText}</span>
        {/* Parts the two figures in the page's text; the flex row draws no space. */}
        <span className="sr-only"> to </span>
        <span className="tspark__last">{last.tipText}</span>
      </figcaption>
    </figure>
  );
}
