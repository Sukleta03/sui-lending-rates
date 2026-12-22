import type { APIRoute } from 'astro';
import { buildTimeProfiles, buildTimeRates } from '../core/data/build.ts';
import { indexable, isLegalPage, isProfilesPage, LEGAL_UPDATED_MS, sitemapXml } from '../core/data/seo.ts';
import { indexedPaths } from '../core/views/about.ts';

/**
 * The pages search engines are asked to index: every page whose own index flag is set
 * (core/views/about.ts `indexedPaths`), each dated with the time of the figures it prints: the
 * profiles' read for the app pages, the day of its last change for the legal pages, the rates the
 * build used for the rest. Empty without SITE_URL.
 */
export const GET: APIRoute = ({ site }) => {
  const rates = buildTimeRates();
  const profiles = buildTimeProfiles();
  const paths = indexable() ? indexedPaths(rates, profiles) : [];
  const lastmod = (path: string) => (isLegalPage(path) ? LEGAL_UPDATED_MS[path]! : isProfilesPage(path) ? profiles.updatedAtMs : rates.updatedAtMs);
  return new Response(sitemapXml(site, paths, lastmod), { headers: { 'Content-Type': 'application/xml' } });
};
