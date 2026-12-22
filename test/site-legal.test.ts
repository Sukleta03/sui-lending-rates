/// <reference types="vite/client" />
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { noteMarkets } from '../site/src/core/data/apps.ts';
import { stampIso } from '../site/src/core/data/format.ts';
import type { SiteRates } from '../src/site/types.ts';
import { isLegalPage, LEGAL_UPDATED_MS, PRIVACY_PATH, robotsTxt, SITE_CONTACT_EMAIL, SITE_X, sitemapXml, TERMS_PATH } from '../site/src/core/data/seo.ts';
import { aboutView, indexedPaths, llmsTxt } from '../site/src/core/views/about.ts';
import { TITLE_MOST } from '../site/src/core/data/seo.ts';
import { dayLabel, LEGAL_LINKS, legalText, PRIVACY_PAGE, privacyView, TERMS_PAGE, termsView, type LegalView } from '../site/src/core/views/legal.ts';
import { plain } from '../site/src/core/views/prose.ts';
import { THEME_KEY } from '../site/src/lib/theme.ts';
// @ts-expect-error: a plain script without types, run after every build.
import { checkDist } from '../site/scripts/check-agent-view.mjs';

const SITE = new URL('https://example.org');
const rates = JSON.parse(readFileSync(resolve(import.meta.dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;
noteMarkets(rates);

const privacy = privacyView();
const terms = termsView();
const views: Array<[string, LegalView]> = [
  ['/privacy', privacy],
  ['/terms', terms],
];

describe('the legal pages in the site’s lists', () => {
  it('are indexed, once each, in the sitemap list', () => {
    const paths = indexedPaths(rates, { protocols: [] });
    expect(PRIVACY_PAGE.index && TERMS_PAGE.index).toBe(true);
    expect(paths).toContain(PRIVACY_PATH);
    expect(paths).toContain(TERMS_PATH);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('are dated in the sitemap by the day their words last changed, not by the rates', () => {
    const lastmod = (path: string) => (isLegalPage(path) ? LEGAL_UPDATED_MS[path]! : rates.updatedAtMs);
    const xml = sitemapXml(SITE, indexedPaths(rates, { protocols: [] }), lastmod);
    expect(xml).toContain('<loc>https://example.org/privacy</loc><lastmod>2026-12-15T00:00:00Z</lastmod>');
    expect(xml).toContain('<loc>https://example.org/terms</loc><lastmod>2026-12-22T00:00:00Z</lastmod>');
    expect(isLegalPage('/about')).toBe(false);
    expect(isLegalPage('/privacy')).toBe(true);
  });

  it('are in llms.txt by absolute address', () => {
    const text = llmsTxt(SITE, rates);
    expect(text).toContain('](https://example.org/privacy)');
    expect(text).toContain('](https://example.org/terms)');
  });

  it('are linked from the footer, the cookies section among them, and from /about', () => {
    expect(LEGAL_LINKS.map((link) => link.href)).toEqual(['/privacy', '/privacy#cookies', '/terms']);
    const colophon = readFileSync(new URL('../site/src/components/Colophon.astro', import.meta.url), 'utf8');
    expect(colophon).toContain('LEGAL_LINKS');
    const legal = aboutView(rates, '', null).sections.find((section) => section.id === 'legal')!;
    const links = legal.blocks.flatMap((block) => (block.kind === 'p' ? block.runs : [])).filter((run) => typeof run !== 'string');
    expect(links.map((run) => run.href)).toEqual(['/privacy', '/terms']);
  });

  it('carry titles within 60 characters and a description that fits, both without figures', () => {
    for (const page of [PRIVACY_PAGE, TERMS_PAGE]) {
      expect(page.title.length, page.title).toBeLessThanOrEqual(TITLE_MOST);
      expect(`${page.title} ${page.description}`).not.toMatch(/\d/);
      expect(page.description.length, page.description).toBeLessThanOrEqual(155);
      expect(page.title).toContain('Sui APR Compass');
    }
  });
});

describe('each legal page', () => {
  it.each(views)('%s shows "Last updated" with a day, month and year, the same day as its sitemap date', (path, view) => {
    expect(view.updated.before).toBe('Last updated: ');
    expect(dayLabel(view.updated.atMs)).toBe(path === '/privacy' ? '15 December 2026' : '22 December 2026');
    expect(dayLabel(view.updated.atMs)).toMatch(/^\d{1,2} [A-Z][a-z]+ 20\d\d$/);
    expect(view.updated.atMs).toBe(LEGAL_UPDATED_MS[path]);
    expect(stampIso(view.updated.atMs)).toBe(path === '/privacy' ? '2026-12-15T00:00:00Z' : '2026-12-22T00:00:00Z');
  });

  it.each(views)('%s has a short summary, a contents heading and sections with unique plain anchors', (_path, view) => {
    expect(view.summary.length).toBeGreaterThan(100);
    expect(view.summary.length).toBeLessThan(600);
    const ids = view.sections.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z]+$/);
    expect(view.contentsHeading).toBe('On this page');
  });

  it.each(views)('%s names no person and gives the operator’s email and X profile as contact', (_path, view) => {
    const text = legalText(view);
    const withoutContact = text.replaceAll(SITE_CONTACT_EMAIL, '').replaceAll(SITE_X.handle, '');
    // The mailbox is made of the operator's names: none may stand in the text by itself.
    for (const name of SITE_CONTACT_EMAIL.split('@')[0]!.split('.')) expect(withoutContact.toLowerCase()).not.toContain(name);
    const contact = view.sections.find((section) => section.id === 'contact')!;
    expect(plain(contact.blocks[0]!.kind === 'p' ? contact.blocks[0]!.runs : [])).toBe(`Write to ${SITE_CONTACT_EMAIL}, or find us on X: ${SITE_X.handle}.`);
    expect(text).toContain('independent operator');
  });

  it.each(views)('%s uses none of the forbidden phrases and names no country or state as governing law', (_path, view) => {
    const text = legalText(view);
    expect(text).not.toMatch(/improve your experience/i);
    expect(text).not.toMatch(/(GDPR|CCPA)[- ]compliant/i);
    expect(text).not.toMatch(/we value your privacy/i);
    expect(text).not.toMatch(/governing law|governed by|jurisdiction|exclusive|arbitration|venue/i);
  });

  it.each(views)('%s says the planned features do not exist and makes the forward-looking promises only as promises', (_path, view) => {
    const text = legalText(view);
    expect(text).toContain('None of them exists today');
    expect(text).toContain('If we ever add referral links, they will be labelled where they appear.');
    expect(text).toContain('We will never ask for your seed phrase or private keys.');
    const changes = view.sections.find((section) => section.id === 'changes')!;
    expect(changes.heading).toMatch(/^Changes to /);
  });

  it.each(views)('%s links only to https addresses, the site’s own paths or its own mail address', (_path, view) => {
    const hrefs = view.sections.flatMap((section) => section.blocks.flatMap((block) => (block.kind === 'p' ? block.runs : block.kind === 'list' ? block.items.flat() : []))).flatMap((run) => (typeof run === 'string' ? [] : [run.href]));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) expect(href, href).toMatch(/^(https:\/\/|\/|mailto:)/);
  });
});

describe('/privacy', () => {
  const text = legalText(privacy);
  const cookies = privacy.sections.find((section) => section.id === 'cookies')!;
  const cookiesText = legalText({ ...privacy, summary: '', sections: [cookies] });

  it('states that the site sets no cookies and stores only a chosen theme, in a section anchored #cookies', () => {
    expect(cookies.heading).toBe('Cookies and similar technologies');
    expect(cookiesText).toContain('This site sets no cookies.');
    // The one thing kept in the browser: the theme button's choice (lib/theme.ts), named as it is stored.
    expect(cookiesText).toContain(`your browser keeps that one setting in its local storage on your device, under the name “${THEME_KEY}” with the value “light” or “dark”`);
    expect(cookiesText).toContain('It is never sent to us or anyone else and says nothing about you.');
    expect(cookiesText).toContain('Choosing Auto, or clearing this site’s data in your browser, removes it.');
    expect(cookiesText).toContain('Nothing else is stored in your browser');
    expect(cookiesText).not.toContain('does not use local storage');
    expect(cookiesText).toContain('no cookie banner');
    expect(cookiesText).toContain('no fonts or images from other companies');
    expect(privacy.summary).toContain('sets no cookies');
  });

  it('names Cloudflare Web Analytics as the only analytics, cookieless, and what it reports', () => {
    expect(cookiesText).toContain('The one script from elsewhere is Cloudflare’s Web Analytics beacon');
    expect(privacy.summary).toContain('counts visits with Cloudflare Web Analytics, which stores nothing in your browser');
    expect(text).toContain('static.cloudflareinsights.com');
    expect(text).toContain('The script sets no cookies and stores nothing in your browser');
    expect(text).toContain('We use no other analytics');
    expect(text).not.toContain('is turned off for this site');
  });

  it('tells the truth about the host: Cloudflare sees the IP address; network error reports exist; failures only', () => {
    expect(text).toContain('Cloudflare, Inc. hosts and delivers this site.');
    expect(text).toContain('your IP address');
    expect(text).toContain('Network Error Logging');
    expect(text).toContain('send no report for a successful visit');
  });

  it('has a short US section: no sale or sharing, Do Not Track and Global Privacy Control, children under 13', () => {
    const us = legalText({ ...privacy, summary: '', sections: [privacy.sections.find((section) => section.id === 'us')!] });
    expect(us).toContain('California Consumer Privacy Act');
    expect(us).toContain('We do not “sell” or “share” personal information');
    expect(us).toContain('Do Not Track and Global Privacy Control');
    expect(us).toContain('there is nothing for these signals to switch off');
    expect(us).toContain('under 13');
    expect(us).toContain('COPPA');
  });

  it('keeps a short GDPR and UK section with the rights, no consent and the complaint route', () => {
    const rights = legalText({ ...privacy, summary: '', sections: [privacy.sections.find((section) => section.id === 'rights')!] });
    expect(rights).toContain('General Data Protection Regulation');
    expect(rights).toContain('access to it and a copy');
    expect(rights).toContain('local data protection authority');
    expect(rights.length).toBeLessThan(1500);
  });

  it('describes the problem report in its own section without breaking the cookie and storage promises', () => {
    const reports = privacy.sections.find((section) => section.id === 'reports')!;
    expect(reports.heading).toBe('Problem reports');
    const reportsText = legalText({ ...privacy, summary: '', sections: [reports] });
    expect(reportsText).toContain('Nothing is sent until you press Send.');
    expect(reportsText).toContain('stores nothing in your browser');
    expect(privacy.summary).toContain('problem report');
    expect(privacy.sections.map((section) => section.id).indexOf('reports')).toBeGreaterThan(privacy.sections.map((section) => section.id).indexOf('messages'));
    expect(text).toContain('Google receives the email that a problem report becomes');
    // The pinned promises are untouched.
    expect(cookiesText).toContain('This site sets no cookies.');
    expect(cookiesText).toContain('no fonts or images from other companies');
  });

  it('claims nothing the site does not do today', () => {
    for (const claim of [/we use cookies/i, /newsletter/i, /sign up/i, /log in/i, /subscribe/i]) expect(text).not.toMatch(claim);
  });
});

describe('/terms', () => {
  const text = legalText(terms);

  it('says it is not advice, in plain US terms, and names the DeFi risks', () => {
    expect(text).toContain('not investment, financial, legal or tax advice');
    expect(text).toContain('not a registered investment adviser, broker-dealer');
    expect(text).toContain('an offer or a solicitation');
    for (const risk of ['Smart-contract bugs', 'Liquidation', 'Oracle failures', 'Depegs', 'Variable rates', 'lose everything', 'FDIC']) expect(text).toContain(risk);
  });

  it('disclaims warranties and limits liability, in capitals, briefly', () => {
    const warranty = terms.sections.find((section) => section.id === 'warranty')!;
    const liability = terms.sections.find((section) => section.id === 'liability')!;
    expect(legalText({ ...terms, summary: '', sections: [warranty] })).toContain('“AS IS” AND “AS AVAILABLE”');
    expect(legalText({ ...terms, summary: '', sections: [liability] })).toContain('TO THE FULLEST EXTENT THE LAW ALLOWS');
    expect(text.length).toBeLessThan(9000);
  });

  it('points to /about for the data licence and does not restate it in other words', () => {
    const licence = terms.sections.find((section) => section.id === 'licence')!;
    const hrefs = licence.blocks.flatMap((block) => (block.kind === 'p' ? block.runs : [])).flatMap((run) => (typeof run === 'string' ? [] : [run.href]));
    expect(hrefs).toContain('/about#licence');
    const about = aboutView(rates, '', null);
    const aboutLicence = about.sections.find((section) => section.id === 'licence')!;
    expect(aboutLicence.heading).toBe('Licence and credit');
    expect(legalText({ ...terms, summary: '', sections: [licence] })).toContain('Licence and credit');
    expect(legalText({ ...terms, summary: '', sections: [licence] })).toContain('CC BY 4.0');
    expect(legalText({ ...terms, summary: '', sections: [licence] })).toContain('Nothing in these terms narrows that licence');
  });

  it('links only to /about sections that exist', () => {
    const ids = new Set(aboutView(rates, '', null).sections.map((section) => section.id));
    const hrefs = terms.sections.flatMap((section) => section.blocks.flatMap((block) => (block.kind === 'p' ? block.runs : []))).flatMap((run) => (typeof run === 'string' ? [] : [run.href]));
    for (const href of hrefs.filter((candidate) => candidate.startsWith('/about#'))) expect(ids.has(href.slice('/about#'.length)), href).toBe(true);
  });

  it('has a short section on reports sent through the form, and a use rule against junk', () => {
    const reports = terms.sections.find((section) => section.id === 'reports')!;
    expect(legalText({ ...terms, summary: '', sections: [reports] })).toContain('Do not put a seed phrase, private key, password');
    expect(text).toContain('send it junk through the report form');
  });

  it('says there is no wallet connection, no accounts and no referral links today', () => {
    expect(text).toContain('does not connect to your wallet and has no accounts');
    expect(text).toContain('the site has no referral or affiliate links');
    expect(text).toContain('Anyone who does, in our name, is not us.');
  });
});

describe('the agent-view check and the legal pages', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  const dist = (files: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), 'agent-view-legal-'));
    dirs.push(dir);
    for (const [name, body] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), body);
    }
    return dir;
  };
  const DAY = '2026-12-12T00:00:00Z';
  const page = (path: string, main: string) =>
    `<html><head><meta name="robots" content="index, follow"><link rel="canonical" href="https://example.org${path}"><script type="application/ld+json">${JSON.stringify({ '@type': 'WebPage', dateModified: DAY })}</script></head><body><main>${main}</main></body></html>`;
  const built = (main: string) =>
    dist({
      'privacy.html': page('/privacy', main),
      'sitemap.xml': sitemapXml(SITE, ['/privacy'], Date.parse(DAY)),
      'robots.txt': robotsTxt(SITE),
      'llms.txt': '# Sui APR Compass\n',
    });

  it('admits a legal page dated by its day and year, with no UTC', () => {
    const main = `<h1>Privacy policy</h1><p>Last updated: <time datetime="${DAY}">12 December 2026</time></p>`;
    expect(checkDist(built(main), 'https://example.org').problems).toEqual([]);
  });

  it('still fails a legal page with no year in its lead, or whose day disagrees with its dateModified', () => {
    const noYear = checkDist(built(`<h1>Privacy policy</h1><p>Last updated: <time datetime="${DAY}">a while ago</time></p>`), 'https://example.org').problems;
    expect(noYear.some((problem: string) => problem.startsWith('privacy.html: no year in the first'))).toBe(true);
    const wrongDay = checkDist(built('<h1>Privacy policy</h1><p>Last updated: <time datetime="2026-12-11T00:00:00Z">11 December 2026</time></p>'), 'https://example.org').problems;
    expect(wrongDay).toContain(`privacy.html: dateModified ${DAY} is not the first time in <main> (2026-12-11T00:00:00Z)`);
  });

  it('does not relax the rule for any other page: /about without UTC still fails', () => {
    const dir = dist({
      'about.html': page('/about', '<h1>About</h1><p>As of 12 Dec 2026, it reads 18 coins.</p>'),
      'sitemap.xml': sitemapXml(SITE, ['/about'], Date.parse(DAY)),
      'robots.txt': robotsTxt(SITE),
      'llms.txt': '# Sui APR Compass\n',
    });
    expect(checkDist(dir, 'https://example.org').problems.some((problem: string) => problem.startsWith('about.html: no year and UTC'))).toBe(true);
  });
});
