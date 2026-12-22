import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import Flap from './Flap.tsx';
import './RuledSlider.css';

/**
 * RuledSlider: a slide rule. An engraved scale (a hairline every minor step, a longer stroke every
 * major one, figures at the marks) with a blue cursor you drag along it; optionally a second scale
 * read off under the rule (`scale`: what each position gives, e.g. the APR at each leverage) and
 * tone bands along the rule (`zones`: where the health turns watch or tight; only tight is red).
 * The value stands on flaps beside the label.
 *
 * It is a native range input underneath (transparent, over the drawing), so pointer and screen
 * readers work as everywhere; the keys are the slide rule's own: arrows move one `keyStep`
 * (Shift: one `step`), Page Up / Page Down one `pageStep`, Home and End go to the ends.
 *
 *   <RuledSlider label="Leverage" min={1} max={8.5} step={0.01} keyStep={0.1} pageStep={1}
 *     value={x} onChange={setX} valueText="×3.00"
 *     scale={{ label: 'APR', marks: [{ value: 2, text: '31%' }] }}
 *     zones={[{ from: 6.2, to: 8.5, tone: 'tight' }]} />
 */

export interface RuledMark {
  value: number;
  text: string;
}

export interface RuledZone {
  from: number;
  to: number;
  tone: 'watch' | 'tight';
  /** A word printed in the band (decorative; say it in text elsewhere). */
  label?: string;
}

export interface RuledSliderProps {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
  /** The value as read and shown: "×3.0". */
  valueText: string;
  /** Figures engraved over the rule; integers and the ends when omitted. */
  marks?: RuledMark[];
  /** A second scale under the rule: what each position reads as. */
  scale?: { label: string; marks: RuledMark[] };
  /** Tone bands along the rule. */
  zones?: RuledZone[];
  /** Arrow keys move this much; `step` when omitted. */
  keyStep?: number;
  /** Page keys move this much; a tenth of the range when omitted. */
  pageStep?: number;
  /** The input's id (for a label elsewhere); a generated one when omitted. */
  id?: string;
  disabled?: boolean;
  className?: string;
}

/** A tick every `minor`, a longer one every `major`: the finest pair that leaves room between strokes. */
function tickPlan(span: number): { minor: number; major: number } {
  if (span <= 3) return { minor: 0.05, major: 0.5 };
  if (span <= 12) return { minor: 0.1, major: 0.5 };
  if (span <= 30) return { minor: 0.5, major: 1 };
  return { minor: 1, major: 5 };
}

const W = 1000;

/** An attribute's figure to a millionth (the same on the server and in the browser). */
const fine = (value: number) => Math.round(value * 1e6) / 1e6;

/**
 * The rule's width before it is measured (the server, no scripts): a phone's, so the figures
 * printed without scripts never run together; the browser re-engraves at the real width.
 */
const UNMEASURED = { w: 300, ch: 6.6 };

/** The least paper between two figures, in characters: the short leverage marks need more to read apart. */
const UPPER_GAP = 3;
const LOWER_GAP = 1.5;

/** Below this rule width the lower scale keeps at most four figures. */
const NARROW_RULE = 480;

/**
 * Which figures of a row fit: the first (standing from its mark) and the last (ending at its mark)
 * always; inner ones, centred on their marks, only with at least a character of paper to each
 * neighbour (`gap` characters). `most` caps the count (spread evenly); `among` keeps only marks at those values.
 * Mono figures, so a figure's width is its length in characters.
 */
