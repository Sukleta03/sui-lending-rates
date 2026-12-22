import type { APIRoute } from 'astro';
import { buildTimeProfiles, buildTimeRates } from '../core/data/build.ts';
import { indexable } from '../core/data/seo.ts';
import { llmsTxt } from '../core/views/about.ts';

/**
 * /llms.txt: a short map of the site and its data files for agents, with each app's rating
 * (core/views/about.ts). Only in a
 * build with SITE_URL, like the sitemap; without it the address does not exist (no file is written).
 */
export const GET: APIRoute = ({ site }) => {
  if (!indexable() || !site) return new Response(null, { status: 404 });
  return new Response(llmsTxt(site, buildTimeRates(), buildTimeProfiles()), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
