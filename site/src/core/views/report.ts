import { REPORT_KINDS, REPORT_LIMITS, type ReportKind } from '../data/report.ts';
import { SITE_CONTACT_EMAIL, SITE_NAME } from '../data/seo.ts';
import { link, list, p, type ProseSection } from './prose.ts';

/**
 * The words of the problem report ("Found a bug?"): the badge, the "Wrong number?" links, the dialog
 * and the page (/report) that explains how to report without scripts. Words and rules only: the
 * dialog's code is ui/report, the rules about what a report may hold are data/report.ts.
 */

export const REPORT_WORDS = {
  /** The badge in the page's margin (scripts on, wide windows). */
  badge: 'Found a bug?',
  /** Beside a page's "as of" line: opens the dialog about that line. */
  wrongNumber: 'Wrong number?',
  /** The footer's link, and the way in without scripts: it goes to /report. */
  footer: 'Report a problem',
  title: 'Report a problem',
  deck: 'A wrong figure or a broken page: tell the editor. It goes to one person, by email.',
  close: 'Close',
  kindLegend: 'What kind of problem?',
  kinds: { figure: 'A number looks wrong', broken: 'The page is broken', other: 'Something else' } satisfies Record<ReportKind, string>,
  aboutHeading: 'About this report',
  aboutPage: 'Page',
  aboutTime: 'Rates shown',
  aboutFigure: 'The line you pointed at',
  aboutNoTime: 'no time on this page',
  textLabel: 'What is wrong?',
  textHint: 'What did you expect to see, and where did you check it?',
  textCount: (used: number) => `${used} of ${REPORT_LIMITS.textMax}`,
  emailLabel: 'Your email',
  emailOptional: '(optional, only if you want an answer)',
  emailPlaceholder: 'you@example.com',
  sentSummary: 'What is sent with this report',
  sentBody:
    'The text above and the kind of problem; your email, if you give one; the page address; the time of the rates the page showed; the line you pointed at, if you used “Wrong number?”; your window size; your browser’s name and version and your operating system’s name; how long this form was open, which is used only to block automated spam and is not put in the email. Not sent: cookies, other pages you visited. Our code does not read or keep your IP address. Nothing is kept on your device.',
  warning: 'Never put a seed phrase, private key or password in a report. We will never ask for one.',
  send: 'Send report',
  sending: 'Sending…',
  cancel: 'Cancel',
  alternative: 'Or write to ',
  thanks: 'Thank you. The report is on its way.',
  thanksReply: 'Thank you. The report is on its way, and we may answer by email.',
  failed: 'The report could not be sent. Your text is still here. Try again, or',
  failedLink: 'send it by email',
  offline: 'The report could not be sent: you seem to be offline. Your text is still here. Try again, or',
  tooShort: `Please write at least ${REPORT_LIMITS.textMin} characters.`,
  tooLong: `Please keep it under ${REPORT_LIMITS.textMax} characters.`,
  badEmail: 'This email address is not accepted: use a plain address such as name@example.com, in Latin letters with no spaces. Or leave it empty to send without one.',
  mailSubject: `Problem on ${SITE_NAME}`,
} as const;

/** The kinds as the dialog lists them: id and words. */
export function reportKindOptions(): Array<{ id: ReportKind; label: string }> {
  return REPORT_KINDS.map((id) => ({ id, label: REPORT_WORDS.kinds[id] }));
}

/** A mail draft to the operator: the way to report without scripts, and the dialog's fallback when sending fails. */
export function reportMailto(body: string = ''): string {
  const params = [`subject=${encodeURIComponent(REPORT_WORDS.mailSubject)}`, ...(body === '' ? [] : [`body=${encodeURIComponent(body)}`])];
  return `mailto:${SITE_CONTACT_EMAIL}?${params.join('&')}`;
}

/** The skeleton of the draft the page offers: what to say and what to copy from the page. */
export const REPORT_DRAFT = ['What is wrong:', '', '', 'What I expected:', '', '', 'Page address:', '', 'The time the page shows for its rates:', ''].join('\n');

export interface ReportPageView {
  kicker: string;
  heading: string;
  summary: string;
  contentsHeading: string;
  sections: ProseSection[];
}

/** /report: how to report a problem. The form needs scripts; this page does not. */
export function reportPageView(): ReportPageView {
  return {
    kicker: 'Help',
    heading: REPORT_WORDS.title,
    summary: `Found a wrong figure or something that does not work? Tell us. The quickest way is the “${REPORT_WORDS.footer}” link at the foot of any page: it opens a short form about that page. The form needs scripts; this page works without them.`,
    contentsHeading: 'On this page',
    sections: [
      {
        id: 'email',
        heading: 'Write an email',
        blocks: [
          p('Write to ', link(SITE_CONTACT_EMAIL, reportMailto(REPORT_DRAFT)), '. The link opens a draft with the questions below in it. Only your own mail program sees it until you send it.'),
          p('Your email program must be set up for this. If it is not, copy the address and write from your own mail.'),
        ],
      },
      {
        id: 'include',
        heading: 'What to include',
        blocks: [
          list(
            ['The address of the page, or its name.'],
            ['The figure you think is wrong, and what you expected instead.'],
            ['Where you checked it (the app’s own page is the best source).'],
            ['The time the page shows for its rates. The rates change every few minutes, so we can only check a figure against its own time.'],
            ['Your browser and device, if the page looks or works wrongly.'],
          ),
        ],
      },
      {
        id: 'secrets',
        heading: 'Never send secrets',
        blocks: [p(REPORT_WORDS.warning)],
      },
      {
        id: 'form',
        heading: 'The form on the page',
        blocks: [
          p(`With scripts on, the “${REPORT_WORDS.badge}” button and the “${REPORT_WORDS.wrongNumber}” links open a short form. It sends your text, the page address, the time of the rates, the line you pointed at, your window size and your browser’s name to one inbox, with how long the form was open (used only to block automated spam, not put in the email). The `, link('privacy policy', '/privacy#reports'), ' says what happens to it.'),
        ],
      },
    ],
  };
}
