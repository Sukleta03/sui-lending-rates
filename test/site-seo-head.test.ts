import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EARN_PAGE } from '../site/src/core/views/earn/copy.ts';
import { breadcrumbs, DESCRIPTION_MAX, organization, SITE_NAME, sitemapXml, TITLE_MOST, withSite } from '../site/src/core/data/seo.ts';

const SITE = new URL('https://example.org');

describe('organization', () => {
  it('names the site with absolute address, logo, contact and profile when the site has an address', () => {
    expect(organization(SITE)).toEqual([
      {
        '@type': 'Organization',
        name: 'Sui APR Compass',
        url: 'https://example.org/',
        logo: 'https://example.org/apple-touch-icon.png',
        email: 'dima.suklieta@gmail.com',
        sameAs: ['https://x.com/suklieta'],
      },
    ]);
  });

  it('is left out of a build without SITE_URL, which has no absolute addresses', () => {
    expect(organization(undefined)).toEqual([]);
  });
});

describe('sitemapXml', () => {
  it('lists every address once, absolute, with no lastmod, priority or changefreq', () => {
    const xml = sitemapXml(SITE, ['/', '/loops/stable', '/loop/navi-usdc-navi-usdt']);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')).toBe(true);
    expect([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])).toEqual(['https://example.org/', 'https://example.org/loops/stable', 'https://example.org/loop/navi-usdc-navi-usdt']);
    expect(xml).not.toMatch(/lastmod|priority|changefreq/);
  });

  it('is an empty urlset when nothing is indexable', () => {
    expect(sitemapXml(undefined, [])).toBe('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n\n</urlset>\n');
  });
});

describe('breadcrumbs', () => {
  it('carries absolute items only when the site has an address', () => {
    const steps = [{ name: 'Loops', path: '/' }, { name: 'Stablecoins', path: '/loops/stable' }];
    expect(breadcrumbs(SITE, steps)).toEqual({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Loops', item: 'https://example.org/' },
        { '@type': 'ListItem', position: 2, name: 'Stablecoins', item: 'https://example.org/loops/stable' },
      ],
    });
    expect(JSON.stringify(breadcrumbs(undefined, steps))).not.toContain('"item":');
  });
});

describe('meta descriptions', () => {
  it('keeps the home page description short enough to show whole', async () => {
    // Loaded by a computed path: a static import would pull the page views (DOM code) into the
    // collector's type check, which has no DOM types.
    const home = '../site/src/core/views/home/copy.ts';
    const { HOME_DESCRIPTION } = (await import(home)) as { HOME_DESCRIPTION: string };
    expect(HOME_DESCRIPTION.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    expect(EARN_PAGE.description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
  });

  it('keeps the vaults page description short enough to show whole', async () => {
    // Loaded by a computed path for the same reason as the home page's.
    const vaults = '../site/src/core/views/vaults.ts';
    const { VAULTS_PAGE } = (await import(vaults)) as { VAULTS_PAGE: { description: string } };
    expect(VAULTS_PAGE.description.length, VAULTS_PAGE.description).toBeLessThanOrEqual(DESCRIPTION_MAX);
  });
});

describe('page titles', () => {
  it('keeps every fixed title within 60 characters, the site name after it only where it fits', async () => {
    // Loaded by computed paths for the same reason as the home page's description.
    const views = '../site/src/core/views/';
    const { HOME_TITLE } = (await import(`${views}home/copy.ts`)) as { HOME_TITLE: string };
    const { EARN_PAGE } = (await import(`${views}earn/copy.ts`)) as { EARN_PAGE: { title: string } };
    const { APPS_LIST_META } = (await import(`${views}apps/copy.ts`)) as { APPS_LIST_META: { title: string } };
    const { VAULTS_PAGE } = (await import(`${views}vaults.ts`)) as { VAULTS_PAGE: { title: string } };
    const { ABOUT_PAGE } = (await import(`${views}about.ts`)) as { ABOUT_PAGE: { title: string } };
    const { NOT_FOUND_TITLE } = (await import(`${views}not-found.ts`)) as { NOT_FOUND_TITLE: string };
    const { OLD_ADDRESS_TITLE } = (await import(`${views}loop/copy.ts`)) as { OLD_ADDRESS_TITLE: string };
    const { GROUPS } = (await import('../site/src/core/data/strategy.ts')) as { GROUPS: Array<{ id: string }> };
    const { groupPageView } = (await import(`${views}loop-table.ts`)) as { groupPageView: (id: string, rates: unknown) => { title: string } };
    const rates = JSON.parse(readFileSync(new URL('../site/public/rates.json', import.meta.url), 'utf8')) as unknown;

    const titles = [HOME_TITLE, EARN_PAGE.title, APPS_LIST_META.title, VAULTS_PAGE.title, ABOUT_PAGE.title, NOT_FOUND_TITLE, OLD_ADDRESS_TITLE, ...GROUPS.map((group) => groupPageView(group.id, rates).title)];
    expect(TITLE_MOST).toBe(60);
    for (const title of titles) {
      expect(title.length, title).toBeLessThanOrEqual(TITLE_MOST);
      expect(title, title).not.toMatch(/\d/);
    }
    expect(titles.filter((title) => title.includes(SITE_NAME)).length).toBeGreaterThan(0);
    expect(EARN_PAGE.title).toBe('Sui lending rates: deposit yields compared | Sui APR Compass');
    expect(HOME_TITLE).toBe('Sui lending rates and looping yields, compared');
    expect(ABOUT_PAGE.title).toBe('About Sui APR Compass: sources, method and data');
    expect(withSite('Not found')).toBe('Not found | Sui APR Compass');
    expect(withSite('x'.repeat(42))).toBe(`${'x'.repeat(42)} | Sui APR Compass`);
    expect(withSite('x'.repeat(43))).toBe('x'.repeat(43));
  });
});

describe('public/_headers', () => {
  const headers = readFileSync(new URL('../site/public/_headers', import.meta.url), 'utf8');
  /** The header lines under one path rule. */
  const rule = (path: string) => headers.split(/\r?\n\r?\n/).find((block) => block.split(/\r?\n/).some((line) => line === path)) ?? '';

  it('caches the hashed build files for a year', () => {
    expect(rule('/_astro/*')).toContain('  Cache-Control: public, max-age=31536000, immutable');
  });

  it('keeps the data files out of the index and caches them briefly', () => {
    expect(rule('/*.json')).toContain('  X-Robots-Tag: noindex');
    expect(rule('/*.json')).toMatch(/ {2}Cache-Control: public, max-age=\d{1,3}\b/);
  });
});
