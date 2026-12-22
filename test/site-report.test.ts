import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanLine, cleanText, isEmail, isReportTime, isSitePath, parseReport, REPORT_KIND_LABELS, REPORT_LIMITS, REPORT_TRAP_FIELD, trimEmail } from '../site/src/core/data/report.ts';
import { SITE_CONTACT_EMAIL } from '../site/src/core/data/seo.ts';
import { legalText, privacyView, termsView } from '../site/src/core/views/legal.ts';
import { REPORT_DRAFT, REPORT_WORDS, reportMailto, reportPageView } from '../site/src/core/views/report.ts';
import { plain } from '../site/src/core/views/prose.ts';
import { browserFamily, figureLine, firstReportTime, pagePath, reportBody, reportTime, viewportSize, type ReportContext } from '../site/src/ui/report/collect.ts';
import { handleReport, mailOf, originAllowed, parseBody, readCapped, type Env } from '../site/worker/report.ts';
import worker from '../site/worker/index.ts';

const GOOD = { kind: 'figure', text: 'The best loop says 58.60% but the app shows 12%.', path: '/loops/stable', openMs: 8000 };

describe('parseReport', () => {
  it('takes a minimal report and fills the optional parts with null', () => {
    const parsed = parseReport(GOOD);
    expect(parsed).toEqual({ ok: true, report: { kind: 'figure', text: GOOD.text, email: null, path: '/loops/stable', dataTime: null, figure: null, viewport: null, browser: null, openMs: 8000 } });
  });

  it('takes a full report of JSON values, and wants openMs as a number', () => {
    const full = { ...GOOD, email: ' me@example.org\t', dataTime: '2026-12-12T09:55:00Z', figure: 'As of  12 Dec\n2026, the best pays 58.60%', viewport: '390x844', browser: 'Chrome 131 on Windows', [REPORT_TRAP_FIELD]: '' };
    expect(parseReport(full)).toMatchObject({ ok: true, report: { email: 'me@example.org', figure: 'As of 12 Dec 2026, the best pays 58.60%', dataTime: '2026-12-12T09:55:00Z' } });
    expect(parseReport({ ...full, openMs: '8000' })).toEqual({ ok: false, field: 'openMs' });
  });

  it('names the trap field hp_field, a name autofill and password managers leave alone', () => {
    expect(REPORT_TRAP_FIELD).toBe('hp_field');
    expect(REPORT_TRAP_FIELD).not.toMatch(/web|site|url|mail|name|phone|address|user|pass/i);
  });

  it('names the first field that breaks a rule, never its value', () => {
    const bad = (patch: Record<string, unknown>) => parseReport({ ...GOOD, ...patch });
    expect(bad({ kind: 'spam' })).toEqual({ ok: false, field: 'kind' });
    expect(bad({ kind: undefined })).toEqual({ ok: false, field: 'kind' });
    expect(bad({ text: 'short' })).toEqual({ ok: false, field: 'text' });
    expect(bad({ text: '          ' })).toEqual({ ok: false, field: 'text' });
    expect(bad({ text: 'x'.repeat(REPORT_LIMITS.textMax + 1) })).toEqual({ ok: false, field: 'text' });
    expect(bad({ text: 12345678901234 })).toEqual({ ok: false, field: 'text' });
    expect(bad({ email: 'not an email' })).toEqual({ ok: false, field: 'email' });
    expect(bad({ email: ['a@b.co'] })).toEqual({ ok: false, field: 'email' });
    expect(bad({ path: 'https://evil.example/x' })).toEqual({ ok: false, field: 'path' });
    expect(bad({ path: '//evil.example' })).toEqual({ ok: false, field: 'path' });
    expect(bad({ path: '/loops?x=1' })).toEqual({ ok: false, field: 'path' });
    expect(bad({ path: undefined })).toEqual({ ok: false, field: 'path' });
    expect(bad({ dataTime: 'yesterday' })).toEqual({ ok: false, field: 'dataTime' });
    expect(bad({ viewport: '390 x 844' })).toEqual({ ok: false, field: 'viewport' });
    expect(bad({ browser: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 EXTRA EXTRA EXTRA' })).toEqual({ ok: false, field: 'browser' });
    expect(bad({ figure: 'f'.repeat(REPORT_LIMITS.figureMax + 1) })).toEqual({ ok: false, field: 'figure' });
    expect(bad({ openMs: -1 })).toEqual({ ok: false, field: 'openMs' });
    expect(bad({ openMs: REPORT_LIMITS.openMsMax + 1 })).toEqual({ ok: false, field: 'openMs' });
    expect(bad({ openMs: 'soon' })).toEqual({ ok: false, field: 'openMs' });
    expect(bad({ [REPORT_TRAP_FIELD]: 'http://spam.example' })).toEqual({ ok: false, field: REPORT_TRAP_FIELD });
    expect(bad({ email: '​me@example.org' })).toEqual({ ok: false, field: 'email' });
    expect(bad({ email: 'me@example.org ' })).toEqual({ ok: false, field: 'email' });
    expect(bad({ dataTime: '2026-11-31T09:55:00Z' })).toEqual({ ok: false, field: 'dataTime' });
    for (const raw of [null, 'text', 7, [GOOD]]) expect(parseReport(raw)).toEqual({ ok: false, field: 'kind' });
  });

  it('counts a text by characters, not UTF-16 units, and strips control and bidirectional characters', () => {
    const emoji = '😀'.repeat(REPORT_LIMITS.textMax);
    expect(parseReport({ ...GOOD, text: emoji }).ok).toBe(true);
    expect(parseReport({ ...GOOD, text: `${emoji}😀` }).ok).toBe(false);
    const parsed = parseReport({ ...GOOD, text: 'line one\r\nline\u0000 two ‮evil  end\u0007' });
    expect(parsed).toMatchObject({ ok: true, report: { text: 'line one\nline two evil end' } });
  });
});

describe('the small checks', () => {
  it('isEmail takes ordinary addresses: plus-addressing, subdomains, digits, hyphens and the other atext marks', () => {
    for (const ok of ['a@b.co', 'first.last+tag@sub.example.org', 'me+reports@mail.eu.example.co.uk', 'x_y-z@exa-mple.com', 'o\'brien@example.ie', 'a!#$%&*/=^`{|}~-b@example.com', 'user@xn--exmple-cua.com', 'A.B@EXAMPLE.ORG', '1@2.io', `${'x'.repeat(64)}@b.com`]) expect(isEmail(ok), ok).toBe(true);
  });

  it('isEmail refuses anything that could add a header or a second recipient', () => {
    for (const bad of ['', 'a@b', 'a b@c.com', 'a@b.c', 'a@@b.com', 'a@b.com, c@d.com', 'a@b.com\nBcc: x@y.com', '<a@b.com>', '"a"@b.com', 'a..b@c.com', '.a@b.com', 'a.@b.com', 'a@-b.com', 'a@b-.com', 'a@b..com', 'a@.b.com', 'a@b.com.', 'a@b.c0m', 'a@b.123', 'a@[127.0.0.1]', '@b.com', 'a@', `${'x'.repeat(65)}@b.com`, `a@${'b'.repeat(64)}.com`, `a@${'b'.repeat(250)}.com`]) expect(isEmail(bad), JSON.stringify(bad)).toBe(false);
  });

  it('isEmail refuses NUL, C0 and C1 controls, NEL, invisible, bidirectional and non-ASCII characters, and MIME encoded-words', () => {
    const cases: Array<[string, string]> = [
      ['NUL in the local part', 'a\u0000b@example.com'],
      ['NUL in the domain', 'ab@exam\u0000ple.com'],
      ['C0 control (BEL)', 'a\u0007b@example.com'],
      ['C0 control (ESC)', 'a\u001Bb@example.com'],
      ['carriage return', 'a@example.com\rBcc: x@y.com'],
      ['tab inside', 'a\tb@example.com'],
      ['DEL', 'a\u007Fb@example.com'],
      ['C1 control (CSI)', 'a\u009Bb@example.com'],
      ['NEL (U+0085)', 'a\u0085b@example.com'],
      ['NEL at the end', 'a@example.com\u0085'],
      ['zero-width space (U+200B)', 'a​b@example.com'],
      ['zero-width space at the start', '​a@example.com'],
      ['right-to-left override (U+202E)', 'a‮b@example.com'],
      ['byte-order mark', '﻿a@example.com'],
      ['no-break space', 'a b@example.com'],
      ['non-ASCII letter in the local part', 'jürgen@example.com'],
      ['non-ASCII domain', 'a@exämple.com'],
      ['Cyrillic look-alike', '\u0430dmin@example.com'],
      ['fullwidth at sign', 'a＠example.com'],
      ['emoji', 'a😀@example.com'],
      ['encoded-word, Q', '=?utf-8?q?admin?=@example.com'],
      ['encoded-word, B', '=?UTF-8?B?YWRtaW4=?=@example.com'],
      ['encoded-word inside', 'a=?iso-8859-1?q?x?=b@example.com'],
    ];
    for (const [name, value] of cases) {
      expect(isEmail(value), name).toBe(false);
      expect(parseReport({ ...GOOD, email: value }), name).toEqual({ ok: false, field: 'email' });
    }
  });

  it('isEmail caps the whole address at 254 characters', () => {
    const label = 'd'.repeat(60);
    const domain = `${label}.${label}.${label}.${'e'.repeat(55)}.com`;
    const local = (length: number) => 'x'.repeat(length - 1 - domain.length);
    expect(`${local(254)}@${domain}`).toHaveLength(254);
    expect(isEmail(`${local(254)}@${domain}`)).toBe(true);
    expect(isEmail(`${local(255)}@${domain}`)).toBe(false);
  });

  it('trimEmail forgives ASCII spaces and tabs around an address and nothing else', () => {
    expect(trimEmail(' \tme@example.org\t ')).toBe('me@example.org');
    expect(trimEmail(' me@example.org​')).toBe(' me@example.org​');
  });

  it('isSitePath takes a path of this site and nothing else', () => {
    for (const ok of ['/', '/loops/stable', '/earn/susdc', '/apps/navi']) expect(isSitePath(ok), ok).toBe(true);
    for (const bad of ['', 'loops', '//x.com', '/a/../b', '/a?b=1', '/a#b', 'https://x.com/', '/a b', `/${'a'.repeat(REPORT_LIMITS.pathMax)}`, '/\\x']) expect(isSitePath(bad), bad).toBe(false);
  });

  it('isReportTime wants ISO to the second in UTC', () => {
    for (const ok of ['2026-12-12T09:55:00Z', '2028-02-29T23:59:59Z', '2026-01-01T00:00:00Z']) expect(isReportTime(ok), ok).toBe(true);
    for (const bad of ['2026-12-12', '2026-12-12T09:55:00.000Z', '2026-12-12T09:55:00+02:00', '2026-13-45T09:55:00Z', 'now']) expect(isReportTime(bad), bad).toBe(false);
  });

  it('isReportTime refuses impossible dates and times that Date would roll over', () => {
    for (const bad of ['2026-02-30T09:55:00Z', '2026-02-29T09:55:00Z', '2026-11-31T09:55:00Z', '2026-04-31T00:00:00Z', '2026-12-00T09:55:00Z', '2026-12-12T24:00:00Z', '2026-12-12T09:60:00Z', '2026-12-12T09:55:60Z', '2026-00-12T09:55:00Z']) expect(isReportTime(bad), bad).toBe(false);
  });

  it('cleanText and cleanLine', () => {
    expect(cleanText('  a\r\nb\rc\u0000  ')).toBe('a\nb\nc');
    expect(cleanLine(' a \n\t b  ')).toBe('a b');
  });
});

describe('originAllowed', () => {
  const own = 'https://suiaprcompass.com,https://www.suiaprcompass.com';

  it('admits the site and local development, by Origin or else by Referer', () => {
    expect(originAllowed('https://suiaprcompass.com', null, own)).toBe(true);
    expect(originAllowed('https://www.suiaprcompass.com', null, own)).toBe(true);
    expect(originAllowed('http://localhost:8787', null, own)).toBe(true);
    expect(originAllowed('http://127.0.0.1:4363', null, own)).toBe(true);
    expect(originAllowed(null, 'https://suiaprcompass.com/loops/stable', own)).toBe(true);
    expect(originAllowed('', 'https://suiaprcompass.com/earn', own)).toBe(true);
  });

  it('refuses everything else, including look-alikes, null origins and no origin at all', () => {
    for (const origin of ['https://evil.example', 'https://suiaprcompass.com.evil.example', 'http://suiaprcompass.com', 'https://suiaprcompass.com:8443', 'https://localhost', 'null', 'not a url']) expect(originAllowed(origin, null, own), origin).toBe(false);
    expect(originAllowed(null, null, own)).toBe(false);
    expect(originAllowed('https://evil.example', 'https://suiaprcompass.com/', own)).toBe(false);
  });

  it('admits the addresses the deployment names, so a copy of the site takes reports on its own domain', () => {
    expect(originAllowed('https://rates.example.org', null, 'https://rates.example.org')).toBe(true);
    expect(originAllowed('https://b.example', null, 'https://a.example, https://b.example')).toBe(true);
    expect(originAllowed('https://suiaprcompass.com', null, 'https://rates.example.org')).toBe(false);
  });

  it('is given every address wrangler.jsonc routes to the site', () => {
    const config = readFileSync(new URL('../site/wrangler.jsonc', import.meta.url), 'utf8');
    const origins = /"REPORT_ORIGINS": "([^"]+)"/.exec(config)![1]!;
    const routed = [...config.matchAll(/"pattern": "([^"]+)"/g)].map((match) => match[1]!);
    expect(routed.length).toBeGreaterThan(0);
    for (const host of routed) expect(originAllowed(`https://${host}`, null, origins), host).toBe(true);
  });
});

describe('parseBody and readCapped', () => {
  it('reads JSON bodies only: a form-encoded or any other type is refused', () => {
    expect(parseBody('application/json; charset=utf-8', '{"a":"b"}')).toEqual({ a: 'b' });
    expect(parseBody('Application/JSON', '{"a":"b"}')).toEqual({ a: 'b' });
    expect(parseBody('application/json', '{nope')).toBeNull();
    expect(parseBody('application/x-www-form-urlencoded', 'a=1&a=2&b=x%20y')).toBeNull();
    expect(parseBody('multipart/form-data; boundary=x', '--x')).toBeNull();
    expect(parseBody('text/plain', '{"a":"b"}')).toBeNull();
    expect(parseBody(null, '{}')).toBeNull();
  });

  it('reads a body up to the cap and refuses one over it, by header or by length', async () => {
    const post = (body: string, headers: Record<string, string> = {}) => new Request('https://x.test/', { method: 'POST', body, headers });
    expect(await readCapped(post('hello'), 10)).toBe('hello');
    expect(await readCapped(post('hello world!'), 10)).toBeNull();
    expect(await readCapped(post('tiny', { 'content-length': '99999' }), 10)).toBeNull();
    expect(await readCapped(new Request('https://x.test/', { method: 'POST' }), 10)).toBe('');
  });
});

describe('mailOf', () => {
  const report = (parseReport({ ...GOOD, email: 'me@example.org', dataTime: '2026-12-12T09:55:00Z', figure: 'As of 12 Dec 2026, 09:55 UTC, the best loop pays 58.60%.', viewport: '390x844', browser: 'Chrome 131 on Windows' }) as { ok: true; report: Parameters<typeof mailOf>[0] }).report;

  it('builds a plain-text email with a fixed subject, every field and the message', () => {
    const mail = mailOf(report, Date.UTC(2026, 11, 12, 10, 3, 12, 456));
    expect(mail.subject).toBe(`[Sui APR Compass] ${REPORT_KIND_LABELS.figure}: /loops/stable`);
    expect(mail.replyTo).toBe('me@example.org');
    expect(mail.text).toBe(
      [
        'Kind:      Wrong figure',
        'Page:      /loops/stable',
        'Data time: 2026-12-12T09:55:00Z',
        'Window:    390x844',
        'Browser:   Chrome 131 on Windows',
        'Reply to:  me@example.org',
        'Received:  2026-12-12T10:03:12Z',
        '',
        'What the page showed around the figure:',
        'As of 12 Dec 2026, 09:55 UTC, the best loop pays 58.60%.',
        '',
        'What is wrong:',
        GOOD.text,
        '',
      ].join('\n'),
    );
    expect(mail.text).not.toMatch(/<[a-z]/i);
  });

  it('says what is missing instead of leaving gaps, and has no Reply-To without an address', () => {
    const bare = (parseReport(GOOD) as { ok: true; report: Parameters<typeof mailOf>[0] }).report;
    const mail = mailOf(bare, 0);
    expect(mail.replyTo).toBeNull();
    expect(mail.text).toContain('Data time: not known');
    expect(mail.text).toContain('Reply to:  none given');
    expect(mail.text).not.toContain('What the page showed');
  });

  it('keeps hostile text out of the subject: only fixed words and a checked path', () => {
    const hostile = (parseReport({ ...GOOD, text: 'Subject: x\r\nBcc: a@b.co\r\n\r\nspam spam spam', kind: 'other' }) as { ok: true; report: Parameters<typeof mailOf>[0] }).report;
    const mail = mailOf(hostile, 0);
    expect(mail.subject).toBe('[Sui APR Compass] Other: /loops/stable');
    expect(mail.subject).not.toMatch(/[\r\n]/);
  });
});

describe('handleReport', () => {
  type Sent = Parameters<NonNullable<Env['EMAIL']>['send']>[0];
  const setup = (patch: Partial<Env> = {}) => {
    const sent: Sent[] = [];
    const env: Env = {
      ASSETS: { fetch: async () => new Response('asset') },
      EMAIL: { send: async (message) => void sent.push(message) },
      REPORT_TO: 'owner@example.org',
      REPORT_FROM: 'reports@example.org',
      REPORT_ORIGINS: 'https://suiaprcompass.com',
      ...patch,
    };
    return { env, sent };
  };
  const NOW = Date.UTC(2026, 11, 12, 10, 3, 12);
  const request = (body: unknown, headers: Record<string, string> = {}, method = 'POST') =>
    new Request('https://suiaprcompass.com/api/report', {
      method,
      body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : null,
      headers: { 'content-type': 'application/json', origin: 'https://suiaprcompass.com', ...headers },
    });
  const answer = async (response: Response) => ({ status: response.status, body: (await response.json()) as Record<string, unknown> });

  it('sends one email to the configured address and answers {ok:true}', async () => {
    const { env, sent } = setup();
    const result = await answer(await handleReport(request({ ...GOOD, email: 'me@example.org' }), env, NOW));
    expect(result).toEqual({ status: 200, body: { ok: true } });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: 'owner@example.org', from: { email: 'reports@example.org' }, subject: '[Sui APR Compass] Wrong figure: /loops/stable', replyTo: 'me@example.org' });
    expect(sent[0]!.text).toContain(GOOD.text);
  });

  it('sets no Reply-To without an address', async () => {
    const { env, sent } = setup();
    const response = await handleReport(request({ kind: 'broken', text: 'The table does not load at all.', path: '/earn', openMs: 9000, email: '' }), env, NOW);
    expect(response.status).toBe(200);
    expect(sent[0]).not.toHaveProperty('replyTo');
  });

  it('refuses a form-encoded body (415): the dialog posts JSON and nothing posts a form', async () => {
    const { env, sent } = setup();
    const form = new URLSearchParams({ kind: 'broken', text: 'The table does not load at all.', path: '/earn', openMs: '9000' }).toString();
    const response = await handleReport(request(form, { 'content-type': 'application/x-www-form-urlencoded' }), env, NOW);
    expect(await answer(response)).toEqual({ status: 415, body: { ok: false, error: 'unsupported_media_type' } });
    expect((await handleReport(request(form, { 'content-type': 'multipart/form-data; boundary=x' }), env, NOW)).status).toBe(415);
    expect(sent).toHaveLength(0);
  });

  it('refuses an address with a hidden character and names only the field', async () => {
    const { env, sent } = setup();
    const result = await answer(await handleReport(request({ ...GOOD, email: 'me‮@example.org' }), env, NOW));
    expect(result).toEqual({ status: 400, body: { ok: false, error: 'invalid', field: 'email' } });
    expect(sent).toHaveLength(0);
  });

  it('answers with small JSON that never carries what was sent, with no caching', async () => {
    const { env } = setup();
    const secret = 'my-secret-text-that-is-way-too-short-no';
    const response = await handleReport(request({ ...GOOD, text: 'x', email: secret }), env, NOW);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-type')).toContain('application/json');
    const text = await response.text();
    expect(text).not.toContain(secret);
    expect(JSON.parse(text)).toEqual({ ok: false, error: 'invalid', field: 'text' });
  });

  it('answers 405 to any method but POST, with Allow', async () => {
    const { env, sent } = setup();
    for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
      const response = await handleReport(request('', {}, method), env, NOW);
      expect(response.status, method).toBe(405);
      expect(response.headers.get('allow')).toBe('POST');
    }
    expect(sent).toHaveLength(0);
  });

  it('refuses a request from another site, one with no origin, and a cross-site fetch', async () => {
    const { env, sent } = setup();
    expect((await handleReport(request(GOOD, { origin: 'https://evil.example' }), env, NOW)).status).toBe(403);
    expect((await handleReport(request(GOOD, { origin: '' }), env, NOW)).status).toBe(403);
    expect((await handleReport(request(GOOD, { 'sec-fetch-site': 'cross-site' }), env, NOW)).status).toBe(403);
    expect((await handleReport(request(GOOD, { 'sec-fetch-site': 'same-origin' }), env, NOW)).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it('refuses other content types (415), a body over 8 KB (413) and an unreadable body (400)', async () => {
    const { env, sent } = setup();
    expect((await handleReport(request('x', { 'content-type': 'text/plain' }), env, NOW)).status).toBe(415);
    expect((await handleReport(request({ ...GOOD, text: 'x'.repeat(REPORT_LIMITS.bodyBytes) }), env, NOW)).status).toBe(413);
    expect((await handleReport(request('{not json'), env, NOW)).status).toBe(400);
    expect(sent).toHaveLength(0);
  });

  it('drops a filled honeypot silently (answers ok, sends nothing)', async () => {
    const { env, sent } = setup();
    const result = await answer(await handleReport(request({ ...GOOD, [REPORT_TRAP_FIELD]: 'https://spam.example' }), env, NOW));
    expect(result).toEqual({ status: 200, body: { ok: true } });
    expect(sent).toHaveLength(0);
  });

  it('refuses a report sent less than 3 seconds after the dialog opened', async () => {
    const { env, sent } = setup();
    const result = await answer(await handleReport(request({ ...GOOD, openMs: 800 }), env, NOW));
    expect(result).toEqual({ status: 400, body: { ok: false, error: 'too_fast' } });
    expect((await handleReport(request({ ...GOOD, openMs: REPORT_LIMITS.openMsMin }), env, NOW)).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it('answers 502 when the mail service fails, 503 without a binding or when switched off', async () => {
    const failing = setup({ EMAIL: { send: async () => Promise.reject(Object.assign(new Error('boom'), { code: 'E_DELIVERY_FAILED' })) } });
    expect(await answer(await handleReport(request(GOOD), failing.env, NOW))).toEqual({ status: 502, body: { ok: false, error: 'send_failed' } });
    const none = setup();
    delete none.env.EMAIL;
    expect((await handleReport(request(GOOD), none.env, NOW)).status).toBe(503);
    const off = setup({ REPORTS_OFF: '1' });
    expect((await handleReport(request(GOOD), off.env, NOW)).status).toBe(503);
    expect(off.sent).toHaveLength(0);
  });

  it('never writes to the console', async () => {
    const calls: unknown[][] = [];
    const saved = { log: console.log, error: console.error, warn: console.warn, info: console.info };
    for (const name of Object.keys(saved) as Array<keyof typeof saved>) console[name] = (...args: unknown[]) => void calls.push(args);
    try {
      const { env } = setup({ EMAIL: { send: async () => Promise.reject(new Error('boom')) } });
      await handleReport(request(GOOD), env, NOW);
      await handleReport(request({ ...GOOD, text: 'x' }), env, NOW);
    } finally {
      Object.assign(console, saved);
    }
    expect(calls).toEqual([]);
  });
});

describe('the Worker entry', () => {
  const { env } = { env: { ASSETS: { fetch: async () => new Response('asset') }, REPORT_TO: 'o@example.org', REPORT_FROM: 'r@example.org', REPORT_ORIGINS: 'https://suiaprcompass.com' } satisfies Env };
  const call = (path: string, method = 'GET') => worker.fetch(new Request(`https://suiaprcompass.com${path}`, { method }), env);

  it('answers GET /api/report with 405 and any other /api path with 404', async () => {
    expect((await call('/api/report')).status).toBe(405);
    expect((await call('/api/other')).status).toBe(404);
    expect((await call('/api/other', 'POST')).status).toBe(404);
    expect((await call('/api/report/')).status).toBe(404);
    expect((await call('/api')).status).toBe(404);
  });

  it('hands every other path to the static assets, including a missing file that is not a navigation', async () => {
    expect(await (await call('/earn')).text()).toBe('asset');
    const missing = { ...env, ASSETS: { fetch: async () => new Response('the 404 page', { status: 404 }) } };
    const response = await worker.fetch(new Request('https://suiaprcompass.com/_astro/gone.js', { headers: { 'sec-fetch-mode': 'no-cors' } }), missing);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('the 404 page');
  });

  it('never throws for a non-/api request: a request it cannot read goes to the assets', async () => {
    const odd = { url: 'not a url', method: 'GET', headers: new Headers() } as unknown as Request;
    expect(await (await worker.fetch(odd, env)).text()).toBe('asset');
  });

  it('answers a report that fails in an unexpected way with a JSON 500, not a throw', async () => {
    const broken = new ReadableStream<Uint8Array>({ pull: (controller) => controller.error(new Error('reset')) });
    const request = new Request('https://suiaprcompass.com/api/report', { method: 'POST', body: broken, headers: { 'content-type': 'application/json', origin: 'https://suiaprcompass.com' }, duplex: 'half' } as RequestInit);
    const response = await worker.fetch(request, env);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ ok: false, error: 'error' });
  });
});

describe('the dialog’s collectors', () => {
  it('pagePath: the path alone, no trailing slash, no .html, "" for anything odd', () => {
    expect(pagePath('/loops/stable')).toBe('/loops/stable');
    expect(pagePath('/loops/stable/')).toBe('/loops/stable');
    expect(pagePath('/earn.html')).toBe('/earn');
    expect(pagePath('/index.html')).toBe('/');
    expect(pagePath('/')).toBe('/');
    expect(pagePath('/a b')).toBe('');
  });

  it('viewportSize: "390x844", rounded; null for a window with no size', () => {
    expect(viewportSize(390, 844)).toBe('390x844');
    expect(viewportSize(1439.6, 900.2)).toBe('1440x900');
    expect(viewportSize(0, 0)).toBeNull();
  });

  it('browserFamily: name and major version and the system, never the whole User-Agent', () => {
    const cases: Array<[string, string]> = [
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'Chrome 131 on Windows'],
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.51', 'Edge 131 on Windows'],
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', 'Safari 18 on iOS'],
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1', 'Chrome 131 on iOS'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15', 'Safari 17 on macOS'],
      ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'Firefox 133 on Linux'],
      ['Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', 'Chrome 131 on Android'],
      ['curl/8.0', 'unknown on unknown'],
    ];
    for (const [ua, expected] of cases) {
      expect(browserFamily(ua)).toBe(expected);
      expect(parseReport({ ...GOOD, browser: browserFamily(ua) })).toMatchObject({ ok: true });
    }
  });

  it('reportTime and firstReportTime: ISO to the second in UTC, the first candidate that is a time', () => {
    expect(reportTime('2026-12-12T09:55:00Z')).toBe('2026-12-12T09:55:00Z');
    expect(reportTime('2026-12-12T11:55:00.789+02:00')).toBe('2026-12-12T09:55:00Z');
    expect(reportTime('soon')).toBeNull();
    expect(reportTime(null)).toBeNull();
    expect(firstReportTime([null, 'x', '2026-12-12T09:55:00Z', '2026-01-01T00:00:00Z'])).toBe('2026-12-12T09:55:00Z');
    expect(firstReportTime([undefined])).toBeNull();
  });

  it('figureLine: the line without the link’s own words, on one line, cut at the limit', () => {
    expect(figureLine('As of 12 Dec 2026, 09:55 UTC, the best pays 58.60%.  Wrong number?', 'Wrong number?')).toBe('As of 12 Dec 2026, 09:55 UTC, the best pays 58.60%.');
    expect(figureLine('Wrong number?', 'Wrong number?')).toBeNull();
    const long = figureLine(`${'word '.repeat(300)}Wrong number?`, 'Wrong number?')!;
    expect([...long].length).toBe(REPORT_LIMITS.figureMax);
    expect(long.endsWith('…')).toBe(true);
    expect(parseReport({ ...GOOD, figure: long })).toMatchObject({ ok: true });
  });

  it('reportBody: sends only what was collected, and a report built from the collectors passes the Worker’s rules', () => {
    const context = { path: '/loops/stable', dataTime: '2026-12-12T09:55:00Z', figure: 'A line.', viewport: '390x844', browser: 'Chrome 131 on Windows' };
    const body = reportBody({ kind: 'figure', text: GOOD.text, email: '  ', trap: '' }, context, 4321.7);
    expect(Object.keys(body).sort()).toEqual(['browser', 'dataTime', 'figure', REPORT_TRAP_FIELD, 'kind', 'openMs', 'path', 'text', 'viewport']);
    expect(body['openMs']).toBe(4322);
    expect(parseReport(body)).toMatchObject({ ok: true });
    const bare = reportBody({ kind: 'other', text: GOOD.text, email: ' me@example.org\t', trap: '' }, { path: '/', dataTime: null, figure: null, viewport: null, browser: null }, 5000);
    expect(Object.keys(bare).sort()).toEqual(['email', REPORT_TRAP_FIELD, 'kind', 'openMs', 'path', 'text']);
    expect(bare['email']).toBe('me@example.org');
    // An invisible character is sent as typed, so the dialog's check (the same rules) can say the address is not accepted.
    const hidden = reportBody({ kind: 'other', text: GOOD.text, email: '​me@example.org', trap: '' }, { path: '/', dataTime: null, figure: null, viewport: null, browser: null }, 5000);
    expect(parseReport(hidden)).toEqual({ ok: false, field: 'email' });
    // Nothing identifying travels: no user agent, no referrer, no language, no time zone.
    expect(JSON.stringify(body)).not.toMatch(/Mozilla|referrer|language|timezone/i);
  });
});

