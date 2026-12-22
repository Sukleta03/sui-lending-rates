/**
 * The site's one Worker. wrangler.jsonc's assets.run_worker_first sends every /api/* request here
 * before the static assets: /api/report takes a problem report (worker/report.ts) and any other
 * /api path is a JSON 404. Other paths are served from the static assets first, but a request that
 * matches no asset and is not a page navigation (a missing image or script) still invokes this
 * Worker, because the config names a `main`. Those go to env.ASSETS unchanged, which answers with
 * the 404 page; the routing is wrapped so that nothing on that path can throw.
 */
import { REPORT_API_PATH } from '../src/core/data/report.ts';
import { handleReport, type Env } from './report.ts';

const json = (status: number, error: string) => new Response(JSON.stringify({ ok: false, error }), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    let api = false;
    try {
      const { pathname } = new URL(request.url);
      api = pathname === '/api' || pathname.startsWith('/api/');
      if (pathname === REPORT_API_PATH) return await handleReport(request, env);
      if (api) return json(404, 'not_found');
    } catch {
      // A report that failed in an unexpected way answers a plain error; anything else is an asset.
      if (api) return json(500, 'error');
    }
    return env.ASSETS.fetch(request);
  },
};
