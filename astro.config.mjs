import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import localInstances from './integrations/local-instances.mjs';
import pyodide from './integrations/pyodide.mjs';

// Static build: dist/ is the whole site and any static host can serve it. Nothing runs on a server: the games
// and the optimaru engine (WebAssembly, public/engine/) run in the visitor's browser.
// Pages come out as /<lang>/<page>/index.html. SITE_BASE moves the site under a sub-path (for example a project
// page on a shared host); every internal link and asset URL goes through src/lib/paths.ts, which reads it.
const root = (process.env.SITE_BASE || '').replace(/\/$/, '');
// Pages nobody should find through a search: "/" only redirects to the visitor's language, and the two check pages
// are for the tests and for trying the site on a new device.
const unlisted = ['', '/engine-check', '/code-check'].map((page) => root + page);

export default defineConfig({
  site: process.env.SITE_URL || 'https://play.optimaru.com',
  base: process.env.SITE_BASE || '/',
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [
    react(),
    pyodide(),
    localInstances(),
    sitemap({
      filter: (page) => !unlisted.includes(new URL(page).pathname.replace(/\/$/, '')),
      i18n: { defaultLocale: 'en', locales: { en: 'en', ko: 'ko' } },
    }),
  ],
  // Matches astroCompressHTML in .prettierrc.
  compressHTML: true,
  vite: {
    // The engine is loaded at run time from public/engine/ by URL, never bundled.
    worker: { format: 'es' },
    // Two dev servers on one checkout (two people, or two agents) each take their own dependency cache.
    cacheDir: process.env.VITE_CACHE_DIR || 'node_modules/.vite',
    // Builds and scratch copies of the site must not reload the pages of a running dev server.
    server: { watch: { ignored: ['**/.cache/**', '**/dist/**'] } },
  },
});
