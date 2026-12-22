import { useLayoutEffect, useState, type RefObject } from 'react';
import { PHONE_QUERY, TABLET_QUERY } from '../lib/breakpoints.ts';

/** What the charts share: the size a chart is drawn at, the keys that walk its days, the rounding of its positions. */

/** Positions to 1/100 of a px: the server's and the browser's arithmetic may differ in the last digit. */
export const round2 = (px: number) => Math.round(px * 100) / 100;

/**
 * The drawing's size in px: the width of `box`, measured again whenever it changes, and the height
 * for the screen's width. Until it is measured (the server, no scripts) it is 1000 wide at the full
 * height. `shown` is false while the box is not in the page; measuring starts once it is.
 */
export function useMeasuredSize(box: RefObject<HTMLElement | null>, heights: { full: number; tablet: number; phone: number }, shown = true): { w: number; h: number } {
  const { full, tablet, phone } = heights;
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 1000, h: full });
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => {
      const w = Math.round(element.clientWidth);
      const h = window.matchMedia(PHONE_QUERY).matches ? phone : window.matchMedia(TABLET_QUERY).matches ? tablet : full;
      if (w > 0) setSize((old) => (old.w === w && old.h === h ? old : { w, h }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [box, full, tablet, phone, shown]);
  return size;
}

/** The day `key` moves to from `current` (arrows step one, Home and End jump); `null` for any other key. */
export function stepIndex(key: string, current: number, last: number): number | null {
  const next = key === 'ArrowLeft' ? current - 1 : key === 'ArrowRight' ? current + 1 : key === 'Home' ? 0 : key === 'End' ? last : null;
  return next === null ? null : Math.min(last, Math.max(0, next));
}