describe('the words of the report', () => {
  it('the privacy policy names every automatic field and the optional email, in its section on problem reports', () => {
    const section = privacyView().sections.find((candidate) => candidate.id === 'reports')!;
    const text = legalText({ ...privacyView(), summary: '', sections: [section] });
    // What the dialog sends beyond what the reader types: a new field does not compile until it is named here.
    const words: Record<keyof ReportContext | 'openMs', string> = {
      path: 'address of the page',
      dataTime: 'time of the rates',
      figure: 'the line you pointed at',
      viewport: 'window size',
      browser: 'browser’s name and version',
      openMs: 'how long the form was open',
    };
    for (const [field, named] of Object.entries(words)) expect(text, field).toContain(named);
    expect(text).toContain('only to block automated spam and does not put in the email');
    expect(text).toContain('your email address, only if you choose to give one');
    expect(text).toContain('Google’s Gmail');
    expect(text).toContain('does not read your IP address');
    expect(text).toContain('sets no cookie and stores nothing in your browser');
    expect(text).toContain('as long as we need it to fix the problem and to answer you, then delete it');
    expect(text).toContain('Do not put a seed phrase, private key, password');
  });

  it('the dialog’s “What is sent” lists the open time and says plainly what our code does with the IP address', () => {
    expect(REPORT_WORDS.sentBody).toContain('how long this form was open, which is used only to block automated spam and is not put in the email');
    expect(REPORT_WORDS.sentBody).toContain('Our code does not read or keep your IP address.');
    expect(REPORT_WORDS.sentBody).not.toContain('Not sent: your IP address');
    const mail = mailOf((parseReport({ ...GOOD, openMs: 7654 }) as { ok: true; report: Parameters<typeof mailOf>[0] }).report, 0);
    expect(mail.text).not.toContain('7654');
  });

  it('the dialog says clearly when an address is not accepted', () => {
    expect(REPORT_WORDS.badEmail).toMatch(/^This email address is not accepted/);
    expect(REPORT_WORDS.badEmail).toContain('leave it empty');
  });

  it('the terms carry a short section on reports, linking to the privacy section', () => {
    const section = termsView().sections.find((candidate) => candidate.id === 'reports')!;
    expect(section.heading).toBe('Reports you send');
    const hrefs = section.blocks.flatMap((block) => (block.kind === 'p' ? block.runs : [])).flatMap((run) => (typeof run === 'string' ? [] : [run.href]));
    expect(hrefs).toEqual(['/privacy#reports']);
    expect(legalText({ ...termsView(), summary: '', sections: [section] })).toContain('We do not promise an answer');
  });

  it('the /report page has the mail draft with the operator’s address, a subject and a skeleton, and warns about secrets', () => {
    const view = reportPageView();
    const email = view.sections.find((section) => section.id === 'email')!;
    const first = email.blocks[0]!.kind === 'p' ? email.blocks[0]!.runs : [];
    const href = first.flatMap((run) => (typeof run === 'string' ? [] : [run.href]))[0]!;
    expect(href.startsWith(`mailto:${SITE_CONTACT_EMAIL}?subject=`)).toBe(true);
    expect(decodeURIComponent(href)).toContain(REPORT_DRAFT);
    expect(plain(first)).toContain(SITE_CONTACT_EMAIL);
    expect(view.sections.some((section) => section.id === 'secrets')).toBe(true);
    expect(`${view.summary} ${view.heading}`).not.toMatch(/\d/);
  });

  it('reportMailto builds a draft with an optional, encoded body', () => {
    expect(reportMailto()).toBe(`mailto:${SITE_CONTACT_EMAIL}?subject=Problem%20on%20Sui%20APR%20Compass`);
    expect(reportMailto('a b&c')).toContain('&body=a%20b%26c');
  });
});
