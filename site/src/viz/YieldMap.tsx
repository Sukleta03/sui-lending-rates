import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useDrawOnView } from '../motion/draw.ts';
import { round2 } from './plot.ts';
import { GAP, MARK, markBox, placeCaptions, placeNames, yieldMapScale, type YieldMapPoint, type YieldMapQuadrants } from './YieldMap.layout.ts';
import './YieldMap.css';

/**
 * YieldMap: every fund as a mark on one plate, what it earned (up) against the dollars it holds
 * (across, on a log scale: $100K, $300K, $1M…). Marks are printed per group in the inks (solid blue,
 * solid ink, open ink square, blue halftone). What the axes mean is said in words at their ends
 * (`axes`). With `quadrants`, the plate is split in four at a size and a rate and each quarter
 * carries a caption in large italics, the top right one ("big and paying well") in blue on a blue
 * tint. Only the `named` (notable) points are named beside their mark (name and rate); hovering or
 * focusing any mark shows its `tip` (name, rate, holdings) over the plate. Captions and names never
 * sit on a mark or on each other (YieldMap.layout.ts); a name with no room is left to the tip.
 * Each mark is a link to the fund's entry on the page, named by `text`. Funds without a measured
 * rate are not plotted (the caller says so in words).
 *
 * The drawing is measured to its column, so its type keeps its size on a phone; the build's plate
 * is scaled to fit until scripts measure it.
 *
 *   <YieldMap points={[{ key, label: 'Ember Earn 9.64%', x: 9.9e6, y: 0.0964, group: 0, named: 0,
 *     href: '#vault-0x…', text: 'Ember Earn: 9.64%, holds $9.9M', tip: ['Ember Earn', '9.64% a year', 'holds $9.9M'] }]}
 *     axes={{ x: 'holds more money →', y: '↑ earned more' }}
 *     quadrants={{ x: 1e6, y: 0.06, captions: { tl: 'small but paying well', tr: 'big and paying well', bl: '…', br: '…' } }}
 *     summary="…" />
 */

const H = 380;
const H_PHONE = 330;
const PHONE = 560;
const PAD = { top: 30, right: 12, bottom: 48, left: 44 };
/** The captions' type, px: the size wanted, then the smallest allowed. */
const CAPTION_SIZES = [18, 16];
const CAPTION_SIZES_PHONE = [15, 13];

/** Dollars, short: "$100K", "$3M". */
function dollars(value: number): string {
  return value >= 1e6 ? `$${value / 1e6}M` : `$${value / 1e3}K`;
}

