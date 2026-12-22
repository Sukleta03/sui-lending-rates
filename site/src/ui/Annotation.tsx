import { useRef, type CSSProperties } from 'react';
import { useDrawOnView } from '../motion/draw.ts';
import './Annotation.css';

/**
 * Annotation: the editor's blue pencil. A hand-drawn circle or arrow that
 * draws itself the first time it is on screen (motion/draw.ts, data-draw), once. One or two a screen.
 * Decorative: whatever it points at must be said in text too.
 *
 *   <Annotation kind="arrow" direction="up-left" className="lead__arrow" />   // placed by the parent
 */

export type AnnotationKind = 'circle' | 'arrow';

interface Shape {
  viewBox: string;
  /** 'none' stretches the mark over its box (strokes keep their width); arrows keep their shape. */
  fit: 'none' | 'xMidYMid meet';
  paths: string[];
}

const SHAPES: Record<AnnotationKind, Shape> = {
  circle: {
    viewBox: '0 0 200 100',
    fit: 'none',
    paths: ['M168 13C140 1 61 2 27 17C3 29 4 72 40 88C80 102 151 98 182 78C204 63 198 26 160 11C139 5 111 5 90 9'],
  },
  arrow: {
    viewBox: '0 0 120 80',
    fit: 'xMidYMid meet',
    paths: ['M6 9C41 4 93 19 108 64', 'M93 55L108 67L115 49'],
  },
};

export interface AnnotationProps {
  kind: AnnotationKind;
  /** Arrows only: where the head points. */
  direction?: 'down-right' | 'down-left' | 'up-right' | 'up-left';
  /** Milliseconds after it is seen before the pencil starts. */
  delay?: number;
  className?: string;
}

export function Annotation({ kind, direction = 'down-right', delay = 0, className = '' }: AnnotationProps) {
  const shape = SHAPES[kind];
  const ref = useRef<HTMLSpanElement>(null);
  useDrawOnView(ref);
  const style = { '--draw-delay': `${delay}ms` } as CSSProperties;
  return (
    <span ref={ref} className={`annotation annotation--${kind} annotation--${direction} ${className}`.trim()} data-draw="" aria-hidden="true" style={style}>
      <svg viewBox={shape.viewBox} preserveAspectRatio={shape.fit} focusable="false">
        {shape.paths.map((d, i) => (
          <path key={i} className="pen" d={d} pathLength={1} style={i > 0 ? ({ '--draw-delay': `${delay + 260 * i}ms` } as CSSProperties) : undefined} />
        ))}
      </svg>
    </span>
  );
}

/**
 * A pen note for a short label (a table head): the label circled, and a few words written above
 * it with an arrow down to the circle. `tone` 'risk' writes in the red ink (only for risk). Put it
 * inside a positioned box that holds just the label's words. Decorative (aria-hidden): the words
 * repeat in a plain form what the page says elsewhere.
 *
 *   <span class="listing__words">Health at max<PenNote text="how close to liquidation" tone="risk" /></span>
 */
export function PenNote({ text, tone = 'blue', delay = 0, className = '' }: { text: string; tone?: 'blue' | 'risk'; delay?: number; className?: string }) {
  return (
    <span className={`pen-note pen-note--${tone} ${className}`.trim()} aria-hidden="true">
      <Annotation kind="circle" delay={delay} />
      <span className="pen-note__text">{text}</span>
      <Annotation kind="arrow" direction="down-right" delay={delay + 420} />
    </span>
  );
}
