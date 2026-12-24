// What an AI fetcher reads of the built site, checked after every build (npm run build runs it as
// "postbuild"; by hand: node scripts/check-agent-view.mjs [dist folder]). It reads site/dist only,
// with no dependencies, and fails the build when:
//
// - a figure is printed twice in a row in the text a naive extractor gets (tags stripped, scripts,
//   styles and drawings dropped, aria-hidden kept): "58.60%58.6058.60%%";
// - <main> starts later than MAIN_START_BUDGET bytes into the HTML: fetchers that read only the
//   first part of a page never reach the content;
// - the first LEAD_CHARS characters of <main> on a page type that asks to be indexed carry no
//   year and no "UTC": the lead sentence must say when its figures are from. The legal pages
//   (/privacy, /terms) print no figures: they are dated by the day their words last changed, so
//   for them the year is enough ("Last updated: 12 December 2026"), UTC is not asked for;
// - with SITE_URL: an indexable page has no canonical address, a page and the sitemap disagree on
//   whether it is indexed, or the dates disagree (the page's sitemap lastmod, its WebPage
//   dateModified and the first <time datetime> in its <main>, the "as of" time it prints);
// - without SITE_URL: anything invites crawlers (an indexable page, an address in the sitemap,
//   a robots.txt that allows, an llms.txt).
//
// Every page is read: a few hundred files take well under a second.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Bytes before <main>. Pages measured about 37-50 KB on 2026-12-11; the budget is that plus margin.
 * What breaks it: the inline rates JSON before <main> (it belongs at the end of <body>) or the
 * ticker printed more than once.
 */
const MAIN_START_BUDGET = 64 * 1024;
/** The first characters of <main>'s text, where the lead's year and "UTC" must be (measured on 2026-12-11: within 100 on every page type). */
const LEAD_CHARS = 300;
/** What the page of an app whose profile is not read yet says (`APP_MISSING`): it has no figures to date and is not indexed. */
export const NO_PROFILE = 'No profile of this app right now.';

/** The page type of a built file (path relative to dist, with forward slashes). */
export function typeOf(file) {
  if (file === 'index.html') return 'home';
  if (file === 'about.html') return 'about';
  if (file === 'privacy.html' || file === 'terms.html') return 'legal';
  if (file === 'earn.html') return 'earn';
  if (file === 'borrow.html') return 'borrow';
  if (file === 'vaults.html') return 'vaults';
  if (file === 'apps.html') return 'apps';
  if (file === 'apps/rating.html') return 'rating';
  if (/^loops\/[^/]+\.html$/.test(file)) return 'group';
  if (/^loop\/[^/]+\.html$/.test(file)) return 'loop';
  if (/^earn\/[^/]+\.html$/.test(file)) return 'coin';
  if (/^borrow\/[^/]+\.html$/.test(file)) return 'loan';
  if (/^apps\/[^/]+\.html$/.test(file)) return 'app';
  return 'other'; // the old loop address, the not-found page, the styleguide
}

/** The page types that ask to be indexed: each must date its lead sentence. */
export const INDEXED_TYPES = new Set(['home', 'about', 'legal', 'earn', 'borrow', 'loan', 'vaults', 'apps', 'rating', 'group', 'loop', 'coin', 'app']);

/** The page types dated by the day of their last change, not by a reading of the rates: a year is all their lead must carry. */
const DAY_DATED_TYPES = new Set(['legal']);

/** The address a built file is served at: about.html is /about, index.html is /. */
function pathOf(file) {
  return `/${file.replace(/(^|\/)index\.html$/, '').replace(/\.html$/, '')}`.replace(/(.)\/$/, '$1');
}

const BLOCK = /^(p|div|section|article|header|footer|li|tr|h[1-6]|table|ul|ol|dl|dt|dd|figure|figcaption|caption|main|nav|aside|br|blockquote|thead|tbody)$/i;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', times: '×', minus: '−', rarr: '→' };