export default function YieldMap({
  points,
  summary,
  axes = null,
  quadrants = null,
  className = '',
}: {
  points: YieldMapPoint[];
  summary: string;
  axes?: { x: string; y: string } | null;
  quadrants?: YieldMapQuadrants | null;
  className?: string;
}) {
  const box = useRef<HTMLElement>(null);
  const ink = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(1320);
  const [active, setActive] = useState<string | null>(null);
  // On touch there is no hover: the first tap on a mark shows its facts, the second follows the link,
  // and the mark's target grows to a thumb's width.
  const [coarse, setCoarse] = useState(false);
  const picked = useRef<string | null>(null);
  useDrawOnView(ink, `${points.length > 0}`);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setWidth(Math.max(280, Math.round(element.clientWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const query = window.matchMedia('(pointer: coarse)');
    const read = () => setCoarse(query.matches);
    read();
    query.addEventListener('change', read);
    // A tap anywhere but on a mark puts the facts away.
    const away = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('.ymap__mark')) return;
      picked.current = null;
      setActive(null);
    };
    document.addEventListener('pointerdown', away);
    return () => {
      query.removeEventListener('change', read);
      document.removeEventListener('pointerdown', away);
    };
  }, []);

  if (points.length === 0) return null;
  const hit = coarse ? 44 : MARK * 2;

  const phone = width < PHONE;
  const height = phone ? H_PHONE : H;
  const scale = yieldMapScale(points);
  const plot = { x0: PAD.left, y0: PAD.top, x1: width - PAD.right, y1: height - PAD.bottom };
  const xOf = (value: number) =>
    round2(plot.x0 + ((Math.log10(value) - Math.log10(scale.low)) / (Math.log10(scale.high) - Math.log10(scale.low))) * (plot.x1 - plot.x0));
  const yOf = (value: number) => round2(plot.y1 - (value / scale.ceiling) * (plot.y1 - plot.y0));
  const marks = points.map((point) => ({ ...point, cx: xOf(point.x), cy: yOf(point.y) }));

  const split = quadrants === null ? null : { x: xOf(Math.min(scale.high, Math.max(scale.low, quadrants.x))), y: yOf(Math.min(scale.ceiling, Math.max(0, quadrants.y))) };
  const captions =
    quadrants === null || split === null
      ? []
      : placeCaptions(quadrants.captions, split, plot, marks.map((mark) => markBox(mark.cx, mark.cy, 3)), phone ? CAPTION_SIZES_PHONE : CAPTION_SIZES);
  // The names go round the marks and the captions, the most notable first.
  const names = placeNames(
    marks.filter((mark) => mark.named !== null).sort((a, b) => a.named! - b.named!),
    plot,
    [...marks.map((mark) => markBox(mark.cx, mark.cy)), ...captions.map((caption) => caption.box)],
  );
  const tip = marks.find((mark) => mark.key === active) ?? null;

  return (
    <figure ref={box} className={`ymap ${className}`.trim()}>
      <span ref={ink} className="ymap__ink" data-draw="">
        <svg className="ymap__svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={summary}>
          {split && <rect className="ymap__lead" x={split.x} y={plot.y0} width={Math.max(0, plot.x1 - split.x)} height={Math.max(0, split.y - plot.y0)} aria-hidden="true" />}
          <g className="ymap__grid" aria-hidden="true">
            {scale.ticksY.map((value) => (
              <g key={`y${value}`}>
                <line x1={plot.x0} x2={plot.x1} y1={yOf(value)} y2={yOf(value)} className={value === 0 ? 'ymap__floor' : ''} />
                <text x={plot.x0 - 8} y={yOf(value) + 4} textAnchor="end">
                  {`${Math.round(value * 100)}%`}
                </text>
              </g>
            ))}
            {scale.ticksX.map((value, i) => (
              <g key={`x${value}`}>
                <line x1={xOf(value)} x2={xOf(value)} y1={plot.y0} y2={plot.y1} className="ymap__tick" />
                <text x={xOf(value)} y={plot.y1 + 18} textAnchor={i === 0 ? 'start' : i === scale.ticksX.length - 1 ? 'end' : 'middle'}>
                  {dollars(value)}
                </text>
              </g>
            ))}
          </g>
          {axes && (
            <g className="ymap__axes" aria-hidden="true">
              <text x={0} y={PAD.top - 12}>
                {axes.y}
              </text>
              <text x={plot.x1} y={height - 6} textAnchor="end">
                {axes.x}
              </text>
            </g>
          )}
          {captions.map((caption) => (
            <text
              key={caption.corner}
              x={caption.x}
              y={caption.y}
              textAnchor={caption.anchor}
              fontSize={caption.size}
              className={`ymap__caption${caption.corner === 'tr' ? ' ymap__caption--lead' : ''}`}
              aria-hidden="true"
            >
              {caption.lines.map((line, i) => (
                <tspan key={line} x={caption.x} dy={i === 0 ? 0 : caption.leading}>
                  {line}
                </tspan>
              ))}
            </text>
          ))}
          {marks.map((mark, i) => {
            const name = names.get(mark.key);
            return (
              <a
                key={mark.key}
                href={mark.href}
                className={`ymap__mark ymap__mark--g${mark.group}`}
                aria-label={mark.text}
                style={{ '--i': i } as CSSProperties}
                onPointerEnter={() => setActive(mark.key)}
                onPointerLeave={(event) => {
                  if (event.pointerType === 'touch') return;
                  setActive((shown) => (shown === mark.key ? null : shown));
                }}
                onClick={(event) => {
                  // A keyboard click (detail 0) follows the link at once; only a tap picks the mark first.
                  if (!coarse || event.detail === 0 || picked.current === mark.key) return;
                  event.preventDefault();
                  picked.current = mark.key;
                  setActive(mark.key);
                }}
                onFocus={() => setActive(mark.key)}
                onBlur={() => setActive((shown) => (shown === mark.key ? null : shown))}
              >
                <rect x={mark.cx - MARK / 2} y={mark.cy - MARK / 2} width={MARK} height={MARK} className="ymap__dot" />
                <rect x={mark.cx - hit / 2} y={mark.cy - hit / 2} width={hit} height={hit} className="ymap__hit" />
                {name && (
                  <text x={name.x} y={name.y} textAnchor={name.anchor} className="ymap__name" aria-hidden="true">
                    {mark.label}
                  </text>
                )}
              </a>
            );
          })}
        </svg>
      </span>
      {tip && (
        <span
          className={`ymap__tip${tip.cy < plot.y0 + (plot.y1 - plot.y0) * 0.35 ? ' is-below' : ''}`}
          style={
            {
              left: `${round2((tip.cx / width) * 100)}%`,
              top: `${round2((tip.cy / height) * 100)}%`,
              // Its left edge by a mark in the left third, its right edge in the right third, centred between.
              '--tip-x': tip.cx > (width * 2) / 3 ? `calc(-100% + ${MARK}px)` : tip.cx < width / 3 ? `-${MARK}px` : '-50%',
              '--tip-gap': `${MARK / 2 + GAP}px`,
            } as CSSProperties
          }
          aria-hidden="true"
        >
          {tip.tip.map((line, i) => (i === 0 ? <b key={line}>{line}</b> : <span key={line}>{line}</span>))}
        </span>
      )}
    </figure>
  );
}