function fitMarks(marks: RuledMark[], at: (value: number) => number, w: number, ch: number, gap = 1, most = Infinity, among: Set<number> | null = null): RuledMark[] {
  if (marks.length <= 2) return marks;
  const first = marks[0]!;
  const last = marks[marks.length - 1]!;
  const span = (mark: RuledMark, kind: 'first' | 'inner' | 'last'): [number, number] => {
    const x = at(mark.value) * w;
    const width = mark.text.length * ch;
    return kind === 'first' ? [x - 2, x - 2 + width] : kind === 'last' ? [x + 2 - width, x + 2] : [x - width / 2, x + width / 2];
  };
  let inner = marks.slice(1, -1).filter((mark) => among === null || among.has(mark.value));
  if (Number.isFinite(most) && inner.length > most - 2) {
    const wanted = Math.max(0, most - 2);
    const picked = new Set<RuledMark>();
    for (let k = 1; k <= wanted; k++) {
      const target = first.value + ((last.value - first.value) * k) / (wanted + 1);
      const nearest = inner.filter((mark) => !picked.has(mark)).sort((a, b) => Math.abs(a.value - target) - Math.abs(b.value - target))[0];
      if (nearest) picked.add(nearest);
    }
    inner = inner.filter((mark) => picked.has(mark));
  }
  const end = span(last, 'last')[0];
  const kept: RuledMark[] = [first];
  let right = span(first, 'first')[1];
  for (const mark of inner) {
    const [l, r] = span(mark, 'inner');
    if (l >= right + gap * ch && r <= end - gap * ch) {
      kept.push(mark);
      right = r;
    }
  }
  kept.push(last);
  return kept;
}

