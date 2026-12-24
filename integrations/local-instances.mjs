// Keeps the XTW instance files out of a build.
//
// Their publisher gives no licence to redistribute them, so the site never ships them: a visitor opens files of their
// own. scripts/fetch-xtw.mjs puts them into public/instances/ (git-ignored) for work on this computer, and Astro copies
// everything in public/ into a build, so the copy is removed again. KEEP_LOCAL_INSTANCES=1 leaves it in, for a build
// that is only looked at on this computer.
import { rm } from 'node:fs/promises';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

export default function localInstances() {
  return {
    name: 'local-instances',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        if (process.env.KEEP_LOCAL_INSTANCES === '1') {
          logger.warn('KEEP_LOCAL_INSTANCES: this build holds instance files that must not be published');
          return;
        }
        await rm(fileURLToPath(new URL('instances/', dir)), { recursive: true, force: true });
      },
    },
  };
}
