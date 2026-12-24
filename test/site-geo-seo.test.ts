/// <reference types="vite/client" />
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { appPageIds, homeOf, LENDING_APPS, noteMarkets, VAULT_APPS } from '../site/src/core/data/apps.ts';
import { stamp, stampIso } from '../site/src/core/data/format.ts';
import type { SiteRates } from '../src/site/types.ts';
import type { SiteProfile } from '../src/profiles/types.ts';
import { ABOUT_PATH, DATA_CADENCE, DATA_FILES, isProfilesPage, organization, robotsTxt, SITE_CONTACT_EMAIL, SITE_X, sitemapXml, webPage } from '../site/src/core/data/seo.ts';
import { allLoops, GROUPS, hrefOfGroup, hrefOfLoop } from '../site/src/core/data/strategy.ts';
import { ABOUT_PAGE, aboutCounts, aboutView, indexedPaths, llmsTxt } from '../site/src/core/views/about.ts';
import { APP_PAGE_INDEX, APPS_LIST_META } from '../site/src/core/views/apps/copy.ts';
import { FOOTER_LINES } from '../site/src/core/views/chrome.ts';
import { coinPagesOf, earnCoinsOf } from '../site/src/core/views/earn/coin-pages.ts';
import { EARN_PAGE } from '../site/src/core/views/earn/copy.ts';
import type { ProseBlock } from '../site/src/core/views/prose.ts';
import { groupPageView } from '../site/src/core/views/loop-table.ts';
import { VAULTS_PAGE } from '../site/src/core/views/vaults.ts';
import { APP_MISSING } from '../site/src/core/views/apps/copy.ts';
// @ts-expect-error: a plain script without types, run after every build.
import { checkDist, doubledFigures, INDEXED_TYPES, naiveText, NO_PROFILE, typeOf } from '../site/scripts/check-agent-view.mjs';

const SITE = new URL('https://example.org');
const rates = JSON.parse(readFileSync(resolve(import.meta.dirname, '../site/public/rates.json'), 'utf8')) as SiteRates;
noteMarkets(rates);
/** Profiles as the sitemap reads them: which apps have one. */
const profiled = (ids: string[]) => ({ protocols: ids.map((id) => ({ id }) as SiteProfile) });

/** Every word of a section, links included. */
/** The blocks' text as the page prints it: a paragraph's (an item's, a cell's) runs run on, blocks apart. */
const textOf = (blocks: ProseBlock[]) =>
  blocks
    .flatMap((block) => (block.kind === 'p' ? [block.runs] : block.kind === 'list' ? block.items : block.rows.flat()))
    .map((runs) => runs.map((run) => (typeof run === 'string' ? run : run.text)).join(''))
    .join(' ');

describe('robots.txt', () => {
  it('names the search, user-fetch and training crawlers, allows them all and points at the sitemap', () => {
    expect(robotsTxt(SITE)).toBe(`# Sui APR Compass: lending rates on Sui. Every page and data file may be read.

# Search and answer engines
User-agent: Googlebot
User-agent: Bingbot
User-agent: OAI-SearchBot
User-agent: Claude-SearchBot
User-agent: PerplexityBot
User-agent: Applebot
User-agent: DuckDuckBot
User-agent: Amzn-SearchBot
Allow: /

# Pages a person asked an assistant to open (most of these do not read robots.txt; listed to state intent)
User-agent: ChatGPT-User
User-agent: Claude-User
User-agent: Perplexity-User
Allow: /

# Model training: allowed
User-agent: GPTBot
User-agent: ClaudeBot
User-agent: Google-Extended
User-agent: Applebot-Extended
User-agent: CCBot
User-agent: meta-externalagent
User-agent: Amazonbot
Allow: /

User-agent: *
Allow: /

Sitemap: https://example.org/sitemap.xml
`);
  });

  it('turns every crawler away in a build without SITE_URL', () => {
    expect(robotsTxt(undefined)).toBe('User-agent: *\nDisallow: /\n');
  });

  it('never disallows a crawler when the site has an address', () => {
    expect(robotsTxt(SITE)).not.toMatch(/^Disallow/m);
  });
});

