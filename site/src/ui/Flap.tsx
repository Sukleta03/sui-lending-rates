import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { onceInView } from '../motion/active.ts';
import { reducedMotion } from '../motion/prefers.ts';
import { ease, ms } from '../motion/tokens.ts';
import { DIGITS, fell, flapSequence, type Mode } from './Flap.sequence.ts';
import './Flap.css';

/**
 * Flap: split-flap characters for numerals of any size. The size comes from the font-size of the
 * context; timing from the motion tokens.
 *
 * - The value is rendered on the server as plain characters, so it reads without scripts.
 * - `mount`: every digit rattles round its drum and lands on its value, staggered from the left.
 *   Use it for the load choreography (the front page's lead). On a hard load the rattle is printed
 *   by CSS from the server's markup (Flap.css, `flap--rattle`): it starts with the first paint, after
 *   --delay-rattle, whatever the time scripts wake, so it is never missed. After a client-side
 *   navigation (no `first` on <html>) the island plays it instead, `delay` ms after it mounts.
 * - `mount="view"`: the same rattle, the first time the figure is on screen (figures below the fold).
 *   A figure already on screen when a hard load's scripts wake later than `LATE_MOUNT_MS` is left
 *   still: it has been read by then.
 * - Whenever `value` changes (the 60 s refresh, a slider), the characters that differ flip: forward
 *   through the digits between old and new when the figure rises, once straight to the new digit when it
 *   falls (a drum has no way back; see Flap.sequence.ts); equal characters stay still.
 * - `pulse`: change the number to make every character flap once (hover feedback in listings).
 * - `plates`: printed from two plates, blue under black; on the first paint of a hard load the blue
 *   plate sits out of register and slides into place (CSS, see Flap.css), then stays.
 * - `cut`: draws the hinge between the halves; for sizes from 36 px up.
 * - `--flap-card` (CSS) is the colour of a flap's card: set it to the background the numerals sit on.
 *
 * The figure is printed once as text: `label` (default: the value) in an sr-only span, read by
 * screen readers, copied with a selection and kept by HTML-to-text tools. The cells hold no text:
 * each carries its character in `data-c` and CSS draws it (Flap.css), so a page's text never reads
 * "58.60%58.60%". Screen readers never hear the intermediate characters.
 * With prefers-reduced-motion every change is instant.
 */
export interface FlapProps {
  value: string;
  /** Accessible text; the value when omitted. */
  label?: string;
  /** Rattle on mount (true) or on first view ('view'). */
  mount?: boolean | 'view';
  /** Milliseconds before the mount rattle starts. */
  delay?: number;
  pulse?: number;
  plates?: boolean;
  cut?: boolean;
  className?: string;
}

/** A hard load whose islands wake after this (ms since navigation start) skips the mount rattle. */
const LATE_MOUNT_MS = 1500;

/** True on the hard load of a page, before the first client-side navigation. */
function hardLoad(): boolean {
  return document.documentElement.classList.contains('first');
}

/** True while the first page of a visit is still within its load choreography. */
function inTimeForMount(): boolean {
  return !hardLoad() || performance.now() < LATE_MOUNT_MS;
}

/** The drum a digit passes on the CSS rattle: d0 (where it starts), then the four faces it shows. */
function drumOf(char: string): string[] | null {
  const steps = flapSequence(char, char, 'rattle');
  return steps.length === 5 ? steps : null;
}

interface Stage {
  box: HTMLSpanElement;
  top: HTMLSpanElement;
  bottom: HTMLSpanElement;
  leafTop: HTMLSpanElement;
  leafBottom: HTMLSpanElement;
  running: Animation[];
}

const stages = new WeakMap<HTMLElement, Stage>();

/** The four parts of a flipping cell, created once beside the cell's glyph (React never sees them). */
function stageOf(cell: HTMLElement): Stage {
  const known = stages.get(cell);
  if (known && known.box.parentElement === cell) return known;
  const box = document.createElement('span');
  box.className = 'flap__stage';
  box.setAttribute('aria-hidden', 'true');
  const part = (name: string) => {
    const element = document.createElement('span');
    element.className = `flap__part flap__part--${name}`;
    box.append(element);
    return element;
  };
  const stage: Stage = { box, top: part('top'), bottom: part('bottom'), leafTop: part('leaf-top'), leafBottom: part('leaf-bottom'), running: [] };
  cell.append(box);
  stages.set(cell, stage);
  return stage;
}

/** The faces of a flipping cell, drawn by CSS from `data-c` like the cell's own character. */
function show(stage: Stage, top: string, bottom: string, leafTop: string, leafBottom: string): void {
  stage.top.dataset.c = top;
  stage.bottom.dataset.c = bottom;
  stage.leafTop.dataset.c = leafTop;
  stage.leafBottom.dataset.c = leafBottom;
}

function settle(cell: HTMLElement): void {
  const stage = stages.get(cell);
  if (stage) {
    for (const animation of stage.running) animation.cancel();
    stage.running = [];
  }
  cell.classList.remove('is-flipping');
}

interface Run {
  cancel(): void;
}

