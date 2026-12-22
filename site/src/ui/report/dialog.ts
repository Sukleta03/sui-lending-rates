import { parseReport, REPORT_API_PATH, REPORT_LIMITS, REPORT_TRAP_FIELD, type ReportKind } from '../../core/data/report.ts';
import { stamp } from '../../core/data/format.ts';
import { SITE_CONTACT_EMAIL } from '../../core/data/seo.ts';
import { REPORT_WORDS, reportKindOptions, reportMailto } from '../../core/views/report.ts';
import { browserFamily, pagePath, reportBody, viewportSize, type ReportContext } from './collect.ts';
import './Report.css';

/**
 * The report dialog: one native <dialog> opened with showModal(), so the browser traps focus, makes
 * the page behind it inert, closes it on Esc and puts it in the top layer. It is built when it is
 * opened and removed when it closes, so there is no hidden markup on any page, and a page swap of
 * the router can never leave a stale one behind. Nothing is stored: not a draft, not a cookie.
 *
 * Open: `openReport({ trigger, kind, figure, dataTime })`. The reader's text is checked here with
 * the same rules the Worker applies (core/data/report.ts) and posted as JSON to /api/report.
 */

export interface OpenReport {
  /** The element to give focus back to when the dialog closes. */
  trigger: HTMLElement | null;
  kind: ReportKind;
  /** The line the reader pointed at ("Wrong number?"), or null. */
  figure: string | null;
  /** The time of the rates the page shows, ISO to the second, or null. */
  dataTime: string | null;
}

type Child = Node | string;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string | null, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

/** The most of the reader's text a mail draft is given, so that the link stays short enough to open. */
const MAIL_TEXT_MAX = 1200;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let current: HTMLDialogElement | null = null;

/** Closes and removes the dialog, if one is open (the router calls it before a page swap). */
export function closeReport(): void {
  current?.close();
}

