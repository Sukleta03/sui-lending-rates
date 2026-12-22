import { drawOnView } from './draw.ts';
import { reducedMotion } from './prefers.ts';
import { columnWipe } from './wipe.ts';

/**
 * The page runtime of "press": one module for every page, run once per visit (Astro keeps bundled
 * scripts across client-side navigations), wiring what is not a React island:
 *
 * - the gates: `js` stays on <html> across navigations, `first` (the load choreography) does not;
 *   `draw-ready` (strokes wait to be drawn) only when motion is welcome;
 * - the column wipe between pages, and the shared headline of a navigation (a family's headline,
 *   a loop's title), named on the matching pair only;
 * - a thin blue press bar while the next page loads (feedback within 100 ms);
 * - the running head, shown once the masthead has scrolled away;
 * - draw-on-view: an element with `data-draw` gets `is-drawn` the first time it is on screen, which
 *   starts its CSS (pen strokes, stamps, charts);
 * - scroll scrub: an element with `data-scrub` gets `--p`, 0 until it is all in the window (its
 *   bottom at 95 %) to 1 once its bottom has risen to half of it, every frame it is on screen and
 *   moving (the explainer's drawing): a reader sees it start, not half done. Without scripts or with
 *   reduced motion --p stays at its CSS value (1).
 *
 * Per-page work starts on `astro:page-load` and is undone on `astro:before-swap`.
 */

const root = document.documentElement;
root.dataset.runtime = 'on';

let cleanups: Array<() => void> = [];

function onPage(): void {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
  cleanups.push(runningHead(), drawStatic(), scrub());
}

/** The running head slides in once the masthead has left the screen; inert while hidden. */
function runningHead(): () => void {
  const head = document.querySelector<HTMLElement>('[data-runninghead]');
  const masthead = document.querySelector<HTMLElement>('[data-masthead]');
  if (!head || !masthead) return () => {};
  const observer = new IntersectionObserver(([entry]) => {
    const shown = entry !== undefined && !entry.isIntersecting && entry.boundingClientRect.bottom < 0;
    head.classList.toggle('is-shown', shown);
    head.inert = !shown;
  });
  observer.observe(masthead);
  return () => observer.disconnect();
}

/** `is-drawn` on every static `[data-draw]` once seen (islands mark their own: useDrawOnView). */
function drawStatic(): () => void {
  const items = [...document.querySelectorAll<HTMLElement>('[data-draw]:not(.is-drawn)')].filter((item) => item.closest('astro-island') === null);
  const stops = items.map(drawOnView);
  return () => {
    for (const stop of stops) stop();
  };
}

/** Where a scrubbed drawing's bottom edge starts its motion, and how far up the window it then runs, as shares of the window's height. */
const SCRUB_FROM = 0.95;
const SCRUB_SPAN = 0.45;

/** 0 until the whole drawing is in the window (its bottom at 95 % of it), 1 once its bottom has risen to half of it. */
function progressOf(element: HTMLElement): number {
  const box = element.getBoundingClientRect();
  // A drawing taller than the window (a low landscape phone) starts once it fills most of it.
  const bottom = Math.min(box.bottom, box.top + innerHeight * 0.85);
  const p = (innerHeight * SCRUB_FROM - bottom) / (innerHeight * SCRUB_SPAN);
  return Math.min(1, Math.max(0, p));
}

/** Sets --p on every `[data-scrub]` while it is on screen, at most once a frame. */
function scrub(): () => void {
  const items = [...document.querySelectorAll<HTMLElement>('[data-scrub]')];
  if (items.length === 0 || reducedMotion()) return () => {};
  const shown = new Set<HTMLElement>();
  let frame = 0;
  const set = (element: HTMLElement) => element.style.setProperty('--p', progressOf(element).toFixed(3));
  const update = () => {
    frame = 0;
    for (const element of shown) set(element);
  };
  const request = () => {
    if (frame === 0 && shown.size > 0) frame = requestAnimationFrame(update);
  };
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const element = entry.target as HTMLElement;
      set(element);
      if (entry.isIntersecting) shown.add(element);
      else shown.delete(element);
    }
  });
  for (const element of items) {
    set(element);
    observer.observe(element);
  }
  addEventListener('scroll', request, { passive: true });
  addEventListener('resize', request);
  return () => {
    observer.disconnect();
    removeEventListener('scroll', request);
    removeEventListener('resize', request);
    if (frame !== 0) cancelAnimationFrame(frame);
  };
}

