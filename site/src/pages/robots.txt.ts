import type { APIRoute } from 'astro';
import { indexable, robotsTxt } from '../core/data/seo.ts';

/**
 * Crawlers may read every page and are pointed at the sitemap; search, answer and training crawlers
 * are named in groups of their own (core/data/seo.ts). A build without SITE_URL turns them away.
 * The data files stay readable: a crawler that draws the pages needs them (public/_headers keeps
 * them out of the index with X-Robots-Tag instead).
 */
export const GET: APIRoute = ({ site }) =>
  new Response(robotsTxt(indexable() ? site : undefined), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