function decode(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
    if (name[0] === '#') return String.fromCodePoint(name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

/** The text a naive extractor gets from HTML: no scripts, styles, drawings or templates; aria-hidden text kept. */
export function naiveText(html) {
  let body = html.replace(/<!--[\s\S]*?-->/g, '');
  for (const tag of ['script', 'style', 'noscript', 'template', 'svg']) {
    const pattern = new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}>`, 'gi');
    // Drawings may nest: strip innermost first until none is left.
    for (let before = ''; before !== body; ) [before, body] = [body, body.replace(pattern, '')];
  }
  const text = body.replace(/<(\/?)([a-zA-Z][\w-]*)[^>]*>/g, (_, close, tag) => (BLOCK.test(tag) ? '\n' : /^t[dh]$/i.test(tag) && !close ? ' | ' : ''));
  return decode(text)
    .replace(/[ \t\r\f\v ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/**
 * A figure printed twice in a row: the same number straight after itself, at most a percent sign
 * and a space between ("58.60%58.60", "−49%−49%", "$25K$25K"). It must carry a decimal point, a
 * thousands comma, a dollar or a percent sign, so two plain counts side by side are not caught;
 * figures in two cells ("1.05 | 1.05") are not either. A figure straight after a minus sign is the
 * end of a negative figure, not the start of one: a chart's ticks "−40%−20%20%40%" hold no repeat.
 */
export function doubledFigures(text) {
  const found = [];
  const pattern = /(?<![\d.,−-])([$−-]?\d[\d.,]*[KMB]?)(%? ?)\1(?![\d])/g;
  for (const match of text.matchAll(pattern)) {
    const [whole, figure] = match;
    if (!/[.,$%]/.test(whole) || /[.,]$/.test(figure)) continue;
    found.push(text.slice(Math.max(0, match.index - 12), match.index + whole.length + 12).replace(/\n/g, ' ⏎ '));
  }
  return found;
}

/** <main>'s inner HTML, or null without one. */
function mainOf(html) {
  const start = html.search(/<main\b/i);
  const end = html.lastIndexOf('</main>');
  return start < 0 || end < start ? null : html.slice(start, end + '</main>'.length);
}

function metaRobots(html) {
  return /<meta name="robots" content="([^"]*)"/.exec(html)?.[1] ?? '';
}

function canonicalOf(html) {
  return /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1] ?? null;
}

function jsonLd(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => {
    try {
      return [JSON.parse(m[1])];
    } catch {
      return [];
    }
  });
}

/** Every built .html file under `dir`, relative, with forward slashes, sorted. */
function htmlFiles(dir) {
  const out = [];
  const walk = (at) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const full = join(at, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== '_astro') walk(full);
      } else if (entry.name.endsWith('.html')) out.push(relative(dir, full).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

/** The first <time datetime> in <main>, to the second ("2026-12-10T20:02:25Z"): the time the page says its figures are from. */
function mainTime(main) {
  const iso = /<time\b[^>]*\bdatetime="([^"]+)"/i.exec(main)?.[1];
  return iso === undefined || Number.isNaN(Date.parse(iso)) ? null : new Date(Date.parse(iso)).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** All checks on a built site; returns the problems (empty when it passes) and a summary per type. */
export function checkDist(dist, siteUrl) {
  const problems = [];
  const files = htmlFiles(dist);
  const byType = new Map();
  for (const file of files) byType.set(typeOf(file), [...(byType.get(typeOf(file)) ?? []), file]);
  const summary = [];

  for (const [type, all] of byType) {
    // The other pages draw their content in the browser (the not-found page, the old loop
    // address) or show the parts for engineers (the styleguide): only their indexing is checked.
    if (type === 'other') continue;
    let mostStart = 0;
    let doubled = 0;
    for (const file of all) {
      const html = readFileSync(join(dist, file), 'utf8');
      const main = mainOf(html);
      if (main === null) {
        problems.push(`${file}: no <main>`);
        continue;
      }
      const start = Buffer.byteLength(html.slice(0, html.search(/<main\b/i)));
      mostStart = Math.max(mostStart, start);
      if (start > MAIN_START_BUDGET) problems.push(`${file}: <main> starts at ${start} bytes, over the budget of ${MAIN_START_BUDGET}`);
      const text = naiveText(main);
      const twice = doubledFigures(text);
      doubled += twice.length;
      if (twice.length > 0) problems.push(`${file}: ${twice.length} figures printed twice, first: "${twice[0]}"`);
      if (INDEXED_TYPES.has(type) && !(type === 'app' && text.includes(NO_PROFILE))) {
        const lead = text.slice(0, LEAD_CHARS);
        const needsUtc = !DAY_DATED_TYPES.has(type);
        if (!/\b20\d\d\b/.test(lead) || (needsUtc && !/\bUTC\b/.test(lead))) {
          problems.push(`${file}: no year${needsUtc ? ' and UTC' : ''} in the first ${LEAD_CHARS} characters of <main>: "${lead.slice(0, 160).replace(/\n/g, ' ⏎ ')}…"`);
        }
      }
    }
    summary.push(`${type}: ${all.length} pages read, <main> at most at ${mostStart} bytes, ${doubled} doubled figures`);
  }

  const sitemapFile = join(dist, 'sitemap.xml');
  const sitemap = existsSync(sitemapFile) ? readFileSync(sitemapFile, 'utf8') : '';
  // Each address with its own lastmod: the app pages are dated by the profiles' read, the rest by the rates'.
  const urls = [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => ({
    path: new URL(/<loc>([^<]+)<\/loc>/.exec(m[1])?.[1] ?? '/', 'https://x.invalid').pathname,
    lastmod: /<lastmod>([^<]+)<\/lastmod>/.exec(m[1])?.[1] ?? null,
  }));
  const listed = new Set(urls.map((url) => url.path));
  const lastmodOf = new Map(urls.map((url) => [url.path, url.lastmod]));
  const robotsFile = join(dist, 'robots.txt');
  const robots = existsSync(robotsFile) ? readFileSync(robotsFile, 'utf8') : '';

  if (!siteUrl) {
    if (listed.size > 0) problems.push(`sitemap.xml lists ${listed.size} addresses in a build without SITE_URL`);
    if (robots !== 'User-agent: *\nDisallow: /\n') problems.push('robots.txt does not turn crawlers away in a build without SITE_URL');
    if (existsSync(join(dist, 'llms.txt'))) problems.push('llms.txt exists in a build without SITE_URL');
    for (const file of files) if (!metaRobots(readFileSync(join(dist, file), 'utf8')).startsWith('noindex')) problems.push(`${file}: indexable in a build without SITE_URL`);
    return { problems, summary };
  }

  if (!sitemap) problems.push('no sitemap.xml');
  for (const url of urls) if (url.lastmod === null) problems.push(`${url.path}: no lastmod in sitemap.xml`);
  if (!/^Sitemap: /m.test(robots) || /^Disallow: \/$/m.test(robots)) problems.push('robots.txt does not allow crawlers and name the sitemap');
  if (!existsSync(join(dist, 'llms.txt'))) problems.push('no llms.txt');
  const indexed = new Set();
  for (const file of files) {
    const html = readFileSync(join(dist, file), 'utf8');
    const path = pathOf(file);
    if (!metaRobots(html).startsWith('index')) continue;
    indexed.add(path);
    if (!INDEXED_TYPES.has(typeOf(file))) problems.push(`${file}: indexable, but not a page type that dates its lead (add it to INDEXED_TYPES)`);
    const canonical = canonicalOf(html);
    if (canonical !== new URL(path, siteUrl).href) problems.push(`${file}: canonical is ${canonical ?? 'missing'}, expected ${new URL(path, siteUrl).href}`);
    const page = jsonLd(html).find((item) => item['@type'] === 'WebPage');
    if (!page) {
      problems.push(`${file}: no WebPage data`);
      continue;
    }
    const lastmod = lastmodOf.get(path);
    if (lastmod && page.dateModified !== lastmod) problems.push(`${file}: dateModified ${page.dateModified} is not the sitemap's lastmod ${lastmod}`);
    const main = mainOf(html);
    const shown = main === null ? null : mainTime(main);
    if (shown !== page.dateModified) problems.push(`${file}: dateModified ${page.dateModified} is not the first time in <main> (${shown ?? 'none'})`);
  }
  for (const path of indexed) if (!listed.has(path)) problems.push(`${path}: indexable but not in sitemap.xml`);
  for (const path of listed) if (!indexed.has(path)) problems.push(`${path}: in sitemap.xml but not an indexable page`);
  return { problems, summary };
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const dist = resolve(process.argv[2] ?? 'dist');
  const { problems, summary } = checkDist(dist, process.env.SITE_URL || undefined);
  console.log(`agent view of ${dist}${process.env.SITE_URL ? ` (SITE_URL ${process.env.SITE_URL})` : ' (no SITE_URL)'}`);
  for (const line of summary) console.log(`  ${line}`);
  if (problems.length > 0) {
    console.error(`\n${problems.length} problems:`);
    for (const problem of problems.slice(0, 60)) console.error(`  ${problem}`);
    if (problems.length > 60) console.error(`  … and ${problems.length - 60} more`);
    process.exit(1);
  }
  console.log('agent view: ok');
}
