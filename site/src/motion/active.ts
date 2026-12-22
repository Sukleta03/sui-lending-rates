import { useEffect, useState, type RefObject } from 'react';

/**
 * Whether an element is worth animating right now: on screen and in a visible tab. Every loop of
 * the system (the ticker, the live fuse) pauses when this turns false.
 */

/** Calls `onChange(active)` whenever the element enters or leaves the screen or the tab hides. */
function watchActive(element: Element, onChange: (active: boolean) => void, rootMargin = '0px'): () => void {
  let onScreen = false;
  let last: boolean | null = null;
  const update = () => {
    const active = onScreen && document.visibilityState === 'visible';
    if (active !== last) {
      last = active;
      onChange(active);
    }
  };
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) onScreen = entry.isIntersecting;
      update();
    },
    { rootMargin },
  );
  observer.observe(element);
  document.addEventListener('visibilitychange', update);
  return () => {
    observer.disconnect();
    document.removeEventListener('visibilitychange', update);
  };
}

/** React form of `watchActive`: false on the server and until the element is first seen. */
export function useActive(ref: RefObject<Element | null>, rootMargin = '0px'): boolean {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    return watchActive(element, setActive, rootMargin);
  }, [ref, rootMargin]);
  return active;
}

/**
 * The safety net under every `onceInView`: an observer that never fires (a page in a background
 * tab, a throttled frame) must not leave a drawing covered for good. One shared sweep checks the
 * waiting elements against the whole window every SWEEP_MS (timers run where observers stall) and
 * on visibilitychange, and lets any element that is on screen through.
 *
 * The check is a fresh IntersectionObserver, whose first report gives every element's place at the
 * browser's own layout time. Reading boxes from the timer (getBoundingClientRect) would force a
 * synchronous layout of the page in the middle of a scroll.
 */
const SWEEP_MS = 700;
const waiting = new Set<{ element: Element; fire: () => void }>();
let sweeper: ReturnType<typeof setInterval> | null = null;
let check: IntersectionObserver | null = null;

/** Whether an observer's entry is on screen: it intersects the window and has a box. */
export function entryOnScreen(entry: Pick<IntersectionObserverEntry, 'isIntersecting' | 'boundingClientRect'>): boolean {
  return entry.isIntersecting && (entry.boundingClientRect.width > 0 || entry.boundingClientRect.height > 0);
}

function sweep(): void {
  check?.disconnect();
  if (waiting.size === 0) {
    check = null;
    if (sweeper !== null) clearInterval(sweeper);
    sweeper = null;
    document.removeEventListener('visibilitychange', sweep);
    return;
  }
  const byElement = new Map<Element, Array<() => void>>();
  for (const entry of waiting) byElement.set(entry.element, [...(byElement.get(entry.element) ?? []), entry.fire]);
  const observer = new IntersectionObserver((entries) => {
    observer.disconnect();
    if (check === observer) check = null;
    for (const entry of entries) if (entryOnScreen(entry)) for (const fire of byElement.get(entry.target) ?? []) fire();
  });
  check = observer;
  for (const element of byElement.keys()) observer.observe(element);
}

function wait(entry: { element: Element; fire: () => void }): () => void {
  waiting.add(entry);
  if (sweeper === null) {
    sweeper = setInterval(sweep, SWEEP_MS);
    document.addEventListener('visibilitychange', sweep);
  }
  return () => waiting.delete(entry);
}

/** Calls `onSeen` once, the first time the element comes into view (or at once without IntersectionObserver). */
export function onceInView(element: Element, onSeen: () => void, rootMargin = '0px 0px -12% 0px'): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    onSeen();
    return () => {};
  }
  let done = false;
  let unwait = () => {};
  const fire = () => {
    if (done) return;
    done = true;
    observer.disconnect();
    unwait();
    onSeen();
  };
  const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && fire(), { rootMargin });
  observer.observe(element);
  unwait = wait({ element, fire });
  return () => {
    done = true;
    observer.disconnect();
    unwait();
  };
}

/** React form of `onceInView`: becomes true once and stays true. */
export function useSeen(ref: RefObject<Element | null>, rootMargin?: string): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || seen) return;
    return onceInView(element, () => setSeen(true), rootMargin);
  }, [ref, rootMargin, seen]);
  return seen;
}