export default function RuledSlider({
  label,
  min,
  max,
  step,
  value,
  onChange,
  valueText,
  marks,
  scale,
  zones = [],
  keyStep,
  pageStep,
  id,
  disabled = false,
  className = '',
}: RuledSliderProps) {
  const generated = useId();
  const inputId = id ?? generated;
  const span = max - min || 1;
  // To 1/10000: the server's and the browser's arithmetic may differ in the last digit (hydration).
  const at = (v: number) => Math.round(Math.min(1, Math.max(0, (v - min) / span)) * 1e4) / 1e4;
  const [dragging, setDragging] = useState(false);

  const plan = useMemo(() => tickPlan(span), [span]);
  const ticks = useMemo(() => {
    const out: Array<{ x: number; kind: 'minor' | 'mid' | 'major' }> = [];
    const first = Math.ceil(min / plan.minor - 1e-9) * plan.minor;
    for (let v = first; v <= max + 1e-9; v += plan.minor) {
      const rounded = Math.round(v / plan.minor) * plan.minor;
      const whole = Math.abs(rounded - Math.round(rounded)) < 1e-6;
      const half = Math.abs(rounded / plan.major - Math.round(rounded / plan.major)) < 1e-6;
      out.push({ x: Math.round(((rounded - min) / span) * W * 100) / 100, kind: whole ? 'major' : half ? 'mid' : 'minor' });
    }
    return out;
  }, [min, max, span, plan]);

  const upper = useMemo<RuledMark[]>(() => {
    if (marks) return marks;
    const out: RuledMark[] = [];
    for (let v = Math.ceil(min); v <= max + 1e-9; v++) out.push({ value: v, text: `×${v}` });
    if (max - Math.floor(max) > 0.05) out.push({ value: max, text: `×${max.toFixed(1)}` });
    return out;
  }, [marks, min, max]);

  // The figures that fit at the rule's measured width (upper first; the lower scale only under kept upper marks).
  const scaleBox = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(UNMEASURED);
  useLayoutEffect(() => {
    const element = scaleBox.current;
    if (!element) return;
    const measure = () => {
      const w = Math.round(element.clientWidth);
      const ch = Math.round(parseFloat(getComputedStyle(element).fontSize) * 0.6 * 100) / 100;
      if (w > 0 && ch > 0) setRoom((old) => (old.w === w && old.ch === ch ? old : { w, ch }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // `at` is new on every render but depends only on `min` and `span`, which stand for it in these two lists.
  const shownUpper = useMemo(() => fitMarks(upper, at, room.w, room.ch, UPPER_GAP), [upper, room, min, span]);
  const shownLower = useMemo(
    () => (scale ? fitMarks(scale.marks, at, room.w, room.ch, LOWER_GAP, room.w < NARROW_RULE ? 4 : Infinity, new Set(shownUpper.map((mark) => mark.value))) : []),
    [scale, shownUpper, room, min, span],
  );

  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const small = event.shiftKey ? step : (keyStep ?? step);
    const page = pageStep ?? span / 10;
    let next: number | null = null;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = value + small;
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        next = value - small;
        break;
      case 'PageUp':
        next = value + page;
        break;
      case 'PageDown':
        next = value - page;
        break;
      case 'Home':
        next = min;
        break;
      case 'End':
        next = max;
        break;
      default:
        return;
    }
    event.preventDefault();
    onChange(clamp(next));
  };

  const style = { '--at': at(value) } as CSSProperties;
  const classes = ['ruled', scale && 'ruled--scaled', disabled && 'is-disabled', dragging && 'is-dragging', className].filter(Boolean).join(' ');

  return (
    <div className={classes} style={style}>
      <div className="ruled__top">
        <label className="ruled__label" htmlFor={inputId}>
          {label}
        </label>
        <output className="ruled__value" htmlFor={inputId} aria-hidden="true">
          <Flap value={valueText} className="flap--head" />
        </output>
      </div>
      <div className="ruled__track">
        <div ref={scaleBox} className="ruled__scale" aria-hidden="true">
          <div className="ruled__figures ruled__figures--upper">
            {/* Blocks, not spans: the figures stand apart (absolute), and a text reader gets one per line, never "0.68%0.68%". */}
            {shownUpper.map((mark) => (
              <div key={mark.value} className="ruled__figure" style={{ '--x': at(mark.value) } as CSSProperties}>
                {mark.text}
              </div>
            ))}
          </div>
          <div className="ruled__zones">
            {zones.map((zone) => (
              <span
                key={`${zone.tone}${zone.from}`}
                className={`ruled__zone ruled__zone--${zone.tone}${zone.to >= max ? ' is-last' : ''}`}
                style={{ '--from': at(zone.from), '--to': at(zone.to) } as CSSProperties}
              />
            ))}
          </div>
          <svg className="ruled__engraving" viewBox={`0 0 ${W} 44`} preserveAspectRatio="none" focusable="false">
            {ticks.map((tick, i) => (
              <line key={i} className={`ruled__tick ruled__tick--${tick.kind}`} x1={tick.x} x2={tick.x} y1={22} y2={tick.kind === 'major' ? 4 : tick.kind === 'mid' ? 11 : 16} />
            ))}
            <line className="ruled__rule" x1={0} x2={W} y1={22.5} y2={22.5} />
            <rect className="ruled__fill" x={0} y={21} width={W} height={3} />
            {shownLower.map((mark) => (
              <line key={mark.value} className="ruled__tick ruled__tick--scale" x1={at(mark.value) * W} x2={at(mark.value) * W} y1={24} y2={32} />
            ))}
          </svg>
          {zones.some((zone) => zone.label) && (
            <div className="ruled__zone-words">
              {/* A band too short for its word keeps its hatch alone (the word is said in text elsewhere). */}
              {zones
                .filter((zone) => zone.label && at(zone.to) - at(zone.from) >= 0.14)
                .map((zone) => (
                  <span key={`${zone.tone}${zone.from}`} className={`ruled__zone-word ruled__zone-word--${zone.tone}`} style={{ '--x': at(zone.from) } as CSSProperties}>
                    {zone.label}
                  </span>
                ))}
            </div>
          )}
          {scale && (
            <div className="ruled__figures ruled__figures--lower">
              {shownLower.map((mark) => (
                <div key={mark.value} className="ruled__figure" style={{ '--x': at(mark.value) } as CSSProperties}>
                  {mark.text}
                </div>
              ))}
            </div>
          )}
          <div className="ruled__rail">
            <span className="ruled__cursor" />
          </div>
        </div>
        <input
          id={inputId}
          className="ruled__input"
          type="range"
          min={fine(min)}
          max={fine(max)}
          step={step}
          value={fine(value)}
          disabled={disabled}
          aria-valuetext={valueText}
          onKeyDown={onKeyDown}
          onPointerDown={() => setDragging(true)}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
          onBlur={() => setDragging(false)}
          // A native range stops on min + n × step: when max is off that grid, its last stop falls
          // short of max, so the last stop is max itself (the pointer reaches the top end).
          onChange={(event) => {
            const next = Number(event.currentTarget.value);
            onChange(next > max - step + 1e-9 ? max : next);
          }}
        />
      </div>
      {scale && (
        <p className="ruled__legend" aria-hidden="true">
          <span className="ruled__legend-key" />
          {scale.label}
        </p>
      )}
    </div>
  );
}
