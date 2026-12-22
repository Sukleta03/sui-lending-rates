import react from '@astrojs/react';
import { defineConfig } from 'astro/config';

// A static site: the collector writes rates.json, history.json and protocols.json into public/ and the pages refetch them.
// SITE_URL is the site's real address; builds without it are marked noindex (src/core/data/seo.ts).
const PORT = 4321;

export default defineConfig({
  site: process.env.SITE_URL || `http://localhost:${PORT}`,
  trailingSlash: 'never',
  build: { format: 'file' },
  integrations: [react()],
  devToolbar: { enabled: false },
  // Pages are small static files: fetch the next one while the pointer rests on its link.
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  server: { port: PORT, host: '127.0.0.1' },
  // The loop arithmetic and the data file's types are the collector's own, in /src one folder up.
  vite: { server: { fs: { allow: ['..'] } } },
});
