/**
 * The geometry of YieldMap, apart from its markup: the scale, where the quadrant captions go and
 * where the names go. Nothing printed may sit on a mark or on anything else printed: a caption is
 * tried in its quadrant's corners (outer corner first) on one line, then on two, then a size
 * smaller; a name is tried beside its mark (right, left, above, below, then a line up or down on
 * either side). What finds no room is left out of print: a caption is left out, a name shows on
 * hover and focus.
 */

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

const inside = (box: Box, bounds: Box) => box.x0 >= bounds.x0 && box.x1 <= bounds.x1 && box.y0 >= bounds.y0 && box.y1 <= bounds.y1;

/** A mark's side, px. */
export const MARK = 10;
/** The names' type: size and the advance of one character of the mono face (0.6 em), px. */
export const FONT = 11;
const CHAR = 6.6;
/** Between a mark and its name, px. */
export const GAP = 6;
/** The advance of one character of the italic text face, in em: generous, so a caption is never wider than its box. */
const CAPTION_EM = 0.5;
/** Between a caption and its quadrant's edges, px. */
const CAPTION_INSET = 6;

/** The box a mark covers, with `pad` px around it. */
export function markBox(cx: number, cy: number, pad = 1): Box {
  return { x0: cx - MARK / 2 - pad, y0: cy - MARK / 2 - pad, x1: cx + MARK / 2 + pad, y1: cy + MARK / 2 + pad };
}

/** The scale of the plate: log steps of 1 and 3 across, steps of 2 (or 1, or 5) percent up. */
export function yieldMapScale(points: Array<{ x: number; y: number }>) {
  const xs = points.map((point) => point.x);
  const low = Math.pow(10, Math.floor(Math.log10(Math.min(...xs))));
  const high = Math.pow(10, Math.ceil(Math.log10(Math.max(...xs))));
  const ticksX: number[] = [];
  for (let decade = low; decade <= high; decade *= 10) {
    ticksX.push(decade);
    if (decade * 3 < high) ticksX.push(decade * 3);
  }
  const top = Math.max(...points.map((point) => point.y), 0.01);
  const step = top > 0.3 ? 0.05 : top > 0.06 ? 0.02 : 0.01;
  const ceiling = Math.ceil((top * 1.08) / step) * step;
  const ticksY: number[] = [];
  for (let value = 0; value <= ceiling + step / 2; value += step) ticksY.push(Math.round(value * 1e6) / 1e6);
  return { low, high, ceiling, ticksX, ticksY };
}

export type Corner = 'tl' | 'tr' | 'bl' | 'br';

export interface YieldMapPoint {
  key: string;
  /** The words printed beside a notable mark: its name and rate. */
  label: string;
  /** Dollars held; must be above 0. */
  x: number;
  /** The rate, a fraction per year. */
  y: number;
  /** Which group's ink (0…3). */
  group: number;
  /**
   * Null, or the place of a notable point in the order names get room (0 first): its `label` is
   * printed beside the mark when there is room. Every mark shows its tip on hover and focus.
   */
  named: number | null;
  href: string;
  /** The mark's accessible name: the facts it stands for. */
  text: string;
  /** The lines shown over the plate on hover and focus, the first in bold. */
  tip: string[];
}

export interface YieldMapQuadrants {
  /** Where the plate is split across (dollars) and up (a rate). */
  x: number;
  y: number;
  captions: Record<Corner, string>;
}

export interface CaptionPlace {
  corner: Corner;
  lines: string[];
  /** The type size, px. */
  size: number;
  /** The anchor's x and the first line's baseline. */
  x: number;
  y: number;
  anchor: 'start' | 'end';
  /** The distance between baselines, px. */
  leading: number;
  box: Box;
}

/** Two lines, broken after a comma ("big," / "paying less"), else at the space nearest the middle ("small but" / "paying well"). */
export function twoLines(text: string): string[] {
  const comma = text.indexOf(', ');
  if (comma > 0) return [text.slice(0, comma + 1), text.slice(comma + 2)];
  const spaces = [...text.matchAll(/ /g)].map((match) => match.index);
  if (spaces.length === 0) return [text];
  const cut = spaces.reduce((best, at) => (Math.abs(at - text.length / 2) < Math.abs(best - text.length / 2) ? at : best));
  return [text.slice(0, cut), text.slice(cut + 1)];
}

/**
 * Where each quadrant's caption goes in `plot` split at (`split.x`, `split.y`), clear of `marks`
 * and of each other; `sizes` from the largest wanted to the smallest allowed. A caption that finds
 * no room is not in the result.
 */
