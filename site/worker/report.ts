/**
 * POST /api/report: a problem report from the site's dialog, checked and sent as one plain-text
 * email to the operator. Pure TypeScript with no import from the Workers runtime, so the tests run
 * it under Node: `handleReport` takes the request and an `Env` whose `EMAIL` binding is the only
 * thing that reaches outside.
 *
 * What it does not do: it keeps no copy of a report, writes no log line with a report's words (and
 * nothing in wrangler.jsonc turns observability on), reads no IP address, sets no cookie, and never
 * echoes what it was sent.
 */
import { REPORT_KIND_LABELS, REPORT_LIMITS, REPORT_TRAP_FIELD, parseReport, type Report } from '../src/core/data/report.ts';
import { SITE_NAME } from '../src/core/data/seo.ts';

/** The Email Service's `send_email` binding (the part used here). With `destination_address` set in wrangler.jsonc it can mail that one address only. */
export interface EmailBinding {
  send(message: { to: string; from: { email: string; name: string }; subject: string; text: string; replyTo?: string }): Promise<unknown>;
}

export interface Env {
  /** The static assets: every path the Worker does not answer. */
  ASSETS: { fetch(request: Request): Promise<Response> };
  EMAIL?: EmailBinding;
  /** The one address reports go to. */
  REPORT_TO: string;
  /** The sender, on the domain onboarded for email. */
  REPORT_FROM: string;
  /** The site's own addresses a report may come from, comma-separated. */
  REPORT_ORIGINS: string;
  /** "1" turns the form off (a 503 until the next deploy): the dialog then offers the mail link. */
  REPORTS_OFF?: string;
}

/**
 * Whether a request's Origin (or, without one, its Referer) is this site's: one of `allowed` (the
 * REPORT_ORIGINS var), or any port on localhost for development. A request with neither is refused.
 */
export function originAllowed(origin: string | null, referer: string | null, allowed: string): boolean {
  const claimed = origin !== null && origin !== '' ? origin : referer;
  if (claimed === null || claimed === '') return false;
  let url: URL;
  try {
    url = new URL(claimed);
  } catch {
    return false;
  }
  if (url.origin === 'null') return false;
  if (allowed.split(',').some((own) => own.trim() === url.origin)) return true;
  return url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
}

const JSON_TYPE = 'application/json';

/** The media type of a Content-Type header, lower case, without parameters. */
function mediaType(contentType: string | null): string {
  return (contentType ?? '').split(';')[0]!.trim().toLowerCase();
}

/**
 * A body as the value it carries: JSON only (the dialog posts JSON; nothing posts a form, and the
 * page without scripts, /report, offers a mail link). Null for any other type or JSON that cannot be read.
 */
export function parseBody(contentType: string | null, text: string): unknown {
  if (mediaType(contentType) !== JSON_TYPE) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The body's text, or null when it is longer than `max` bytes (read as far as needed to know, no further). */
export async function readCapped(request: Request, max: number): Promise<string | null> {
  const declared = request.headers.get('content-length');
  if (declared !== null && Number(declared) > max) return null;
  if (request.body === null) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export interface Mail {
  subject: string;
  text: string;
  replyTo: string | null;
}

/** The email for a report: a subject of fixed words and a checked path, a plain-text body, no HTML. `receivedMs` is the Worker's clock. */
export function mailOf(report: Report, receivedMs: number): Mail {
  const lines = [
    `Kind:      ${REPORT_KIND_LABELS[report.kind]}`,
    `Page:      ${report.path}`,
    `Data time: ${report.dataTime ?? 'not known'}`,
    `Window:    ${report.viewport ?? 'not sent'}`,
    `Browser:   ${report.browser ?? 'not sent'}`,
    `Reply to:  ${report.email ?? 'none given'}`,
    `Received:  ${new Date(receivedMs).toISOString().replace(/\.\d{3}Z$/, 'Z')}`,
  ];
  if (report.figure !== null) lines.push('', 'What the page showed around the figure:', report.figure);
  lines.push('', 'What is wrong:', report.text, '');
  return { subject: `[${SITE_NAME}] ${REPORT_KIND_LABELS[report.kind]}: ${report.path}`, text: lines.join('\n'), replyTo: report.email };
}

/** A small JSON answer. Never carries what was sent. */
function answer(status: number, body: { ok: true } | { ok: false; error: string; field?: string }, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra } });
}

/** The report endpoint. `now` is the clock, a parameter for the tests. */
export async function handleReport(request: Request, env: Env, now: number = Date.now()): Promise<Response> {
  if (request.method !== 'POST') return answer(405, { ok: false, error: 'method_not_allowed' }, { Allow: 'POST' });
  if (env.REPORTS_OFF === '1') return answer(503, { ok: false, error: 'unavailable' });
  const site = request.headers.get('sec-fetch-site');
  if (!originAllowed(request.headers.get('origin'), request.headers.get('referer'), env.REPORT_ORIGINS) || site === 'cross-site') return answer(403, { ok: false, error: 'forbidden' });

  const type = request.headers.get('content-type');
  if (mediaType(type) !== JSON_TYPE) return answer(415, { ok: false, error: 'unsupported_media_type' });
  const body = await readCapped(request, REPORT_LIMITS.bodyBytes);
  if (body === null) return answer(413, { ok: false, error: 'too_large' });

  const parsed = parseReport(parseBody(type, body));
  if (!parsed.ok) {
    // The hidden field is filled only by a script: say "sent" and send nothing, so it learns nothing.
    if (parsed.field === REPORT_TRAP_FIELD) return answer(200, { ok: true });
    return answer(400, { ok: false, error: 'invalid', field: parsed.field });
  }
  const { report } = parsed;
  if (report.openMs < REPORT_LIMITS.openMsMin) return answer(400, { ok: false, error: 'too_fast' });

  if (!env.EMAIL) return answer(503, { ok: false, error: 'unavailable' });
  const mail = mailOf(report, now);
  try {
    await env.EMAIL.send({
      to: env.REPORT_TO,
      from: { email: env.REPORT_FROM, name: `${SITE_NAME} reports` },
      subject: mail.subject,
      text: mail.text,
      ...(mail.replyTo === null ? {} : { replyTo: mail.replyTo }),
    });
  } catch {
    return answer(502, { ok: false, error: 'send_failed' });
  }
  return answer(200, { ok: true });
}