/** Plays every row of `root` (one, or two with plates) from `from` to `to`. Runs before paint. */
function play(root: HTMLElement, from: string, to: string, mode: Mode, delay: number): Run {
  const rows = [...root.querySelectorAll<HTMLElement>(':scope > .flap__row')];
  const target = Array.from(to);
  const source = Array.from(from);
  // A figure that falls flips each changed digit once, straight to its new face; one that rises rolls forward.
  const down = mode === 'change' && fell(from, to);
  const flap = ms('--dur-flap');
  const half = flap / 2;
  const stagger = mode === 'pulse' ? ms('--stagger-flap') / 2 : ms('--stagger-flap');
  const fall = ease('--ease-fall');
  const land = ease('--ease-land');
  const timers: number[] = [];
  const touched: HTMLElement[] = [];

  target.forEach((char, i) => {
    const steps = flapSequence(source[i] ?? ' ', char, mode, down);
    if (steps.length < 2) return;
    const cells = rows.map((row) => row.children[i]).filter((cell): cell is HTMLElement => cell instanceof HTMLElement);
    // Until its turn comes, the cell keeps showing where it starts from.
    for (const cell of cells) {
      const stage = stageOf(cell);
      show(stage, steps[0]!, steps[0]!, steps[0]!, steps[0]!);
      cell.classList.add('is-flipping');
      touched.push(cell);
    }
    const start = delay + i * stagger;
    for (let k = 0; k < steps.length - 1; k++) {
      const a = steps[k]!;
      const b = steps[k + 1]!;
      timers.push(
        window.setTimeout(() => {
          for (const cell of cells) {
            const stage = stageOf(cell);
            for (const animation of stage.running) animation.cancel();
            show(stage, b, a, a, b);
            stage.running = [
              stage.leafTop.animate([{ transform: 'perspective(3em) rotateX(0deg)' }, { transform: 'perspective(3em) rotateX(-90deg)' }], {
                duration: half,
                easing: fall,
                fill: 'forwards',
              }),
              stage.leafBottom.animate([{ transform: 'perspective(3em) rotateX(90deg)' }, { transform: 'perspective(3em) rotateX(0deg)' }], {
                duration: half,
                delay: half,
                easing: land,
                fill: 'both',
              }),
            ];
          }
        }, start + k * flap),
      );
    }
    timers.push(
      window.setTimeout(
        () => {
          for (const cell of cells) settle(cell);
        },
        start + (steps.length - 1) * flap,
      ),
    );
  });

  return {
    cancel() {
      for (const timer of timers) window.clearTimeout(timer);
      for (const cell of touched) settle(cell);
    },
  };
}

export default function Flap({ value, label, mount = false, delay = 0, pulse = 0, plates = false, cut = false, className = '' }: FlapProps) {
  const root = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  const run = useRef<Run | null>(null);
  const mounted = useRef(false);
  const chars = Array.from(value);

  // Mount: the rattle of the load choreography, at once or on first view.
  useLayoutEffect(() => {
    const element = root.current!;
    mounted.current = true;
    let stopWatching: (() => void) | undefined;
    if (mount === 'view' && !reducedMotion()) {
      // Already on screen when the island wakes: part of the load, so the same deadline applies.
      const box = element.getBoundingClientRect();
      const onScreen = box.top < innerHeight && box.bottom > 0;
      if (!onScreen || inTimeForMount()) {
        stopWatching = onceInView(element, () => {
          run.current = play(element, shown.current, shown.current, 'rattle', delay);
        });
      }
    } else if (mount === true && !reducedMotion() && !hardLoad()) {
      // A hard load's rattle is the CSS one (Flap.css); after a navigation the island plays it.
      run.current = play(element, value, value, 'rattle', delay);
    }
    return () => {
      stopWatching?.();
      run.current?.cancel();
    };
    // Mount only: later values are handled by the effect below.
  }, []);

  // A new value: flip what changed.
  useLayoutEffect(() => {
    if (!mounted.current) return;
    const from = shown.current;
    shown.current = value;
    if (from === value) return;
    run.current?.cancel();
    if (!reducedMotion()) run.current = play(root.current!, from, value, 'change', 0);
  }, [value]);

  // A pulse: every character flaps once.
  useEffect(() => {
    if (pulse === 0 || reducedMotion()) return;
    run.current?.cancel();
    run.current = play(root.current!, shown.current, shown.current, 'pulse', 0);
  }, [pulse]);

  // The CSS rattle of a hard load reads each digit's drum from custom properties on its cell. Once it
  // is over the drums are taken off, so a digit added by a later refresh never rattles on its own.
  const [drums, setDrums] = useState(mount === true);
  useEffect(() => {
    if (!drums) return;
    const end = ms('--delay-rattle') + 4 * ms('--dur-flap') + chars.length * ms('--stagger-flap') + ms('--dur-2');
    const timer = window.setTimeout(() => setDrums(false), Math.max(0, end - performance.now()));
    return () => window.clearTimeout(timer);
    // Timed once, from the mount.
  }, []);
  const rattle = mount === true && drums;
  let digitIndex = 0;
  const cellProps = chars.map((char) => {
    const drum = rattle && DIGITS.includes(char) ? drumOf(char) : null;
    if (!drum) return undefined;
    const style: Record<string, string | number> = { '--i': digitIndex++ };
    drum.forEach((face, k) => {
      style[`--d${k}`] = `'${face}'`;
    });
    return style as CSSProperties;
  });

  const row = (tone: 'ink' | 'blue') => (
    <span className={`flap__row flap__row--${tone}`} aria-hidden="true">
      {chars.map((char, i) => (
        <span key={i} className="flap__cell" data-c={char} data-drum={cellProps[i] ? '' : undefined} style={cellProps[i]}>
          {cellProps[i] && <span className="flap__glyph" />}
        </span>
      ))}
    </span>
  );

  const classes = ['flap', plates && 'flap--plates', cut && 'flap--cut', rattle && 'flap--rattle', className].filter(Boolean).join(' ');
  return (
    <span ref={root} className={classes}>
      <span className="sr-only">{label ?? value}</span>
      {plates && row('blue')}
      {row('ink')}
    </span>
  );
}