describe('dates for machines', () => {
  it('writes the rates time to the second, as the pages’ <time datetime> does', () => {
    expect(stampIso(Date.UTC(2026, 11, 10, 20, 2, 25, 4))).toBe('2026-12-10T20:02:25Z');
  });

  it('dates every sitemap address with the rates time', () => {
    const xml = sitemapXml(SITE, ['/', '/about'], Date.UTC(2026, 11, 10, 20, 2, 25));
    expect([...xml.matchAll(/<url><loc>[^<]+<\/loc><lastmod>([^<]+)<\/lastmod><\/url>/g)].map((m) => m[1])).toEqual(['2026-12-10T20:02:25Z', '2026-12-10T20:02:25Z']);
  });

  it('dates each address with the time of the figures it prints: the app pages with the profiles\u2019 read', () => {
    const ratesAt = Date.UTC(2026, 11, 10, 20, 2, 25);
    const profilesAt = Date.UTC(2026, 11, 10, 19, 49, 14);
    const xml = sitemapXml(SITE, ['/', '/apps', '/apps/navi', '/earn/usdc'], (path) => (isProfilesPage(path) ? profilesAt : ratesAt));
    expect([...xml.matchAll(/<url><loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod><\/url>/g)].map((m) => [m[1], m[2]])).toEqual([
      ['https://example.org/', '2026-12-10T20:02:25Z'],
      ['https://example.org/apps', '2026-12-10T19:49:14Z'],
      ['https://example.org/apps/navi', '2026-12-10T19:49:14Z'],
      ['https://example.org/earn/usdc', '2026-12-10T20:02:25Z'],
    ]);
    expect(isProfilesPage('/apps')).toBe(true);
    expect(isProfilesPage('/apps/navi')).toBe(true);
    expect(isProfilesPage('/about')).toBe(false);
    expect(isProfilesPage('/appsx')).toBe(false);
  });

  it('describes an indexable page with the time of its figures', () => {
    expect(webPage('https://example.org/about', 'About', 'How', Date.UTC(2026, 11, 10, 20, 2, 25))).toEqual({
      '@type': 'WebPage',
      url: 'https://example.org/about',
      name: 'About',
      description: 'How',
      dateModified: '2026-12-10T20:02:25Z',
      isPartOf: { '@type': 'WebSite', name: 'Sui APR Compass' },
    });
  });
});

describe('the publisher', () => {
  it('carries the contact address and the profiles elsewhere only once they are set', () => {
    expect(organization(SITE, '', [])).toEqual([{ '@type': 'Organization', name: 'Sui APR Compass', url: 'https://example.org/', logo: 'https://example.org/apple-touch-icon.png' }]);
    expect(organization(SITE, 'desk@example.org', [])[0]).toMatchObject({ email: 'desk@example.org' });
    expect(organization(undefined, 'desk@example.org')).toEqual([]);
  });

  it('names the publisher\u2019s public address and X profile by default', () => {
    expect(SITE_CONTACT_EMAIL).toBe('dima.suklieta@gmail.com');
    expect(SITE_X).toEqual({ handle: '@suklieta', url: 'https://x.com/suklieta' });
    expect(organization(SITE)[0]).toMatchObject({ email: 'dima.suklieta@gmail.com', sameAs: ['https://x.com/suklieta'] });
  });
});

describe('public/_headers', () => {
  const headers = readFileSync(new URL('../site/public/_headers', import.meta.url), 'utf8');
  const json = headers.split(/\r?\n\r?\n/).find((block) => block.split(/\r?\n/).includes('/*.json')) ?? '';

  it('lets any site read the data files from a browser, still out of the index and briefly cached', () => {
    expect(json).toContain('  Access-Control-Allow-Origin: *');
    expect(json).toContain('  X-Robots-Tag: noindex');
    expect(json).toMatch(/ {2}Cache-Control: public, max-age=\d{1,3}\b/);
  });
});

describe('the indexed pages', () => {
  const paths = indexedPaths(rates, profiled(appPageIds()));

  it('lists each page once, as each page decides for itself', () => {
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths[0]).toBe('/');
    for (const group of GROUPS) expect(paths.includes(hrefOfGroup(group))).toBe(groupPageView(group.id, rates).index);
    for (const loop of allLoops(rates)) expect(paths).toContain(hrefOfLoop(loop, rates));
    expect(paths.includes('/earn')).toBe(EARN_PAGE.index);
    for (const coin of coinPagesOf(rates)) expect(paths).toContain(`/earn/${coin.slug}`);
    expect(paths.includes('/vaults')).toBe(VAULTS_PAGE.index);
    expect(paths.includes('/apps')).toBe(APPS_LIST_META.index);
    for (const id of appPageIds()) expect(paths.includes(`/apps/${id}`)).toBe(APP_PAGE_INDEX);
    expect(paths).toContain(ABOUT_PATH);
  });

  it('leaves out the page of an app with no profile, which is not indexable', () => {
    const [missing, ...rest] = appPageIds();
    const listed = indexedPaths(rates, profiled(rest));
    expect(listed).not.toContain(`/apps/${missing}`);
    for (const id of rest) expect(listed.includes(`/apps/${id}`)).toBe(APP_PAGE_INDEX);
    expect(indexedPaths(rates, profiled([])).includes('/apps')).toBe(APPS_LIST_META.index);
  });

  it('are all of a page type the build check knows, or a build with SITE_URL fails', () => {
    for (const path of paths) {
      const file = path === '/' ? 'index.html' : `${path.slice(1)}.html`;
      expect(INDEXED_TYPES.has(typeOf(file)), path).toBe(true);
    }
  });

  it('leaves out the pages kept out of search', () => {
    for (const path of ['/loop', '/404', '/styleguide']) expect(paths).not.toContain(path);
  });
});

