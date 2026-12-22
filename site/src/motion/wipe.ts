import { ease, ms } from './tokens.ts';

/**
 * The page-to-page transition: the new page is printed over the old one column by column. Four
 * columns of the sheet are revealed from the top, 40 ms apart (--stagger), each in --dur-3 on
 * --ease-press. It animates the clip-path of `::view-transition-new(root)`; CSS keeps both root
 * snapshots still (base.css), so the old page waits under the new one. Named elements (the shared
 * headline) travel above both.
 */

const COLUMNS = 4;
const SAMPLES = 30;

/** A CSS cubic-bezier as a function of time 0..1. */
function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const a = (p1: number, p2: number) => 1 - 3 * p2 + 3 * p1;
  const b = (p1: number, p2: number) => 3 * p2 - 6 * p1;
  const c = (p1: number) => 3 * p1;
  const at = (t: number, p1: number, p2: number) => ((a(p1, p2) * t + b(p1, p2)) * t + c(p1)) * t;
  const slope = (t: number, p1: number, p2: number) => 3 * a(p1, p2) * t * t + 2 * b(p1, p2) * t + c(p1);
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    // Newton first, bisection when the slope is flat.
    let t = x;
    for (let i = 0; i < 8; i++) {
      const s = slope(t, x1, x2);
      if (Math.abs(s) < 1e-6) break;
      const dx = at(t, x1, x2) - x;
      if (Math.abs(dx) < 1e-5) return at(t, y1, y2);
      t -= dx / s;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    for (let i = 0; i < 24; i++) {
      const value = at(t, x1, x2);
      if (Math.abs(value - x) < 1e-5) break;
      if (value < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return at(t, y1, y2);
  };
}

/** Parses "cubic-bezier(a, b, c, d)"; the press curve when it cannot. */
function curveOf(css: string): (t: number) => number {
  const match = /cubic-bezier\(([^)]+)\)/.exec(css);
  const numbers = match?.[1]?.split(',').map((part) => Number(part.trim()));
  if (numbers && numbers.length === 4 && numbers.every(Number.isFinite)) return cubicBezier(numbers[0]!, numbers[1]!, numbers[2]!, numbers[3]!);
  return cubicBezier(0.7, 0, 0.2, 1);
}

/** The clip of the new page at time `t` (ms): a polygon whose bottom edge steps down column by column. */
function clipAt(t: number, duration: number, stagger: number, curve: (t: number) => number): string {
  const heights = Array.from({ length: COLUMNS }, (_, column) => curve(Math.min(1, Math.max(0, (t - column * stagger) / duration))) * 100);
  const points = ['0% 0%', '100% 0%'];
  for (let column = COLUMNS - 1; column >= 0; column--) {
    const right = ((column + 1) / COLUMNS) * 100;
    const left = (column / COLUMNS) * 100;
    const height = heights[column]!.toFixed(3);
    points.push(`${right}% ${height}%`, `${left}% ${height}%`);
  }
  return `polygon(${points.join(', ')})`;
}

/** Plays the column wipe on a view transition once its pseudo-elements exist. */
export function columnWipe(transition: { ready: Promise<unknown> }): void {
  const duration = ms('--dur-3');
  const stagger = ms('--stagger');
  const total = duration + stagger * (COLUMNS - 1);
  const curve = curveOf(ease('--ease-press'));
  const keyframes: Keyframe[] = [];
  for (let i = 0; i <= SAMPLES; i++) {
    keyframes.push({ clipPath: clipAt((i / SAMPLES) * total, duration, stagger, curve), offset: i / SAMPLES });
  }
  transition.ready
    .then(() => {
      document.documentElement.animate(keyframes, { duration: total, easing: 'linear', fill: 'both', pseudoElement: '::view-transition-new(root)' });
    })
    .catch(() => {
      // The transition was skipped (another navigation started): nothing to wipe.
    });
}