// ---------- navigations ----------
//
// Shared elements are named for one navigation only, on the pair that matches: the headline (or
// loop title) on the page being left, and the headline it becomes on the next page. A name left on
// any other element would print a ghost of it over the wipe.

/** The element on a page that a shared name lands on. */
function sharedTarget(doc: Document, name: string): HTMLElement | null {
  // The loop page's title sits inside an island: its static host takes the name for it (CSS in
  // LoopArticle.css), so nothing inside the island changes before it hydrates.
  if (name === 'loop-title') return doc.querySelector<HTMLElement>('[data-shared-host="loop-title"], [data-shared-name="loop-title"]');
  return doc.querySelector<HTMLElement>(`[data-shared-name="${name}"]`);
}

function onScreen(element: Element): boolean {
  const box = element.getBoundingClientRect();
  return box.bottom > 0 && box.top < innerHeight && box.width > 0;
}

function nameFor(element: HTMLElement, name: string, mark: 'source' | 'target'): void {
  if (element.hasAttribute('data-shared-host')) element.setAttribute('data-shared-into', name);
  else element.style.setProperty('view-transition-name', name);
  element.setAttribute('data-shared-named', mark);
}

/** Drops the names of a navigation; `mark` limits it to the sources or the targets. */
function clearSharedNames(mark?: 'source' | 'target'): void {
  const selector = mark ? `[data-shared-named="${mark}"]` : '[data-shared-named]';
  for (const named of document.querySelectorAll<HTMLElement>(selector)) {
    named.style.removeProperty('view-transition-name');
    named.removeAttribute('data-shared-into');
    named.removeAttribute('data-shared-named');
  }
}

let pendingName: string | null = null;
let finishTimer = 0;

/** The press bar's last beat: it runs out to the edge and fades, then leaves. */
function finishPressBar(): void {
  clearTimeout(finishTimer);
  if (reducedMotion()) {
    root.classList.remove('is-going', 'is-done');
    return;
  }
  root.classList.add('is-going', 'is-done');
  finishTimer = window.setTimeout(() => root.classList.remove('is-going', 'is-done'), 220);
}

document.addEventListener('astro:before-preparation', (event) => {
  clearTimeout(finishTimer);
  root.classList.remove('is-done');
  root.classList.add('is-going');
  clearSharedNames();
  pendingName = null;
  const source = event.sourceElement instanceof HTMLElement ? event.sourceElement : null;
  const path = event.to.pathname;
  // A loop link carries its title into the loop page's headline.
  const title = source?.querySelector<HTMLElement>('[data-shared="loop-title"]');
  if (title && path.startsWith('/loop/')) {
    nameFor(title, 'loop-title', 'source');
    pendingName = 'loop-title';
    return;
  }
  // Any link to a family page carries that family's headline, and any link to an app's profile
  // that app's name in the directory, if it is on screen.
  const family = /^\/loops\/([a-z0-9-]+)\/?$/.exec(path)?.[1];
  const app = /^\/apps\/([a-z0-9-]+)\/?$/.exec(path)?.[1];
  if (family || app) {
    const name = family ? `family-${family}` : `app-${app}`;
    const headline = sharedTarget(document, name);
    if (headline && onScreen(headline)) {
      nameFor(headline, name, 'source');
      pendingName = name;
    }
  }
});

document.addEventListener('astro:before-swap', (event) => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
  const next = event.newDocument.documentElement;
  next.classList.add('js');
  next.classList.remove('first');
  next.classList.toggle('draw-ready', root.classList.contains('draw-ready'));
  next.dataset.runtime = 'on';
  const transition = event.viewTransition;
  if (pendingName) {
    const target = sharedTarget(event.newDocument, pendingName);
    if (target) nameFor(target, pendingName, 'target');
    pendingName = null;
    // The name has done its work once the transition is over.
    transition?.finished.finally(() => clearSharedNames('target'));
  }
  if (transition && 'startViewTransition' in document && !reducedMotion()) columnWipe(transition);
});

document.addEventListener('astro:after-swap', () => {
  finishPressBar();
  // The old page's snapshot has been taken; a named source that lives on (the persisted ticker)
  // must not share its name with the new page's headline.
  clearSharedNames('source');
});
document.addEventListener('astro:page-load', onPage);