describe('/about', () => {
  const view = aboutView(rates, '', null);
  const all = view.sections.map((section) => textOf(section.blocks)).join(' ');

  it('is in search, with no figures in its title or description', () => {
    expect(ABOUT_PAGE.index).toBe(true);
    expect(`${ABOUT_PAGE.title} ${ABOUT_PAGE.description}`).not.toMatch(/\d/);
  });

  it('opens with the time of the rates, with its year and UTC', () => {
    expect(view.lead.atMs).toBe(rates.updatedAtMs);
    expect(`${view.lead.before}${stamp(view.lead.atMs)}${view.lead.after}`).toMatch(/^As of \d{1,2} \w{3,4} 20\d\d, \d\d:\d\d UTC, Sui APR Compass follows \d+ coins in \d+ lending apps and \d+ loops/);
  });

  it('counts the coins and apps the way /earn shows them, and names an app read without a listed pool', () => {
    const coins = earnCoinsOf(rates);
    const apps = new Set(coins.flatMap((coin) => coin.offers.map((offer) => homeOf(offer.protocol))));
    expect(view.lead.after).toContain(`follows ${coins.length} coins in ${apps.size} lending apps`);
    const counts = aboutCounts(rates);
    for (const name of counts.unlisted) expect(all).toContain(name);
    if (counts.unlisted.length === 1) expect(all).toContain(`${counts.unlisted[0]} is read too, but has no pool above that floor, so no rate here.`);
    expect(aboutCounts({ ...rates, legs: [] }).unlisted).toHaveLength(6);
  });

  it('says, as the footer does, that the site is not affiliated with the Sui Foundation or Mysten Labs', () => {
    const sentence = 'Sui APR Compass is an independent project and is not affiliated with, endorsed or sponsored by the Sui Foundation or Mysten Labs.';
    expect(FOOTER_LINES[0]).toBe(sentence);
    expect(textOf(view.sections.find((section) => section.id === 'what')!.blocks)).toContain(sentence);
  });

  it('names every app of the registry in the footer, which is written by hand', () => {
    const footer = FOOTER_LINES.join(' ');
    for (const app of [...Object.values(LENDING_APPS), ...Object.values(VAULT_APPS)]) expect(footer).toContain(app.name);
  });

  it('lists the known gaps', () => {
    const gaps = textOf(view.sections.find((section) => section.id === 'gaps')!.blocks);
    expect(gaps).toContain('BLUE rewards');
    expect(gaps).not.toContain('same-coin');
  });

  it('gives each data file its own cadence and calls the rebuild a target', () => {
    const data = view.sections.find((section) => section.id === 'data')!;
    const table = data.blocks.find((block) => block.kind === 'table')!;
    expect(table.kind === 'table' && table.rows.map((row) => row[2]![0])).toEqual(['Every 5 minutes', 'Once a day', 'Once a day']);
    expect(DATA_CADENCE).toEqual({ '/rates.json': 'every 5 minutes', '/history.json': 'once a day', '/protocols.json': 'once a day' });
    expect(all).toContain('meant to be rebuilt every few hours');
    expect(all).not.toMatch(/The pages are rebuilt/);
  });

  it('links every data file and gives their units and licence', () => {
    const data = view.sections.find((section) => section.id === 'data')!;
    const links = data.blocks.flatMap((block) => (block.kind === 'table' ? block.rows.flat(2) : [])).filter((run) => typeof run !== 'string');
    expect(links.map((run) => run.href)).toEqual([...DATA_FILES]);
    expect(all).toContain('0.1169 is 11.69%');
    expect(all).toMatch(/Ms\) are milliseconds/);
    expect(all).toMatch(/Usd\) are US dollars/);
    expect(all).toContain('rates.json, history.json and the figures we compute');
    expect(all).toContain('CC BY 4.0');
    expect(all).toMatch(/incident summaries that come from DefiLlama/);
    expect(all).toContain('not financial advice');
    expect(all).toContain('every few hours');
  });

  it('has a contact section only while an address or a profile is set', () => {
    expect(view.sections.map((section) => section.id)).not.toContain('contact');
    const contact = aboutView(rates, 'desk@example.org', null).sections.find((section) => section.id === 'contact')!;
    expect(contact.blocks).toEqual([{ kind: 'p', runs: ['Write to ', { text: 'desk@example.org', href: 'mailto:desk@example.org' }, '.'] }]);
    const both = aboutView(rates).sections.find((section) => section.id === 'contact')!;
    expect(both.blocks).toEqual([
      {
        kind: 'p',
        runs: ['Write to ', { text: 'dima.suklieta@gmail.com', href: 'mailto:dima.suklieta@gmail.com' }, ', or find us on X: ', { text: '@suklieta', href: 'https://x.com/suklieta' }, '.'],
      },
    ]);
  });

  it('gives every section an anchor of its own', () => {
    const ids = view.sections.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z]+$/);
  });
});

