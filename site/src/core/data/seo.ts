/** What search engines and crawlers are told: the site's names and addresses, head tags, structured data, sitemap and robots.txt. */

import { stampIso } from './format.ts';

/**
 * What search engines may index. The site is indexable only when built with its real address in
 * SITE_URL (see astro.config.mjs); a build without it marks every page noindex and its robots.txt
 * turns crawlers away, so a test build can never be indexed under a wrong host.
 */
export function indexable(): boolean {
  return Boolean(process.env.SITE_URL);
}

/**
 * The site's name, as pages, their titles and the schema.org data print it. Defined here, with no
 * React, so the collector's side can read it too; chrome.ts passes it on to the pages.
 */
export const SITE_NAME = 'Sui APR Compass';

/** Search results show about this many characters of a title. */
export const TITLE_MOST = 60;

/**
 * A page's title with the site's name after it, "Sui lending rates: deposit yields compared | Sui
 * APR Compass", when the whole fits `TITLE_MOST`; else the title alone, its searched words kept.
 */
export function withSite(title: string): string {
  const full = `${title} | ${SITE_NAME}`;
  return full.length <= TITLE_MOST ? full : title;
}

/** The longest meta description a results page shows whole; longer ones are cut mid-sentence. */
export const DESCRIPTION_MAX = 155;

/**
 * The publisher's public address for readers: shown on /about, /privacy and /terms and named in the
 * Organization data, each only while it is set.
 */
export const SITE_CONTACT_EMAIL = 'dima.suklieta@gmail.com';

/** The publisher's profile on X: linked from /about and named in the Organization data (sameAs). */
export const SITE_X = { handle: '@suklieta', url: 'https://x.com/suklieta' } as const;

/** Where the code is published: linked from the footer. */
export const SOURCE_URL = 'https://github.com/Sukleta03/sui-lending-rates';

/** The licence of the data files and of the figures the site computes. */
export const DATA_LICENCE = { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' } as const;

/** How the numbers are made: sources, method, data files and their licence. */
export const ABOUT_PATH = '/about';

/** The privacy policy (its cookies section is /privacy#cookies) and the terms of use. */
export const PRIVACY_PATH = '/privacy';
export const TERMS_PATH = '/terms';

/**
 * The legal pages and the day each was last changed (UTC midnight). A legal page is dated by that
 * day, not by a reading of the rates: it is the page's "Last updated", its WebPage dateModified and
 * its sitemap lastmod. Change the day in the same commit that changes the page's words.
 */
export const LEGAL_UPDATED_MS: Readonly<Record<string, number>> = {
  [PRIVACY_PATH]: Date.UTC(2026, 11, 15),
  [TERMS_PATH]: Date.UTC(2026, 11, 22),
};

/** Whether a path is a legal page (privacy policy or terms of use). */
export function isLegalPage(path: string): boolean {
  return Object.hasOwn(LEGAL_UPDATED_MS, path);
}

/** The data files a page is drawn from, in the order the footer and /about list them. */
export const DATA_FILES = ['/rates.json', '/history.json', '/protocols.json'] as const;

/** A breadcrumb trail as schema.org data: each step a name and a path on the site. */
export function breadcrumbs(site: URL | undefined, steps: Array<{ name: string; path: string }>): object {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: steps.map((step, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: step.name,
      ...(site ? { item: new URL(step.path, site).href } : {}),
    })),
  };
}

/**
 * The site's publisher as schema.org data: name, address, logo (the 180 px icon) and, once set, the
 * contact address and its profiles elsewhere (sameAs). Its addresses must be absolute, so without
 * the site's address (no SITE_URL) there is none: an empty list.
 */
export function organization(site: URL | undefined, email: string = SITE_CONTACT_EMAIL, sameAs: readonly string[] = [SITE_X.url]): object[] {
  if (!site) return [];
  return [
    {
      '@type': 'Organization',
      name: SITE_NAME,
      url: new URL('/', site).href,
      logo: new URL('/apple-touch-icon.png', site).href,
      ...(email ? { email } : {}),
      ...(sameAs.length > 0 ? { sameAs: [...sameAs] } : {}),
    },
  ];
}

/** The data files with how often each changes, as the footer, /about and llms.txt say it. */
export const DATA_CADENCE: Record<(typeof DATA_FILES)[number], string> = {
  '/rates.json': 'every 5 minutes',
  '/history.json': 'once a day',
  '/protocols.json': 'once a day',
};

/**
 * Whether a page prints the apps' profiles (protocols.json, read once a day) rather than the
 * rates: /apps and /apps/<id> say "as of" the profiles' read, so their dates are that time.
 */
export function isProfilesPage(path: string): boolean {
  return path === '/apps' || path.startsWith('/apps/');
}

/**
 * An indexable page as schema.org data. `dateModified` is the time of the figures it prints (the
 * rates it was built from; on the app pages the profiles' read): the same time as its "as of".
 */
export function webPage(url: string, name: string, description: string, updatedAtMs: number): object {
  return { '@type': 'WebPage', url, name, description, dateModified: stampIso(updatedAtMs), isPartOf: { '@type': 'WebSite', name: SITE_NAME } };
}

/**
 * sitemap.xml for these addresses. `lastmodMs` is the time of the figures each page prints, the
 * same as its WebPage dateModified: one time for all, or a time per path (the app pages print the
 * profiles' read, the rest the rates the build used).
 */
export function sitemapXml(site: URL | undefined, paths: string[], lastmodMs?: number | ((path: string) => number)): string {
  const lastmod = (path: string) =>
    lastmodMs === undefined ? '' : `<lastmod>${stampIso(typeof lastmodMs === 'number' ? lastmodMs : lastmodMs(path))}</lastmod>`;
  const urls = paths.map((path) => `  <url><loc>${new URL(path, site).href}</loc>${lastmod(path)}</url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

/**
 * robots.txt. With the site's address: every crawler may read every page and data file, the
 * search, answer, user-fetch and training crawlers named in their own groups so the intent is
 * visible and a training opt-out is a one-line change (a crawler that finds its own group ignores
 * the * group). Without it: every crawler is turned away.
 *
 * No Content-Signal line: no crawler is known to honour it. Never disallow Googlebot or Bingbot.
 */
export function robotsTxt(site: URL | undefined): string {
  if (!site) return ['User-agent: *', 'Disallow: /', ''].join('\n');
  return [
    `# ${SITE_NAME}: lending rates on Sui. Every page and data file may be read.`,
    '',
    '# Search and answer engines',
    'User-agent: Googlebot',
    'User-agent: Bingbot',
    'User-agent: OAI-SearchBot',
    'User-agent: Claude-SearchBot',
    'User-agent: PerplexityBot',
    'User-agent: Applebot',
    'User-agent: DuckDuckBot',
    'User-agent: Amzn-SearchBot',
    'Allow: /',
    '',
    '# Pages a person asked an assistant to open (most of these do not read robots.txt; listed to state intent)',
    'User-agent: ChatGPT-User',
    'User-agent: Claude-User',
    'User-agent: Perplexity-User',
    'Allow: /',
    '',
    '# Model training: allowed',
    'User-agent: GPTBot',
    'User-agent: ClaudeBot',
    'User-agent: Google-Extended',
    'User-agent: Applebot-Extended',
    'User-agent: CCBot',
    'User-agent: meta-externalagent',
    'User-agent: Amazonbot',
    'Allow: /',
    '',
    'User-agent: *',
    'Allow: /',
    '',
    `Sitemap: ${new URL('/sitemap.xml', site).href}`,
    '',
  ].join('\n');
}
