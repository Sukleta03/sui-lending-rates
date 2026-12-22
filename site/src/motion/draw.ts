import { useEffect, type RefObject } from 'react';
import { onceInView } from './active.ts';
import { reducedMotion } from './prefers.ts';

/**
 * Draw-on-view: an element marked `data-draw` gets the class `is-drawn` the first time it is on
 * screen, which starts its CSS (pen strokes, bars, coins; see base.css). The value of `data-draw`
 * may give the IntersectionObserver root margin. When strokes are not held back (no `draw-ready`
 * on <html>: scripts were late, or motion is reduced) the class is added at once.
 *
 * Static markup is handled by the page runtime; a React island marks its own elements with
 * `useDrawOnView` after hydration (the runtime leaves islands alone, so server and client markup
 * agree when React hydrates).
 */
export function drawOnView(element: HTMLElement): () => void {
  if (element.classList.contains('is-drawn')) return () => {};
  if (!document.documentElement.classList.contains('draw-ready') || reducedMotion()) {
    element.classList.add('is-drawn');
    return () => {};
  }
  return onceInView(element, () => element.classList.add('is-drawn'), element.dataset.draw || '0px 0px -15% 0px');
}

/**
 * `drawOnView` for an element a component renders with `data-draw`. Pass a `stage` that changes
 * when the component swaps that element for a new one (give the element a matching React key), so
 * the new one is drawn too.
 */
export function useDrawOnView(ref: RefObject<HTMLElement | null>, stage: unknown = 0): void {
  useEffect(() => {
    const element = ref.current;
    return element ? drawOnView(element) : undefined;
  }, [ref, stage]);
}
