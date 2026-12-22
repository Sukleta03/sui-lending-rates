import { cleanLine, isReportTime, isSitePath, REPORT_LIMITS, REPORT_TRAP_FIELD, trimEmail, type Report } from '../../core/data/report.ts';

/**
 * What the report dialog collects by itself, as pure functions of values the caller reads from the
 * page (nothing here touches the DOM, so the tests run under Node). The dialog shows or names every
 * one of them before sending; none is stored.
 */

/** The page's path with no query or fragment, and no trailing slash except the front page's. "" when it is not a plain site path. */
export function pagePath(pathname: string): string {
  const path = pathname.replace(/\/index\.html$/, '/').replace(/\.html$/, '');
  const trimmed = path.length > 1 ? path.replace(/\/+$/, '') : path;
  return isSitePath(trimmed) ? trimmed : '';
}

/** The window as "390x844". Null for a window with no size (a hidden frame). */
export function viewportSize(width: number, height: number): string | null {
  const w = Math.round(width);
  const h = Math.round(height);
  return w >= 10 && h >= 10 && w <= 99999 && h <= 99999 ? `${w}x${h}` : null;
}

const BROWSERS: ReadonlyArray<[RegExp, string]> = [
  [/\bEdg(?:e|A|iOS)?\/(\d+)/, 'Edge'],
  [/\b(?:OPR|Opera)\/(\d+)/, 'Opera'],
  [/\bSamsungBrowser\/(\d+)/, 'Samsung Internet'],
  [/\b(?:Firefox|FxiOS)\/(\d+)/, 'Firefox'],
  [/\b(?:Chrome|CriOS|Chromium)\/(\d+)/, 'Chrome'],
  [/\bVersion\/(\d+)[\d.]*.*\bSafari\//, 'Safari'],
];

const SYSTEMS: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:iPhone|iPad|iPod)\b/, 'iOS'],
  [/\bAndroid\b/, 'Android'],
  [/\bWindows\b/, 'Windows'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\bMac OS X\b|\bMacintosh\b/, 'macOS'],
  [/\bLinux\b|\bX11\b/, 'Linux'],
];

/**
 * The browser's name and major version and the operating system's name, cut down from the User-Agent
 * ("Chrome 131 on Windows"): enough to reproduce a layout problem, not the whole string a
 * fingerprint is made of. "unknown" for a part it cannot tell.
 */
export function browserFamily(userAgent: string): string {
  let browser = 'unknown';
  for (const [pattern, name] of BROWSERS) {
    const version = pattern.exec(userAgent)?.[1];
    if (version !== undefined) {
      browser = `${name} ${version}`;
      break;
    }
  }
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? 'unknown';
  return `${browser} on ${system}`;
}

/** An ISO time to the second in UTC, "2026-12-12T09:55:00Z", from a `datetime` attribute; null when it is not a time. */
export function reportTime(datetime: string | null | undefined): string | null {
  if (datetime === null || datetime === undefined) return null;
  const ms = Date.parse(datetime);
  if (Number.isNaN(ms)) return null;
  const iso = new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return isReportTime(iso) ? iso : null;
}

/** The first time of the candidates that is a time: the line the reader pointed at, then the page's own, then the build's. */
export function firstReportTime(candidates: ReadonlyArray<string | null | undefined>): string | null {
  for (const candidate of candidates) {
    const time = reportTime(candidate);
    if (time !== null) return time;
  }
  return null;
}

/** The words of the line the reader pointed at, without the link's own text, on one line and cut to the limit. */
export function figureLine(paragraph: string, linkText: string): string | null {
  const line = cleanLine(paragraph.replace(linkText, ' '));
  if (line === '') return null;
  const letters = [...line];
  return letters.length <= REPORT_LIMITS.figureMax ? line : `${letters.slice(0, REPORT_LIMITS.figureMax - 1).join('')}…`;
}

export interface ReportContext {
  path: string;
  dataTime: string | null;
  figure: string | null;
  viewport: string | null;
  browser: string | null;
}

export interface ReportForm {
  kind: Report['kind'];
  text: string;
  email: string;
  /** The hidden trap field (REPORT_TRAP_FIELD): a reader leaves it empty. */
  trap: string;
}

/** The JSON the dialog posts: the form, what was collected and how long the dialog has been open. */
export function reportBody(form: ReportForm, context: ReportContext, openMs: number): Record<string, string | number> {
  const body: Record<string, string | number> = { kind: form.kind, text: form.text, path: context.path, openMs: Math.max(0, Math.round(openMs)), [REPORT_TRAP_FIELD]: form.trap };
  const email = trimEmail(form.email);
  if (email !== '') body['email'] = email;
  if (context.dataTime !== null) body['dataTime'] = context.dataTime;
  if (context.figure !== null) body['figure'] = context.figure;
  if (context.viewport !== null) body['viewport'] = context.viewport;
  if (context.browser !== null) body['browser'] = context.browser;
  return body;
}