export function openReport(options: OpenReport): void {
  if (current) return;
  const openedAt = performance.now();
  const context: ReportContext = {
    path: pagePath(location.pathname) || '/',
    dataTime: options.dataTime,
    figure: options.figure,
    viewport: viewportSize(innerWidth, innerHeight),
    browser: browserFamily(navigator.userAgent),
  };

  // ---- the parts ----
  const kinds = el('div', 'report__kinds');
  const kindSet = el('fieldset', 'report__set', {}, el('legend', 'report__label', {}, REPORT_WORDS.kindLegend), kinds);
  const radios = reportKindOptions().map(({ id, label }) => {
    const input = el('input', null, { type: 'radio', name: 'kind', value: id });
    input.checked = id === options.kind;
    kinds.append(el('label', 'report__kind', {}, input, el('span', null, {}, label)));
    return input;
  });

  const about = el('div', 'report__about');
  const row = (name: string, value: string) => about.append(el('p', 'report__about-row', {}, el('b', null, {}, `${name}: `), value));
  about.append(el('p', 'report__label', {}, REPORT_WORDS.aboutHeading));
  row(REPORT_WORDS.aboutPage, context.path);
  row(REPORT_WORDS.aboutTime, context.dataTime ? stamp(Date.parse(context.dataTime)) : REPORT_WORDS.aboutNoTime);
  if (context.figure) row(REPORT_WORDS.aboutFigure, context.figure);

  const text = el('textarea', 'report__input', { id: 'report-text', name: 'text', rows: '5', maxlength: String(REPORT_LIMITS.textMax), required: '', 'aria-describedby': 'report-text-hint report-text-error', autocomplete: 'off', enterkeyhint: 'enter' });
  const textError = el('p', 'report__error', { id: 'report-text-error', hidden: '' });
  const count = el('span', 'report__count', { 'aria-hidden': 'true' }, REPORT_WORDS.textCount(0));
  text.addEventListener('input', () => (count.textContent = REPORT_WORDS.textCount([...text.value].length)));
  const email = el('input', 'report__input', { id: 'report-email', name: 'email', type: 'email', inputmode: 'email', autocomplete: 'email', placeholder: REPORT_WORDS.emailPlaceholder, 'aria-describedby': 'report-email-error', maxlength: String(REPORT_LIMITS.emailMax), spellcheck: 'false' });
  const emailError = el('p', 'report__error', { id: 'report-email-error', hidden: '' });
  // The trap: a field no reader sees or reaches. A script that fills every field fills this one. Its
  // name and label are ones autofill and password managers do not take for anything of the reader's.
  const trap = el('input', null, { type: 'text', id: 'report-hp', name: REPORT_TRAP_FIELD, tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true', 'data-1p-ignore': '', 'data-lpignore': 'true', 'data-bwignore': '' });

  const body = el(
    'div',
    'report__body',
    {},
    kindSet,
    about,
    el('div', 'report__field', {}, el('label', 'report__label', { for: 'report-text' }, REPORT_WORDS.textLabel), el('p', 'report__hint', { id: 'report-text-hint' }, REPORT_WORDS.textHint), text, el('div', 'report__under', {}, textError, count)),
    el('div', 'report__field', {}, el('label', 'report__label', { for: 'report-email' }, REPORT_WORDS.emailLabel, ' ', el('span', 'report__opt', {}, REPORT_WORDS.emailOptional)), email, emailError),
    el('details', 'report__sent', {}, el('summary', null, {}, REPORT_WORDS.sentSummary), el('p', null, {}, REPORT_WORDS.sentBody)),
    el('p', 'report__warn', {}, REPORT_WORDS.warning),
    el('div', 'report__trap', { 'aria-hidden': 'true' }, el('label', null, { for: 'report-hp' }, 'Leave empty'), trap),
  );

  const send = el('button', 'report__button report__button--send', { type: 'submit' }, REPORT_WORDS.send);
  const cancel = el('button', 'report__button', { type: 'button' }, REPORT_WORDS.cancel);
  const done = el('button', 'report__button report__button--send', { type: 'button', hidden: '' }, REPORT_WORDS.close);
  const status = el('p', 'report__status', { role: 'status', 'aria-live': 'polite' });
  const alternative = el('p', 'report__alt', {}, REPORT_WORDS.alternative, el('a', null, { href: reportMailto() }, SITE_CONTACT_EMAIL));
  const acts = el('div', 'report__acts', {}, send, cancel, done, alternative);

  const close = el('button', 'report__close', { type: 'button', 'aria-label': REPORT_WORDS.close }, el('span', null, { 'aria-hidden': 'true' }, '×'));
  const head = el('header', 'report__head', {}, el('h2', 'report__title', { id: 'report-title' }, REPORT_WORDS.title), el('p', 'report__deck', {}, REPORT_WORDS.deck), close);
  const form = el('form', 'report__form', { novalidate: '' }, head, body, status, acts);
  const dialog = el('dialog', 'report', { 'aria-labelledby': 'report-title' }, form);

  // ---- behaviour ----
  const field = (target: HTMLElement, error: HTMLElement, message: string | null) => {
    error.hidden = message === null;
    error.textContent = message ?? '';
    if (message === null) target.removeAttribute('aria-invalid');
    else target.setAttribute('aria-invalid', 'true');
  };
  const say = (message: string, withMail?: string) => {
    status.textContent = message;
    if (withMail !== undefined) status.append(' ', el('a', null, { href: reportMailto(withMail) }, REPORT_WORDS.failedLink), '.');
  };
  // A mistake the reader is fixing stops being shown as soon as they type.
  text.addEventListener('input', () => field(text, textError, null));
  email.addEventListener('input', () => field(email, emailError, null));
  let sending = false;
  const setSending = (on: boolean) => {
    sending = on;
    send.setAttribute('aria-disabled', String(on));
    send.textContent = on ? REPORT_WORDS.sending : REPORT_WORDS.send;
  };

  const values = () => ({ kind: (radios.find((radio) => radio.checked)?.value ?? options.kind) as ReportKind, text: text.value, email: email.value, trap: trap.value });

  async function submit(): Promise<void> {
    if (sending) return;
    field(text, textError, null);
    field(email, emailError, null);
    status.textContent = '';
    const typed = values();
    // The same rules as the Worker's, with the dialog's age set aside (it is waited out below) and
    // the trap left to the Worker, which drops a filled one silently.
    const check = parseReport(reportBody({ ...typed, trap: '' }, context, REPORT_LIMITS.openMsMin));
    if (!check.ok) {
      if (check.field === 'email') {
        field(email, emailError, REPORT_WORDS.badEmail);
        email.focus();
      } else if (check.field === 'text') {
        field(text, textError, [...typed.text.trim()].length > REPORT_LIMITS.textMax ? REPORT_WORDS.tooLong : REPORT_WORDS.tooShort);
        text.focus();
      } else say(REPORT_WORDS.failed, typed.text.trim().slice(0, MAIL_TEXT_MAX));
      return;
    }
    setSending(true);
    say(REPORT_WORDS.sending);
    // A report sent in the first seconds is a script's; a reader who sends at once waits out the rest.
    const wait = REPORT_LIMITS.openMsMin + 250 - (performance.now() - openedAt);
    if (wait > 0) await sleep(wait);
    const payload = reportBody(typed, context, performance.now() - openedAt);
    try {
      const response = await fetch(REPORT_API_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const answer = (await response.json().catch(() => null)) as { ok?: boolean; field?: string } | null;
      if (response.ok && answer?.ok === true) {
        setSending(false);
        body.hidden = true;
        send.hidden = true;
        cancel.hidden = true;
        alternative.hidden = true;
        done.hidden = false;
        say(typed.email.trim() === '' ? REPORT_WORDS.thanks : REPORT_WORDS.thanksReply);
        done.focus();
        return;
      }
      setSending(false);
      if (response.status === 400 && answer?.field === 'email') {
        field(email, emailError, REPORT_WORDS.badEmail);
        email.focus();
        status.textContent = '';
      } else if (response.status === 400 && answer?.field === 'text') {
        field(text, textError, REPORT_WORDS.tooShort);
        text.focus();
        status.textContent = '';
      } else say(REPORT_WORDS.failed, typed.text.trim().slice(0, MAIL_TEXT_MAX));
    } catch {
      setSending(false);
      say(navigator.onLine ? REPORT_WORDS.failed : REPORT_WORDS.offline, typed.text.trim().slice(0, MAIL_TEXT_MAX));
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void submit();
  });
  send.addEventListener('click', (event) => {
    if (sending) event.preventDefault();
  });
  close.addEventListener('click', () => dialog.close());
  cancel.addEventListener('click', () => dialog.close());
  done.addEventListener('click', () => dialog.close());
  // A press outside the dialog (on its backdrop, which belongs to the dialog element) closes it
  // when nothing typed would be lost: both fields empty, or the report already sent. A press that
  // starts inside, such as selecting text and letting go outside, does not count.
  const outside = (event: MouseEvent) => {
    if (event.target !== dialog) return false;
    const box = dialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  };
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (event) => (pressedOutside = outside(event)));
  dialog.addEventListener('pointercancel', () => (pressedOutside = false));
  dialog.addEventListener('click', (event) => {
    const fromOutside = pressedOutside && outside(event);
    pressedOutside = false;
    if (!fromOutside || sending) return;
    const sent = !done.hidden;
    if (sent || (text.value.trim() === '' && email.value.trim() === '')) dialog.close();
  });
  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('report-open');
    dialog.remove();
    current = null;
    const back = options.trigger?.isConnected ? options.trigger : document.getElementById('main');
    back?.focus({ preventScroll: true });
  });

  document.body.append(dialog);
  current = dialog;
  document.documentElement.classList.add('report-open');
  dialog.showModal();
  (radios.find((radio) => radio.checked) ?? radios[0])?.focus();
}
