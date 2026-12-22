import type { SiteRates } from '../../core/backend.ts';
import { REPORT_PAGE_PATH } from '../../core/data/report.ts';
import { PAGE_RATES_ID } from '../../lib/page-rates.ts';
import { closeReport, openReport } from './dialog.ts';
import { figureLine, firstReportTime, reportTime } from './collect.ts';

/**
 * The report runtime, one module for every page (Astro keeps it across client-side navigations):
 *
 * - one click handler on the document opens the dialog for anything marked `data-report`: the
 *   badge ("badge"), the footer's link ("footer") and the "Wrong number?" link ("figure", which
 *   carries the line it sits in). The links are plain links to /report, so without scripts they
 *   still lead somewhere useful; with scripts the click opens the dialog instead;
 * - the badge is printed hidden and shown here, so a page without scripts has no dead button; it
 *   stays hidden on /report itself.
 *
 * Nothing opens by itself: no timer, no scroll trigger, no pop-up.
 */

function trigger(event: MouseEvent): HTMLElement | null {
  return event.target instanceof Element ? event.target.closest<HTMLElement>('[data-report]') : null;
}

/** The time of the rates the page shows: the line pointed at, then the first time in the page's text, then the build's rates. */
function dataTime(line: Element | null): string | null {
  const own = line?.querySelector('time[datetime]')?.getAttribute('datetime');
  const shown = [...document.querySelectorAll('main time[datetime]')].filter((time) => time.closest('.doc__updated') === null).map((time) => time.getAttribute('datetime'));
  let built: string | null = null;
  try {
    const rates = JSON.parse(document.getElementById(PAGE_RATES_ID)?.textContent ?? 'null') as Pick<SiteRates, 'updatedAtMs'> | null;
    built = rates ? reportTime(new Date(rates.updatedAtMs).toISOString()) : null;
  } catch {
    built = null;
  }
  return firstReportTime([own, ...shown, built]);
}

document.addEventListener(
  'click',
  (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const from = trigger(event);
    if (!from) return;
    // Capture phase, before the router's own click handler: it leaves a prevented click alone.
    event.preventDefault();
    event.stopPropagation();
    const figure = from.getAttribute('data-report') === 'figure';
    const line = figure ? from.closest('p') : null;
    openReport({
      trigger: from,
      kind: figure ? 'figure' : 'broken',
      figure: line ? figureLine(line.textContent ?? '', from.textContent ?? '') : null,
      dataTime: dataTime(line),
    });
  },
  true,
);

// The badge, everywhere but on /report itself.
document.addEventListener('astro:page-load', () => {
  const badge = document.querySelector<HTMLElement>('[data-report-badge]');
  if (badge) badge.hidden = location.pathname.replace(/\/$/, '') === REPORT_PAGE_PATH;
});
// A page swap while the dialog is open (the browser's Back button) must not leave it behind.
document.addEventListener('astro:before-swap', () => {
  closeReport();
});