describe('llms.txt', () => {
  const text = llmsTxt(SITE, rates);

  it('links the pages and the data files by absolute address, with the licence and the rebuild cadence', () => {
    expect(text.startsWith('# Sui APR Compass\n\n> ')).toBe(true);
    for (const path of ['/', ABOUT_PATH, ...DATA_FILES, '/sitemap.xml']) expect(text).toContain(`](${new URL(path, SITE).href})`);
    for (const group of GROUPS.filter((candidate) => groupPageView(candidate.id, rates).index)) expect(text).toContain(`](${new URL(hrefOfGroup(group), SITE).href})`);
    expect(text).toContain('CC BY 4.0');
    expect(text).toContain('meant to be rebuilt every few hours');
    expect(text).toContain('rates.json](https://example.org/rates.json): current rates, updated every 5 minutes');
    expect(text).toContain('updated once a day; each leg');
    expect(text).toContain('Not financial advice');
    expect(text).not.toContain('llms-full');
  });

  it('links only pages that are indexed', () => {
    const indexed = new Set(indexedPaths(rates, profiled(appPageIds())).map((path) => new URL(path, SITE).href));
    const pages = [...text.split('## Data')[0]!.matchAll(/\]\((https:[^)]+)\)/g)].map((m) => m[1]!);
    for (const page of pages) expect(indexed.has(page), page).toBe(true);
  });
});

