// Serves Python for the Lab: the files of the pyodide package that its code runner downloads (src/lab/run/).
//
// They are 13 MB and belong to a package of package-lock.json, so they are not committed and no CDN is used: in
// development they are read from node_modules, and a build copies them to <outDir>/pyodide/<version>/. The version is
// in the address, so a host may cache them for good. The page learns the version and the sizes at build time.
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';

/** What the runner needs of the package, with the type a host would give it. */
const FILES = {
  'pyodide.mjs': 'text/javascript',
  'pyodide.asm.mjs': 'text/javascript',
  'pyodide.asm.wasm': 'application/wasm',
  'python_stdlib.zip': 'application/zip',
};

export default function pyodide() {
  const directory = path.dirname(createRequire(import.meta.url).resolve('pyodide/package.json'));
  let version = '';

  return {
    name: 'pyodide',
    hooks: {
      'astro:config:setup': async ({ updateConfig }) => {
        const read = async (name) => JSON.parse(await readFile(path.join(directory, name), 'utf8'));
        version = (await read('package.json')).version;
        const { info } = await read('pyodide-lock.json');
        const files = {};
        for (const name of Object.keys(FILES)) files[name] = (await stat(path.join(directory, name))).size;
        updateConfig({ vite: { define: { __PYODIDE__: JSON.stringify({ version, files, info }) } } });
      },

      'astro:server:setup': ({ server }) => {
        const { base } = server.config;
        const root = `${base.endsWith('/') ? base : `${base}/`}pyodide/${version}/`;
        server.middlewares.use((request, response, next) => {
          const { pathname } = new URL(request.url ?? '/', 'http://localhost');
          const name = pathname.startsWith(root) ? pathname.slice(root.length) : '';
          if (!Object.hasOwn(FILES, name)) return next();
          response.setHeader('Content-Type', FILES[name]);
          response.setHeader('Cache-Control', 'public, max-age=3600');
          createReadStream(path.join(directory, name)).on('error', next).pipe(response);
        });
      },

      'astro:build:done': async ({ dir, logger }) => {
        const target = path.join(fileURLToPath(dir), 'pyodide', version);
        await mkdir(target, { recursive: true });
        await Promise.all(
          Object.keys(FILES).map((name) => copyFile(path.join(directory, name), path.join(target, name)))
        );
        logger.info(`copied ${Object.keys(FILES).length} files to /pyodide/${version}/`);
      },
    },
  };
}
