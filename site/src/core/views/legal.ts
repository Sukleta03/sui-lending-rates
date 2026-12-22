import { LEGAL_UPDATED_MS, PRIVACY_PATH, SITE_CONTACT_EMAIL, SITE_X, TERMS_PATH } from '../data/seo.ts';
import { withSite } from '../data/seo.ts';
import { NOT_AFFILIATED, SITE_NAME } from './chrome.ts';
import { contactRuns, link, list, p, plain, type ProseSection } from './prose.ts';

/**
 * The legal pages: the privacy policy (cookies are its section #cookies) and the terms of use. They
 * say what is true today: no cookies, no browser storage but the reader's own theme choice (one
 * localStorage key, lib/theme.ts), cookieless visit counts by Cloudflare Web Analytics (its beacon,
 * injected by Cloudflare, is the one script from another host), no other analytics, no referral
 * links, no wallet, no accounts, and one form (the problem report, which stores nothing in the
 * browser).
 * Change the words in the same commit as the feature that makes one untrue, and move the page's
 * day in LEGAL_UPDATED_MS (data/seo.ts).
 * Words and rules only, no markup.
 */

/** The footer's links to the legal pages, in order; the cookies section is part of the privacy policy. */
export const LEGAL_LINKS: ReadonlyArray<{ label: string; href: string }> = [
  { label: 'Privacy', href: PRIVACY_PATH },
  { label: 'Cookies', href: `${PRIVACY_PATH}#cookies` },
  { label: 'Terms', href: TERMS_PATH },
];

export interface LegalPage {
  path: string;
  /** The link text of the page's name: "Privacy policy". */
  name: string;
  /** The page's <title>, with no figures. */
  title: string;
  description: string;
  /** True: the page is in search. */
  index: boolean;
  /** The day the page's words last changed (UTC midnight): its "Last updated", dateModified and sitemap lastmod. */
  updatedMs: number;
}

/** Head tags of /privacy. No figures: they would go stale between builds. */
export const PRIVACY_PAGE: LegalPage = {
  path: PRIVACY_PATH,
  name: 'Privacy policy',
  title: withSite('Privacy policy and cookies'),
  description: `Privacy policy of ${SITE_NAME}: no cookies, no ads, no accounts, only cookieless visit counts. What our host Cloudflare sees and how to reach us.`,
  index: true,
  updatedMs: LEGAL_UPDATED_MS[PRIVACY_PATH]!,
};