export function placeCaptions(captions: Record<Corner, string>, split: { x: number; y: number }, plot: Box, marks: Box[], sizes: number[]): CaptionPlace[] {
  const sx = Math.min(plot.x1, Math.max(plot.x0, split.x));
  const sy = Math.min(plot.y1, Math.max(plot.y0, split.y));
  const quadrants: Record<Corner, Box> = {
    tl: { x0: plot.x0, y0: plot.y0, x1: sx, y1: sy },
    tr: { x0: sx, y0: plot.y0, x1: plot.x1, y1: sy },
    bl: { x0: plot.x0, y0: sy, x1: sx, y1: plot.y1 },
    br: { x0: sx, y0: sy, x1: plot.x1, y1: plot.y1 },
  };
  const placed: CaptionPlace[] = [];
  for (const corner of ['tr', 'tl', 'br', 'bl'] as const) {
    const text = captions[corner];
    const q = quadrants[corner];
    const room: Box = { x0: q.x0 + CAPTION_INSET, y0: q.y0 + CAPTION_INSET, x1: q.x1 - CAPTION_INSET, y1: q.y1 - CAPTION_INSET };
    const top = corner[0] === 't';
    const left = corner[1] === 'l';
    let found: CaptionPlace | null = null;
    for (const size of sizes) {
      for (const lines of [[text], twoLines(text)]) {
        const width = Math.max(...lines.map((line) => line.length)) * size * CAPTION_EM;
        const leading = Math.round(size * 1.1);
        const height = size + leading * (lines.length - 1) + Math.round(size * 0.25);
        // The outer corner first, then the corners along the split lines.
        for (const [atTop, atLeft] of [
          [top, left],
          [top, !left],
          [!top, left],
          [!top, !left],
        ] as const) {
          const x0 = atLeft ? room.x0 : room.x1 - width;
          const y0 = atTop ? room.y0 : room.y1 - height;
          const box = { x0, y0, x1: x0 + width, y1: y0 + height };
          if (!inside(box, room) || marks.some((mark) => overlaps(mark, box)) || placed.some((other) => overlaps(other.box, box))) continue;
          found = {
            corner,
            lines,
            size,
            x: atLeft ? room.x0 : room.x1,
            y: y0 + Math.round(size * 0.85),
            anchor: atLeft ? 'start' : 'end',
            leading,
            box,
          };
          break;
        }
        if (found) break;
      }
      if (found) break;
    }
    if (found) placed.push(found);
  }
  return placed;
}

export interface NamePlace {
  x: number;
  y: number;
  anchor: 'start' | 'end' | 'middle';
  box: Box;
}

/**
 * Where each name goes, in the order given (the most notable first), or null when it finds no room
 * inside `bounds` clear of `taken` (the marks, the captions) and of the names placed before it.
 */
export function placeNames(marks: Array<{ key: string; label: string; cx: number; cy: number }>, bounds: Box, taken: Box[]) {
  const busy = [...taken];
  const placed = new Map<string, NamePlace | null>();
  for (const mark of marks) {
    const width = mark.label.length * CHAR;
    const half = MARK / 2 + GAP;
    const beside = (side: 1 | -1, shift: number): NamePlace => {
      const x0 = side === 1 ? mark.cx + half : mark.cx - half - width;
      const cy = mark.cy + shift;
      return { x: side === 1 ? mark.cx + half : mark.cx - half, y: cy + FONT / 2 - 1, anchor: side === 1 ? 'start' : 'end', box: { x0, y0: cy - FONT / 2, x1: x0 + width, y1: cy + FONT / 2 } };
    };
    const stacked = (side: 1 | -1): NamePlace => {
      const y0 = side === -1 ? mark.cy - half - FONT : mark.cy + half;
      return { x: mark.cx, y: y0 + FONT - 1, anchor: 'middle', box: { x0: mark.cx - width / 2, y0, x1: mark.cx + width / 2, y1: y0 + FONT } };
    };
    const line = FONT + 2;
    const options = [beside(1, 0), beside(-1, 0), stacked(-1), stacked(1), beside(1, -line), beside(1, line), beside(-1, -line), beside(-1, line)];
    const fit = options.find((option) => inside(option.box, bounds) && !busy.some((box) => overlaps(box, option.box)));
    placed.set(mark.key, fit ?? null);
    if (fit) busy.push(fit.box);
  }
  return placed;
}
