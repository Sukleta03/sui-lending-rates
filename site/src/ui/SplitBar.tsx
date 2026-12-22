import { useRef, type CSSProperties } from 'react';
import type { OfferSplitView } from '../core/views/earn/finder.ts';
import { useDrawOnView } from '../motion/draw.ts';
import './SplitBar.css';

/**
 * SplitBar: a rate as the sum of its parts, one bar printed in the inks: interest in black, bonus
 * rewards in blue, and the coin's own price growth in the lighter spot where it has one. The bar's
 * length is the total against `scale` (the best rate of the list, say), so bars compare down a
 * column. It grows from the left the first time it is seen; on a new value it slides (transform).
 * The words are the core's (`split.text`), next to or under it; the bar itself is decoration.
 *
 *   <SplitBar parts={[{ key: 'interest', value: 0.0412 }, { key: 'rewards', value: 0.013 }]} scale={0.08} />
 */

export interface SplitPart {
  key: string;
  /** A fraction per year; negative parts count as none. */
  value: number;
}

const TONES = ['ink', 'blue', 'sui'] as const;

/**
 * The parts of a rate as the bar draws them. Their order picks their inks: interest, bonus rewards,
 * then the coin's price growth, the last only when the coin has one (`growth`).
 */
export function splitParts(split: OfferSplitView, growth: boolean): SplitPart[] {
  return [
    { key: 'interest', value: split.interestApr },
    { key: 'rewards', value: split.hasRewards ? split.rewardApr : 0 },
    ...(growth ? [{ key: 'growth', value: split.tokenApr }] : []),
  ];
}

export default function SplitBar({ parts, scale, className = '' }: { parts: SplitPart[]; scale?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useDrawOnView(ref);
  const values = parts.map((part) => Math.max(0, part.value));
  const total = values.reduce((sum, value) => sum + value, 0);
  const max = scale !== undefined && scale > 0 ? Math.max(scale, total) : total || 1;
  let start = 0;
  return (
    <span ref={ref} className={`split ${className}`.trim()} data-draw="" aria-hidden="true">
      {parts.map((part, i) => {
        const share = values[i]! / max;
        const style = { '--start': start, '--share': share } as CSSProperties;
        start += share;
        return <span key={part.key} className={`split__part split__part--${TONES[i] ?? 'ink'}`} style={style} />;
      })}
    </span>
  );
}
