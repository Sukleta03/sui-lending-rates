import { REPORT_PAGE_PATH } from '../../core/data/report.ts';
import { REPORT_WORDS } from '../../core/views/report.ts';
import './Report.css';

/**
 * "Wrong number?", at the end of a page's "as of" line. A plain link to /report, which explains how
 * to report without scripts; with scripts the report runtime opens the dialog about the line it
 * sits in (the line's words and the time of its rates go in the report). Wrapped in a span with
 * data-nosnippet (search engines honour it on span, div and section only), so a search result's
 * snippet of the dated line never ends in "Wrong number?".
 */
export function WrongNumber() {
  return (
    <>
      {' '}
      <span data-nosnippet="">
        <a className="wrongnumber hit" href={REPORT_PAGE_PATH} data-report="figure" aria-haspopup="dialog">
          {REPORT_WORDS.wrongNumber}
        </a>
      </span>
    </>
  );
}
