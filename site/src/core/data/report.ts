/**
 * The problem report ("Found a bug?"): what a report holds and the one set of rules it must meet.
 * The dialog in the browser checks a report with `parseReport` before it sends it, and the Worker
 * (site/worker/report.ts) checks it again with the same function when it arrives: the Worker trusts
 * nothing the browser did. Pure: no DOM, no Workers runtime, no imports.
 */

/** Where the Worker listens, and the static page that explains how to report without scripts. */
export const REPORT_API_PATH = '/api/report';
export const REPORT_PAGE_PATH = '/report';

/** The kinds of problem, in the order the dialog lists them, with the words the email's subject uses. */
export const REPORT_KINDS = ['figure', 'broken', 'other'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export const REPORT_KIND_LABELS: Readonly<Record<ReportKind, string>> = {
  figure: 'Wrong figure',
  broken: 'Page broken',
  other: 'Other',
};

export const REPORT_LIMITS = {
  /** The most bytes the Worker reads from a request. */
  bodyBytes: 8 * 1024,
  textMin: 10,
  textMax: 2000,
  emailMax: 254,
  pathMax: 200,
  /** What the page showed around the "Wrong number?" link. */
  figureMax: 600,
  /** A report sent sooner than this after the dialog opened is a script's, not a reader's (ms). */
  openMsMin: 3000,
  /** And one claiming longer than this is made up: a day. */
  openMsMax: 24 * 60 * 60 * 1000,
} as const;

/**
 * The hidden trap field: no reader sees or reaches it, so only a script fills it. Its name is one
 * no password manager or autofill takes for an address, a site or a name.
 */
export const REPORT_TRAP_FIELD = 'hp_field';

/** The fields of a report, as the browser sends them (one JSON object). */
export type ReportField = 'kind' | 'text' | 'email' | 'path' | 'dataTime' | 'figure' | 'viewport' | 'browser' | 'openMs' | typeof REPORT_TRAP_FIELD;

export interface Report {
  kind: ReportKind;
  /** What is wrong, in the reader's words. Control characters removed, lines kept. */
  text: string;
  /** Where to answer; only if the reader chose to give it. */
  email: string | null;
  /** The page's path with no query: "/loops/stable". */
  path: string;
  /** The time of the rates the page showed, ISO to the second ("2026-12-12T09:55:00Z"). */
  dataTime: string | null;
  /** The sentence the page printed around the figure the reader pointed at. */
  figure: string | null;
  /** The window, "390x844". */
  viewport: string | null;
  /** The browser's name and major version and the operating system's name: "Chrome 131 on Windows". */
  browser: string | null;
  /** How long the dialog had been open, ms. */
  openMs: number;
}

export type ParsedReport = { ok: true; report: Report } | { ok: false; field: ReportField };

// Control characters (but not tab and line feed), the bidirectional overrides that make text read
// backwards, and the line and paragraph separators.
const UNSAFE = /[\0-\x08\x0B-\x1F\x7F-\x9F\u{61C}\u{200E}\u{200F}\u{2028}\u{2029}\u{202A}-\u{202E}\u{2066}-\u{2069}]/gu;

/** Text as it may go into a report or an email: unsafe characters out, line ends as \n, trimmed. */
export function cleanText(value: string): string {
  return value.replace(/\r\n?/g, '\n').replace(UNSAFE, '').trim();
}

/** One line: cleanText, with every run of white space made a single space. */
export function cleanLine(value: string): string {
  return cleanText(value).replace(/\s+/g, ' ');
}

/** The local part: ASCII atext (RFC 5322) in dot-separated runs, so no leading, trailing or double dot. */
const EMAIL_LOCAL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
/** One domain label: ASCII letters, digits and hyphens, not starting or ending with a hyphen, at most 63. */
const EMAIL_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

/**
 * An address of the plain ASCII kind: atext before the @ (no quotes, spaces, controls, invisible
 * or non-ASCII characters, no MIME encoded-word), a domain of at least two LDH labels ending in a
 * top-level domain of two or more letters, 254 characters in all.
 */
export function isEmail(value: string): boolean {
  if (value.length > REPORT_LIMITS.emailMax) return false;
  const at = value.indexOf('@');
  if (at < 1 || at !== value.lastIndexOf('@')) return false;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (local.length > 64 || !EMAIL_LOCAL.test(local) || local.includes('=?')) return false;
  const labels = domain.split('.');
  const tld = labels[labels.length - 1] ?? '';
  return labels.length >= 2 && labels.every((label) => EMAIL_LABEL.test(label)) && /^[A-Za-z]{2,63}$/.test(tld);
}

/** An address as typed, with only ASCII spaces and tabs around it removed: an invisible or other Unicode space stays, and fails isEmail. */
export function trimEmail(value: string): string {
  return value.replace(/^[ \t]+|[ \t]+$/g, '');
}

/** A path of this site: starts with one slash, plain characters, no query, no fragment, no "..". */
export function isSitePath(value: string): boolean {
  return value.length <= REPORT_LIMITS.pathMax && /^\/[A-Za-z0-9\-._~/%]*$/.test(value) && !value.startsWith('//') && !value.includes('..');
}

const ISO_SECONDS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** A time as the report carries it: ISO to the second, in UTC, and a real one (no 31 November, no 25:00). */
export function isReportTime(value: string): boolean {
  if (!ISO_SECONDS.test(value)) return false;
  const ms = Date.parse(value);
  return !Number.isNaN(ms) && new Date(ms).toISOString() === value.replace(/Z$/, '.000Z');
}

const isKind = (value: unknown): value is ReportKind => typeof value === 'string' && (REPORT_KINDS as readonly string[]).includes(value);

/**
 * A report from what arrived: the values of one JSON object. An optional field may be missing or
 * empty. The first field that breaks a rule comes back by name, never its value. A filled trap
 * field (REPORT_TRAP_FIELD, the hidden field only a script fills) is reported as that field.
 */
export function parseReport(raw: unknown): ParsedReport {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, field: 'kind' };
  const input = raw as Record<string, unknown>;
  const fail = (field: ReportField): ParsedReport => ({ ok: false, field });
  /** An optional string field: absent or empty is null; another type is a failure (undefined). */
  const optional = (name: ReportField): string | null | undefined => {
    const value = input[name];
    if (value === undefined || value === null || value === '') return null;
    return typeof value === 'string' ? value : undefined;
  };

  const trap = optional(REPORT_TRAP_FIELD);
  if (trap === undefined || trap !== null) return fail(REPORT_TRAP_FIELD);
  if (!isKind(input['kind'])) return fail('kind');
  const kind = input['kind'];

  if (typeof input['text'] !== 'string') return fail('text');
  const text = cleanText(input['text']);
  const length = [...text].length;
  if (length < REPORT_LIMITS.textMin || length > REPORT_LIMITS.textMax) return fail('text');

  const emailRaw = optional('email');
  if (emailRaw === undefined) return fail('email');
  const email = emailRaw === null ? null : trimEmail(emailRaw);
  if (email !== null && email !== '' && !isEmail(email)) return fail('email');

  if (typeof input['path'] !== 'string' || !isSitePath(input['path'])) return fail('path');
  const path = input['path'];

  const timeRaw = optional('dataTime');
  if (timeRaw === undefined || (timeRaw !== null && !isReportTime(timeRaw))) return fail('dataTime');

  const figureRaw = optional('figure');
  if (figureRaw === undefined) return fail('figure');
  const figure = figureRaw === null ? null : cleanLine(figureRaw);
  if (figure !== null && [...figure].length > REPORT_LIMITS.figureMax) return fail('figure');

  const viewportRaw = optional('viewport');
  if (viewportRaw === undefined || (viewportRaw !== null && !/^\d{2,5}x\d{2,5}$/.test(viewportRaw))) return fail('viewport');

  const browserRaw = optional('browser');
  if (browserRaw === undefined || (browserRaw !== null && !/^[A-Za-z0-9 .+()-]{1,60}$/.test(browserRaw))) return fail('browser');

  const openRaw = input['openMs'];
  const openMs = typeof openRaw === 'number' ? openRaw : Number.NaN;
  if (!Number.isFinite(openMs) || openMs < 0 || openMs > REPORT_LIMITS.openMsMax) return fail('openMs');

  return {
    ok: true,
    report: {
      kind,
      text,
      email: email === '' ? null : email,
      path,
      dataTime: timeRaw,
      figure: figure === '' ? null : figure,
      viewport: viewportRaw,
      browser: browserRaw,
      openMs: Math.round(openMs),
    },
  };
}