/** Head tags of /terms. No figures: they would go stale between builds. */
export const TERMS_PAGE: LegalPage = {
  path: TERMS_PATH,
  name: 'Terms of use',
  title: withSite('Terms of use and disclaimer'),
  description: `Terms of use of ${SITE_NAME}: information only, not investment advice. The risks of DeFi lending, no warranty, and the data licence.`,
  index: true,
  updatedMs: LEGAL_UPDATED_MS[TERMS_PATH]!,
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A day as the legal pages print it, in UTC with its year: "12 December 2026". */
export function dayLabel(ms: number): string {
  const day = new Date(ms);
  return `${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]} ${day.getUTCFullYear()}`;
}

export interface LegalView {
  kicker: string;
  heading: string;
  /** "Last updated: 12 December 2026": the words before the day, and the day (printed as a <time>). */
  updated: { before: string; atMs: number };
  /** Two or three sentences: the whole page in short. */
  summary: string;
  /** The heading over the table of contents. */
  contentsHeading: string;
  sections: ProseSection[];
}

/** The privacy policy. `email` and `x` are the operator's contact, also the privacy contact. */
export function privacyView(email: string = SITE_CONTACT_EMAIL, x: { handle: string; url: string } | null = SITE_X): LegalView {
  const contact = contactRuns(email, x);
  const sections: ProseSection[] = [
    {
      id: 'who',
      heading: 'Who we are',
      blocks: [
        p(`${SITE_NAME} is run by an independent operator (“we”).`),
        p(...contact, ' This is also where privacy questions and requests go.'),
        p('We write for readers in the United States. We do not direct this site at people in the European Union or the United Kingdom. They can read it, and “Your rights in the EU and the UK” below is for them.'),
      ],
    },
    {
      id: 'visit',
      heading: 'What happens when you visit',
      blocks: [
        p(
          'Cloudflare, Inc. hosts and delivers this site. When you open a page, Cloudflare’s network receives your IP address, the address of the page and files you ask for, your browser and device type, the time, and similar connection details. Cloudflare may keep logs of this for security and operation, under its own ',
          link('privacy policy', 'https://www.cloudflare.com/privacypolicy/'),
          '.',
        ),
        p('We use this only to deliver, protect and run the site. We have set up no request logging or log export, and we do not try to identify you. Cloudflare’s dashboard may show us totals, such as numbers of requests. They do not name anyone.'),
      ],
    },
    {
      id: 'cookies',
      heading: 'Cookies and similar technologies',
      blocks: [
        p(
          'This site sets no cookies. If you pick a light or dark theme with the button at the top of the page, your browser keeps that one setting in its local storage on your device, under the name “theme” with the value “light” or “dark”. It is never sent to us or anyone else and says nothing about you. Choosing Auto, or clearing this site’s data in your browser, removes it. Nothing else is stored in your browser, and the site reads nothing else stored there.',
        ),
        p('It loads no fonts or images from other companies: the fonts and logos come from this site. The one script from elsewhere is Cloudflare’s Web Analytics beacon, from our host Cloudflare (see “Analytics and advertising”). It sets no cookies and stores nothing in your browser. That is why there is no cookie banner. There is nothing to ask you about.'),
        p('An open page fetches the latest rates from this site (rates.json) every minute. It is the same kind of request that loaded the page and sends nothing about you beyond what any page request sends.'),
        p('If we ever turn on a Cloudflare feature that sets a cookie, for example to tell people from bots, we will name the cookie here first.'),
      ],
    },
    {
      id: 'analytics',
      heading: 'Analytics and advertising',
      blocks: [
        p(
          'We count visits with Cloudflare Web Analytics. Each page loads a small script from Cloudflare (static.cloudflareinsights.com), which sends a short report back to this site: the page’s address without anything after a “?”, the page you came from, and how fast the page loaded. Cloudflare shows us totals of these, by page, referring site, country, browser and device type. The script sets no cookies and stores nothing in your browser, and Cloudflare says it does not fingerprint visitors. We cannot tell who you are or follow you from one visit to the next. Cloudflare keeps the full reports for 7 days and a sample of them for six months, under its ',
          link('privacy policy', 'https://www.cloudflare.com/privacypolicy/'),
          '.',
        ),
        p('We use no other analytics, no advertising or tracking tools, and no social media widgets or embedded videos. The Telegram and X buttons under “Share” are plain links: they load nothing from those companies until you press one.'),
        p('We build no profiles of visitors and make no automated decisions about you.'),
      ],
    },
    {
      id: 'errors',
      heading: 'Network error reports',
      blocks: [
        p('Cloudflare’s network asks supporting browsers, those built on Chromium such as Chrome and Edge, to send Cloudflare a short report when a connection to this site fails (Network Error Logging). Browsers send no report for a successful visit. The setting comes from Cloudflare’s network, not from our pages.'),
      ],
    },
    {
      id: 'links',
      heading: 'Links to other sites',
      blocks: [
        p('Pages link to apps and sources, for example Ember, NAVI and DefiLlama. Those sites have their own privacy rules, which we do not control. We add no tracking to the links. When you follow one, your browser may tell that site which page you came from, as it does for any link on the web.'),
      ],
    },
    {
      id: 'messages',
      heading: 'If you write to us',
      blocks: [
        p('If you email us or message us on X, we use what you send (your address or handle, your name if you give it, and what you write) to read and answer it and to keep a record of the conversation. Email goes through Google’s Gmail and a message on X through X Corp.; they handle it under their own privacy policies.'),
        p('We keep a message for as long as we need it to deal with the matter, then delete it.'),
      ],
    },
    {
      id: 'reports',
      heading: 'Problem reports',
      blocks: [
        p('The “Found a bug?” button, the “Wrong number?” links and the “Report a problem” link open a short form. Nothing is sent until you press Send. It sends what you write and the kind of problem you pick; your email address, only if you choose to give one; and, so that we can find the problem, the address of the page, the time of the rates the page showed, the line you pointed at if you used “Wrong number?”, your window size, and your browser’s name and version with your operating system’s name. It also sends how long the form was open, which our program uses only to block automated spam and does not put in the email. The form lists all of this before you send.'),
        p('The report goes to a program of ours that runs on Cloudflare, which turns it into one email to the operator, kept in Google’s Gmail. We keep no other copy and no log of what reports say. Our program does not read your IP address, although Cloudflare’s network sees it while the report passes through, as described under “What happens when you visit”. The form sets no cookie and stores nothing in your browser, not even a draft.'),
        p('We use your address only to answer that report, and we may not answer. We keep a report for as long as we need it to fix the problem and to answer you, then delete it. Do not put a seed phrase, private key, password or other sensitive data in a report. We will never ask for one.'),
      ],
    },
    {
      id: 'share',
      heading: 'Sharing a position',
      blocks: [
        p('The “Share” button by a loop position or a deposit draws a picture of the figures on the screen. Your browser draws it; nothing is sent to us. With “Show my amounts” on, the picture shows the amount you typed and what it earns, and the link opens the page at that amount. With it off, the picture is worked out at the amount the page starts with (about $1,000) and shows no amount of yours, and the link carries none.'),
        p('What you then share goes where you send it: through your device’s share menu, to Telegram or X, or to your clipboard. Those services handle it under their own privacy policies, and anyone who opens the link sees the same figures. We learn nothing about what you share or with whom.'),
      ],
    },
    {
      id: 'sharing',
      heading: 'Who receives your data',
      blocks: [
        p('Cloudflare (hosting, security, visit counts and the email service that carries problem reports) receives what is described under “What happens when you visit” and, for a report, what it says. Google and X receive what you send them if you write to us, and Google receives the email that a problem report becomes. We pass your data to no one else, except where the law requires it.'),
        p(
          'These companies work in the United States and other countries, so your data may be handled outside your own. For transfers from Europe, Cloudflare relies on the EU–US Data Privacy Framework and standard contractual clauses (',
          link('Cloudflare on the GDPR', 'https://www.cloudflare.com/gdpr/introduction/'),
          ').',
        ),
      ],
    },
    {
      id: 'keep',
      heading: 'How long we keep data',
      blocks: [
        p('Cloudflare keeps its logs for as long as its own policy says; we do not set that period. Apart from the messages and problem reports you send us, we hold no data about you.'),
      ],
    },
    {
      id: 'us',
      heading: 'For readers in the United States',
      blocks: [
        p('We do not “sell” or “share” personal information, as those words are defined in the California Consumer Privacy Act and similar state laws. We use none for advertising.'),
        p('Do Not Track and Global Privacy Control: we do not track you, so there is nothing for these signals to switch off. The site works the same whether or not your browser sends them.'),
        p('Children: this site is not directed to children under 13, and we do not knowingly collect personal information from them (the Children’s Online Privacy Protection Act, COPPA). If a child has written to us, tell us and we will delete the message.'),
        p('If a state law gives you the right to know what we hold about you, or to have it corrected or deleted, write to us and we will answer as the law requires.'),
      ],
    },
    {
      id: 'rights',
      heading: 'Your rights in the EU and the UK',
      blocks: [
        p(
          'If the EU or UK General Data Protection Regulation gives you rights over personal data we hold, you can ask us for access to it and a copy, for correction or deletion, to limit its use, or to object to it. Write to us. For logs held by Cloudflare you can also write to Cloudflare, through its ',
          link('privacy policy', 'https://www.cloudflare.com/privacypolicy/'),
          '.',
        ),
        p('We use the data described above for our legitimate interest in running a secure website and in answering the people who write to us or send a problem report. We ask for no consent because we use nothing that needs it. Giving us data is never required to read this site. We have no data protection officer.'),
        p(
          'You can complain to your local data protection authority: ',
          link('the European Data Protection Board lists them', 'https://www.edpb.europa.eu/about-edpb/about-edpb/members_en'),
          ', and in the United Kingdom it is the ',
          link('Information Commissioner’s Office', 'https://ico.org.uk/'),
          '.',
        ),
      ],
    },
    {
      id: 'changes',
      heading: 'Changes to this policy',
      blocks: [
        p('We will update this page before we add anything that changes what it says. Features we may add include referral or affiliate links, our own counts of which parts of the pages are used and, later, connecting a wallet. None of them exists today.'),
        p('If we ever add referral links, they will be labelled where they appear. If we add anything that stores data in your browser or measures visits, we will say so here first and, where the law requires it, ask for your consent. We will never ask for your seed phrase or private keys.'),
        p('The date at the top is the day this page last changed.'),
      ],
    },
  ];
  if (email || x) sections.push({ id: 'contact', heading: 'Contact', blocks: [p(...contact)] });
  return {
    kicker: 'Legal',
    heading: PRIVACY_PAGE.name,
    updated: { before: 'Last updated: ', atMs: PRIVACY_PAGE.updatedMs },
    summary:
      'This site has no accounts and no ads, and it sets no cookies. It counts visits with Cloudflare Web Analytics, which stores nothing in your browser. We do not know who you are. Like any website, our host, Cloudflare, handles your IP address and request details to deliver the pages. If you write to us or send a problem report, we use your message to reply.',
    contentsHeading: 'On this page',
    sections,
  };
}

/** The terms of use. `email` and `x` are the operator's contact. */
export function termsView(email: string = SITE_CONTACT_EMAIL, x: { handle: string; url: string } | null = SITE_X): LegalView {
  const contact = contactRuns(email, x);
  const sections: ProseSection[] = [
    {
      id: 'service',
      heading: 'What this is',
      blocks: [
        p(`${SITE_NAME} is a free information service. It compares lending, deposit and looping rates on the Sui blockchain and describes the apps that offer them. By using it you agree to these terms. If you do not agree, please do not use the site.`),
        p('It is run by an independent operator (“we”).'),
        p(...contact),
      ],
    },
    {
      id: 'advice',
      heading: 'Not advice',
      blocks: [
        p('Everything on this site is general information. It is not investment, financial, legal or tax advice. It is not a recommendation, an offer or a solicitation to buy, sell, lend, borrow or use any token, product or service. We do not know your situation, and nothing here is written for it.'),
        p('We are not a registered investment adviser, broker-dealer or other licensed financial professional. Speak to one before you act. Interest, rewards, swaps and liquidations can have tax consequences; ask a tax professional.'),
      ],
    },
    {
      id: 'risks',
      heading: 'The risks',
      blocks: [
        p('Lending, borrowing and looping with crypto assets carry serious risk. You can lose everything you put in, and with a loop, more than you expected. Among the risks:'),
        list(
          ['Smart-contract bugs, hacks and exploits in the apps, vaults or tokens involved.'],
          ['Liquidation: if the borrowed coin moves against the deposited one, the app may sell your collateral and charge a penalty. Leverage makes it likelier.'],
          ['Oracle failures: an app may use a wrong or late price.'],
          ['Depegs: a stablecoin, staking token or wrapped coin can lose its peg to the asset it tracks.'],
          ['Variable rates: rates and rewards change without notice and can end or fall to zero.'],
          ['Thin liquidity: you may be unable to withdraw or exit when you want, or only at a loss.'],
          ['Admin powers: those who hold an app’s keys can change its rules.'],
          ['Costs: swaps, fees, slippage, gas and taxes reduce what you keep.'],
        ),
        p('Deposits in these apps are not bank deposits. They are not insured by the FDIC, SIPC or any government scheme, and no one guarantees them. Do your own research and check the app itself before you act.'),
      ],
    },
    {
      id: 'accuracy',
      heading: 'Figures can be wrong or late',
      blocks: [
        p(
          'Numbers come from the Sui blockchain and from third-party sources named on the ',
          link('About page', '/about#sources'),
          '. Automated processes read, compute and publish them. They may be late, incomplete or wrong, and a past rate does not predict a future one. The time on a page says which reading it shows; an open page fetches newer ones.',
        ),
        p('Rates are yearly and not compounded (APR). They leave out fees, slippage, gas and taxes. ', link('Known gaps', '/about#gaps'), ' are listed on the About page. What the app shows when you use it is what counts, not what we show.'),
      ],
    },
    {
      id: 'independent',
      heading: 'No link to the apps we list',
      blocks: [
        p(NOT_AFFILIATED, ' Nor is it affiliated with any app it lists. Names and logos belong to their owners and are used only to say which app or coin a figure is about.'),
        p('Today we receive no payment from any app we list, and the site has no referral or affiliate links. If that changes, we will label such links where they appear and update these terms first.'),
      ],
    },
    {
      id: 'wallet',
      heading: 'No wallet, no keys',
      blocks: [
        p('This site does not connect to your wallet and has no accounts. We will never ask for your seed phrase, recovery phrase, private keys or passwords. Anyone who does, in our name, is not us.'),
      ],
    },
    {
      id: 'links',
      heading: 'Other sites and apps',
      blocks: [
        p('The site links to apps and sources that are not ours. We do not control or check them, and we are not responsible for them or for what happens when you use them. You use them at your own risk and under their own terms.'),
      ],
    },
    {
      id: 'reports',
      heading: 'Reports you send',
      blocks: [
        p(
          'You may send us a report of a wrong figure or a problem through the form on this site. Do not put a seed phrase, private key, password or other sensitive data in it. We may use a report to fix the site and to answer you. We do not promise an answer, a fix or a time, and a report creates no duty for us. What we do with what you send is described in the ',
          link(PRIVACY_PAGE.name.toLowerCase(), `${PRIVACY_PATH}#reports`),
          '.',
        ),
      ],
    },
    {
      id: 'share',
      heading: 'Pictures you share',
      blocks: [
        p('A picture made with “Share” shows the figures at the time printed on it, worked out as the rest of the site, and the same disclaimers apply. Rates change every few minutes, so it goes out of date quickly. It is not an offer, a promise of a return or advice from us. Do not change it or present it as our endorsement. You are responsible for what you post and where.'),
      ],
    },
    {
      id: 'use',
      heading: 'Using the site',
      blocks: [
        list(
          ['The site is meant for adults.'],
          ['Use it lawfully. If the law where you live does not allow you to use a service like this, do not use it.'],
          ['Do not attack the site, overload it, send it junk through the report form or try to break into it.'],
        ),
      ],
    },
    {
      id: 'licence',
      heading: 'The data and our content',
      blocks: [
        p(
          'The data files and the figures we compute are published under CC BY 4.0: you may reuse them with credit and a link, on the conditions and with the exceptions (such as DefiLlama’s incident summaries and the logos) set out under “Licence and credit” on the ',
          link('About page', '/about#licence'),
          '. Nothing in these terms narrows that licence. The disclaimers below apply to the data too.',
        ),
        p('Data we take from other sources stays under the terms of those sources. The name and the logo of the site are ours; please ask before you use them. So are its other text and design, except for what we publish under an open licence.'),
      ],
    },
    {
      id: 'availability',
      heading: 'Availability',
      blocks: [p('We do not promise that the site will be up, or that it will stay as it is. We may change it or stop it at any time, without notice.')],
    },
    {
      id: 'warranty',
      heading: 'No warranty',
      blocks: [
        p('THE SITE AND ITS DATA ARE PROVIDED “AS IS” AND “AS AVAILABLE”, WITHOUT WARRANTIES OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING ANY WARRANTY OF ACCURACY, COMPLETENESS, MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE OR NON-INFRINGEMENT.'),
      ],
    },
    {
      id: 'liability',
      heading: 'Limit of liability',
      blocks: [
        p(
          'TO THE FULLEST EXTENT THE LAW ALLOWS, WE ARE NOT LIABLE FOR ANY LOSS OR DAMAGE THAT ARISES FROM YOUR USE OF THE SITE OR ITS DATA, OR YOUR RELIANCE ON THEM, INCLUDING LOST FUNDS, LOST PROFITS, LIQUIDATION AND INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL OR PUNITIVE DAMAGES, EVEN IF WE HAVE BEEN TOLD THEY ARE POSSIBLE. THE SITE IS FREE.',
        ),
        p('Some places do not allow some of these exclusions or limits, so some may not apply to you. Nothing in these terms limits a right or a liability that the law that applies to you does not let us limit.'),
      ],
    },
    {
      id: 'general',
      heading: 'The rest',
      blocks: [
        p('If a part of these terms cannot be enforced, the rest still applies. These terms and the ', link(PRIVACY_PAGE.name.toLowerCase(), PRIVACY_PATH), ' are our whole agreement with you about the site.'),
      ],
    },
    {
      id: 'changes',
      heading: 'Changes to these terms',
      blocks: [
        p('We may change these terms. The date at the top is the day they last changed; using the site after a change means you accept the new version.'),
        p('We will update these terms before we add anything that changes what they say, such as referral links, analytics or connecting a wallet. None of them exists today. If we ever add referral links, they will be labelled where they appear. We will never ask for your seed phrase or private keys.'),
      ],
    },
  ];
  if (email || x) sections.push({ id: 'contact', heading: 'Contact', blocks: [p(...contact)] });
  return {
    kicker: 'Legal',
    heading: TERMS_PAGE.name,
    updated: { before: 'Last updated: ', atMs: TERMS_PAGE.updatedMs },
    summary:
      'This is a free information service. Nothing on it is investment, financial, legal or tax advice, or an offer to buy, sell, lend or borrow anything. Lending on a blockchain can lose you everything, and the figures here can be wrong or out of date. The site and its data are provided “as is”, and we are not liable for what you lose by using them.',
    contentsHeading: 'On this page',
    sections,
  };
}

/** Everything a legal view prints, as one string (for tests of what a page may and may not say). */
export function legalText(view: LegalView): string {
  return [view.summary, ...view.sections.flatMap((section) => [section.heading, ...section.blocks.flatMap((block) => (block.kind === 'p' ? [plain(block.runs)] : block.kind === 'list' ? block.items.map(plain) : []))])].join('\n');
}
