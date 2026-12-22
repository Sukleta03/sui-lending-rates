import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { reducedMotion } from './prefers.ts';
import { ease, ms } from './tokens.ts';

/**
 * FLIP for lists that reorder: rows keep their place on screen for a frame, then slide to their
 * new one. Children opt in with `data-flip-key`; rows that are new fade in. Layout positions are
 * read with offsetTop/offsetLeft, which transforms do not move, so a reorder during a slide is safe.
 * Transform and opacity only.
 *
 * While it slides a row is an opaque plate (`is-moving`: the list's CSS gives it the ground's
 * colour) lifted above the rows it passes, rows moving up above rows moving down, so text never
 * overprints text.
 *
 * Only rows that would be seen move: a row whose slide stays above or below the window (from its
 * old place to its new one) or a new row off screen just takes its place, so a long list that
 * reorders on a data refresh animates the dozen rows in view and not the hundreds below.
 *
 * An order set before the list's first frame (a filter kept in the address) is taken at once: the
 * visitor asked for nothing to move.
 *
 *   const body = useRef<HTMLTableSectionElement>(null);
 *   useFlip(body, rows.map((r) => r.id).join());
 */
export function useFlip(container: RefObject<HTMLElement | null>, order: string): void {
  const last = useRef<Map<string, { x: number; y: number }> | null>(null);
  const shown = useRef(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => (shown.current = true));
    return () => cancelAnimationFrame(frame);
  }, []);

  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const items = [...root.querySelectorAll<HTMLElement>('[data-flip-key]')];
    const now = new Map<string, { x: number; y: number }>();
    for (const item of items) now.set(item.dataset.flipKey!, { x: item.offsetLeft, y: item.offsetTop });
    const before = last.current;
    last.current = now;
    if (before === null || !shown.current || reducedMotion()) return;

    const duration = ms('--dur-3');
    const stagger = ms('--stagger') / 4;
    const view = window.innerHeight;
    // Read every place first, then write: a write between two reads would lay the page out again.
    // offsetTop counts from the offset parent's padding edge; where that edge is in the window now.
    const tops = new Map<Element | null, number>();
    const topOf = (item: HTMLElement): number => {
      const parent = item.offsetParent;
      let top = tops.get(parent);
      if (top === undefined) {
        top = parent === null ? -window.scrollY : parent.getBoundingClientRect().top + parent.clientTop;
        tops.set(parent, top);
      }
      return top;
    };
    const fades: Array<{ item: HTMLElement; index: number }> = [];
    const slides: Array<{ item: HTMLElement; dx: number; dy: number; moving: boolean }> = [];
    items.forEach((item, index) => {
      const key = item.dataset.flipKey!;
      const from = before.get(key);
      const to = now.get(key)!;
      if (from === undefined) {
        const y = topOf(item) + to.y;
        if (slideSeen(y, y, item.offsetHeight, view)) fades.push({ item, index });
        return;
      }
      const dx = from.x - to.x;
      const dy = from.y - to.y;
      if (dx === 0 && dy === 0) return;
      // A row still sliding from an earlier reorder is handled wherever it is: its slide restarts.
      const top = topOf(item);
      const moving = item.classList.contains('is-moving');
      if (moving || slideSeen(top + from.y, top + to.y, item.offsetHeight, view)) slides.push({ item, dx, dy, moving });
    });

    for (const { item, index } of fades) {
      item.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms('--dur-2'), delay: index * stagger, easing: ease('--ease-ink'), fill: 'backwards' });
    }
    for (const { item, dx, dy, moving } of slides) {
      // Only a row lifted for a slide has one to stop (getAnimations reads the styles again).
      if (moving) for (const running of item.getAnimations()) running.cancel();
      item.classList.add('is-moving');
      item.style.zIndex = dy > 0 ? '2' : '1';
      const animation = item.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], {
        duration,
        easing: ease('--ease-press'),
      });
      const done = () => {
        // A newer slide of the same row keeps it lifted.
        if (item.getAnimations().some((running) => running.playState === 'running')) return;
        item.classList.remove('is-moving');
        item.style.removeProperty('z-index');
      };
      animation.addEventListener('finish', done);
      animation.addEventListener('cancel', done);
    }
  }, [container, order]);
}

/**
 * Whether a row `height` px tall sliding from window position `fromY` to `toY` (its top edge, px
 * from the window's top) is ever in a window `viewHeight` px tall: false when the whole slide stays
 * above or below it.
 */
export function slideSeen(fromY: number, toY: number, height: number, viewHeight: number): boolean {
  return Math.max(fromY, toY) + height > 0 && Math.min(fromY, toY) < viewHeight;
}
