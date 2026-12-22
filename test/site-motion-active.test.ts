/// <reference lib="dom" />
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { entryOnScreen, onceInView } from '../site/src/motion/active.ts';

/** An IntersectionObserver stand-in: records what it observes; a test reports entries by hand. */
class FakeObserver {
  static made: FakeObserver[] = [];
  readonly targets = new Set<Element>();
  disconnected = false;
  readonly callback: (entries: IntersectionObserverEntry[]) => void;
  readonly options: IntersectionObserverInit | undefined;
  constructor(callback: (entries: IntersectionObserverEntry[]) => void, options?: IntersectionObserverInit) {
    this.callback = callback;
    this.options = options;
    FakeObserver.made.push(this);
  }
  observe(target: Element): void {
    this.targets.add(target);
  }
  unobserve(target: Element): void {
    this.targets.delete(target);
  }
  disconnect(): void {
    this.targets.clear();
    this.disconnected = true;
  }
  report(target: Element, isIntersecting: boolean, size = 10): void {
    const box = { width: size, height: size } as DOMRectReadOnly;
    this.callback([{ target, isIntersecting, boundingClientRect: box } as IntersectionObserverEntry]);
  }
}

/** An element whose box must never be read from a timer (that forces a synchronous layout). */
function element(): Element {
  return {
    getBoundingClientRect: () => {
      throw new Error('forced layout');
    },
  } as unknown as Element;
}

const SWEEP_MS = 700;

describe('motion: the draw-on-view safety sweep', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeObserver.made = [];
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: vi.fn(), removeEventListener: vi.fn() });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('lets an element through when the sweep observer finds it on screen, without reading its box', () => {
    const target = element();
    const seen = vi.fn();
    const stop = onceInView(target, seen);
    const primary = FakeObserver.made[0]!;
    // The primary observer never reports (a stalled frame); the sweep checks with a fresh observer.
    vi.advanceTimersByTime(SWEEP_MS);
    const check = FakeObserver.made[1]!;
    expect(check.targets.has(target)).toBe(true);
    expect(check.options?.rootMargin).toBeUndefined();
    check.report(target, true);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(primary.disconnected).toBe(true);
    expect(check.disconnected).toBe(true);
    // Nothing waits any more: the next tick stops the sweeper and makes no new observer.
    vi.advanceTimersByTime(SWEEP_MS * 3);
    expect(FakeObserver.made).toHaveLength(2);
    stop();
  });

  it('keeps an element waiting while it is off screen or has no box, and fires it once', () => {
    const target = element();
    const seen = vi.fn();
    const stop = onceInView(target, seen);
    vi.advanceTimersByTime(SWEEP_MS);
    FakeObserver.made[1]!.report(target, false);
    vi.advanceTimersByTime(SWEEP_MS);
    FakeObserver.made[2]!.report(target, true, 0);
    expect(seen).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SWEEP_MS);
    const last = FakeObserver.made[3]!;
    last.report(target, true);
    last.report(target, true);
    expect(seen).toHaveBeenCalledTimes(1);
    stop();
    // The sweeper stops at its next tick once nothing waits (module state shared by the tests).
    vi.advanceTimersByTime(SWEEP_MS);
  });

  it('drops a sweep observer that never reported when the next sweep starts', () => {
    const target = element();
    const stop = onceInView(target, vi.fn());
    vi.advanceTimersByTime(SWEEP_MS);
    const stalled = FakeObserver.made[1]!;
    vi.advanceTimersByTime(SWEEP_MS);
    expect(stalled.disconnected).toBe(true);
    expect(FakeObserver.made[2]!.targets.has(target)).toBe(true);
    stop();
    vi.advanceTimersByTime(SWEEP_MS * 2);
  });

  it('counts an entry as on screen only when it intersects and has a box', () => {
    const box = (width: number, height: number) => ({ width, height }) as DOMRectReadOnly;
    expect(entryOnScreen({ isIntersecting: true, boundingClientRect: box(10, 0) })).toBe(true);
    expect(entryOnScreen({ isIntersecting: true, boundingClientRect: box(0, 0) })).toBe(false);
    expect(entryOnScreen({ isIntersecting: false, boundingClientRect: box(10, 10) })).toBe(false);
  });
});