describe('the agent-view check', () => {
  it('reads text as a naive extractor does: tags gone, scripts and drawings dropped, hidden text kept', () => {
    const html = '<p>Up to <span aria-hidden="true">5</span><span class="sr-only">58.60%</span> APR<script>var x = "1.00%1.00%"</script><svg><text>9.9%9.9%</text></svg></p><table><tr><td>1.05</td><td>1.05</td></tr></table>';
    expect(naiveText(html)).toBe('Up to 558.60% APR\n| 1.05 | 1.05');
  });

  it('finds a figure printed straight after itself, and only that', () => {
    expect(doubledFigures('Up to 58.60%58.6058.60%% APR')).toHaveLength(1);
    expect(doubledFigures('90 days −49%−49% Live since')).toHaveLength(1);
    expect(doubledFigures('size limit $25K$25K')).toHaveLength(1);
    expect(doubledFigures('health 1.05 | 1.05, 227 loops 227 left, from 10 Nov to 10 Dec 2026, 12.7 ×12.7')).toEqual([]);
  });

  it('reads a chart\u2019s ticks across zero as ticks, not as a figure printed twice', () => {
    expect(doubledFigures('−40%−20%0%20%40%')).toEqual([]);
    expect(doubledFigures('−40%−20%20%40%')).toEqual([]);
    expect(doubledFigures('-40%-20%20%40%')).toEqual([]);
    expect(doubledFigures('change −20%−20% today')).toHaveLength(1);
  });

  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** A built site in a temporary folder: file name to contents. */
  const dist = (files: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), 'agent-view-'));
    dirs.push(dir);
    for (const [name, body] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), body);
    }
    return dir;
  };
  const LASTMOD = '2026-12-10T20:02:25Z';
  const page = (path: string, index: boolean, main: string) =>
    `<html><head><meta name="robots" content="${index ? 'index, follow' : 'noindex, follow'}">${
      index
        ? `<link rel="canonical" href="https://example.org${path}"><script type="application/ld+json">${JSON.stringify({ '@type': 'WebPage', dateModified: LASTMOD })}</script>`
        : ''
    }</head><body><main>${main}</main></body></html>`;
  const LEAD = `<h1>About</h1><p>As of <time datetime="${LASTMOD}">10 Dec 2026, 20:02 UTC</time>, it reads 18 coins.</p>`;
  const sitemap = (paths: string[]) => sitemapXml(SITE, paths, Date.parse(LASTMOD));

  it('lets the page of an app without a profile yet pass undated, and no other page', () => {
    expect(JSON.stringify(APP_MISSING)).toContain(NO_PROFILE);
    const missing = `<h1>Volo</h1><p>${NO_PROFILE}</p>`;
    const dir = dist({ 'apps/volo.html': page('/apps/volo', false, missing), 'about.html': page('/about', false, missing), 'robots.txt': robotsTxt(undefined) });
    expect(checkDist(dir, null).problems.map((problem: string) => problem.split(':')[0])).toEqual(['about.html']);
  });

  it('passes an indexable build whose pages and sitemap agree', () => {
    const dir = dist({
      'index.html': page('/', true, LEAD),
      'about.html': page('/about', true, LEAD),
      '404.html': page('/404', false, '<p>Not found</p>'),
      'sitemap.xml': sitemap(['/', '/about']),
      'robots.txt': robotsTxt(SITE),
      'llms.txt': '# Sui APR Compass\n',
    });
    expect(checkDist(dir, 'https://example.org').problems).toEqual([]);
  });

  it('fails a page left out of the sitemap, a doubled figure and an undated lead', () => {
    const dir = dist({
      'index.html': page('/', true, '<p>Up to 58.60%<span aria-hidden="true">58.60</span> APR</p>'),
      'about.html': page('/about', true, LEAD),
      'sitemap.xml': sitemap(['/']),
      'robots.txt': robotsTxt(SITE),
      'llms.txt': '# Sui APR Compass\n',
    });
    const problems: string[] = checkDist(dir, 'https://example.org').problems;
    expect(problems.some((problem) => problem.startsWith('/about: indexable but not in sitemap.xml'))).toBe(true);
    expect(problems.some((problem) => problem.startsWith('index.html: 1 figures printed twice'))).toBe(true);
    expect(problems.some((problem) => problem.startsWith('index.html: no year and UTC'))).toBe(true);
  });

  it('fails a page whose dates disagree with its sitemap lastmod or its own "as of"', () => {
    const PROFILES = '2026-12-10T19:49:14Z';
    const apps = page('/apps', true, LEAD.replace(LASTMOD, PROFILES)).replace(JSON.stringify({ '@type': 'WebPage', dateModified: LASTMOD }), JSON.stringify({ '@type': 'WebPage', dateModified: PROFILES }));
    const good = dist({
      'index.html': page('/', true, LEAD),
      'apps.html': apps,
      'sitemap.xml': sitemapXml(SITE, ['/', '/apps'], (path) => Date.parse(path === '/apps' ? PROFILES : LASTMOD)),
      'robots.txt': robotsTxt(SITE),
      'llms.txt': '# Sui APR Compass\n',
    });
    expect(checkDist(good, 'https://example.org').problems).toEqual([]);
    const bad = dist({
      'index.html': page('/', true, LEAD.replace(LASTMOD, PROFILES)),
      'apps.html': apps,
      'sitemap.xml': sitemap(['/', '/apps']),
      'robots.txt': robotsTxt(SITE),
      'llms.txt': '# Sui APR Compass\n',
    });
    const problems: string[] = checkDist(bad, 'https://example.org').problems;
    expect(problems).toContain(`index.html: dateModified ${LASTMOD} is not the first time in <main> (${PROFILES})`);
    expect(problems).toContain(`apps.html: dateModified ${PROFILES} is not the sitemap's lastmod ${LASTMOD}`);
  });

  it('fails a page that starts its content too far down', () => {
    const dir = dist({ 'about.html': page('/about', false, LEAD).replace('<body>', `<body>${'x'.repeat(70_000)}`), 'robots.txt': robotsTxt(undefined), 'sitemap.xml': sitemap([]) });
    expect(checkDist(dir, undefined).problems).toEqual([expect.stringMatching(/^about\.html: <main> starts at \d+ bytes, over the budget/)]);
  });

  it('fails a build without SITE_URL that invites crawlers', () => {
    const dir = dist({ 'about.html': page('/about', true, LEAD), 'robots.txt': robotsTxt(SITE), 'sitemap.xml': sitemap(['/about']), 'llms.txt': '#' });
    expect(checkDist(dir, undefined).problems).toHaveLength(4);
  });
});
