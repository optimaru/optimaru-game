// The download of Python: once per page, counted in the files' own bytes, whole or not at all. And the integration that
// serves the files (integrations/pyodide.mjs), in development and in a build.
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import pyodide from '../../../integrations/pyodide.mjs';

const directory = path.join(import.meta.dirname, '../../../node_modules/pyodide');
const names = ['pyodide.asm.mjs', 'pyodide.asm.wasm', 'pyodide.mjs', 'python_stdlib.zip'];

type Hook = (options: Record<string, unknown>) => Promise<void> | void;

/** The integration, set up as Astro does it, and what it tells the page (__PYODIDE__). */
async function integration() {
  const { hooks } = pyodide() as unknown as { hooks: Record<string, Hook> };
  let told = '';
  const updateConfig = ({ vite }: { vite: { define: Record<string, string> } }): void => {
    told = vite.define.__PYODIDE__;
  };
  await hooks['astro:config:setup']({ updateConfig });
  const facts = JSON.parse(told) as { version: string; files: Record<string, number>; info: Record<string, string> };
  return { hooks, facts };
}

describe('the download', () => {
  const sizes = { 'pyodide.mjs': 10, 'pyodide.asm.mjs': 20, 'pyodide.asm.wasm': 900, 'python_stdlib.zip': 70 };
  const fetched: string[] = [];
  let answer: (name: keyof typeof sizes) => Response;

  beforeEach(() => {
    // The module keeps the download: every test gets a fresh one.
    vi.resetModules();
    fetched.length = 0;
    answer = (name) => new Response(new Uint8Array(sizes[name]));
    vi.stubGlobal('__PYODIDE__', { version: '1.2.3', files: sizes, info: { python: '3.14' } });
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url);
      return answer(url.split('/').at(-1) as keyof typeof sizes);
    });
  });
  afterEach(() => void vi.unstubAllGlobals());

  it('fetches the four files from the site itself, once, however many ask', async () => {
    const { pythonFiles } = await import('./python-files.ts');
    const [first, second]: number[][] = [[], []];
    const [a, b] = await Promise.all([
      pythonFiles((share) => first.push(share)),
      pythonFiles((share) => second.push(share)),
    ]);
    expect(a).toBe(b);
    expect(fetched.sort()).toEqual(names.map((name) => `/pyodide/1.2.3/${name}`));
    expect([a.files.wasm, a.files.asm, a.files.loader, a.files.stdlib].map((file) => file.byteLength)).toEqual([
      900, 20, 10, 70,
    ]);
    expect(a.lock).toEqual({ info: { python: '3.14' }, packages: {} });
    for (const shares of [first, second]) {
      expect(shares[0]).toBe(0);
      expect(shares.at(-1)).toBe(1);
      expect(shares).toEqual([...shares].sort((x, y) => x - y));
    }
    const late: number[] = [];
    await pythonFiles((share) => late.push(share));
    expect(late).toEqual([1]);
    expect(fetched).toHaveLength(4);
  });

  it.each<[string, (name: keyof typeof sizes) => Response, RegExp]>([
    ['is not there', () => new Response('Not found', { status: 404 }), /HTTP 404/],
    ['is another one', (name) => new Response(new Uint8Array(sizes[name] - 1)), /did not arrive in full/],
  ])('says so when a file %s, and starts again the next time', async (_, wrong, message) => {
    const { pythonFiles } = await import('./python-files.ts');
    const right = answer;
    answer = (name) => (name === 'pyodide.asm.wasm' ? wrong(name) : right(name));
    await expect(pythonFiles(() => {})).rejects.toThrow(message);
    answer = right;
    await expect(pythonFiles(() => {})).resolves.toMatchObject({ files: {} });
    expect(fetched).toHaveLength(8);
  });

  it('counts bytes as they arrive', async () => {
    const { readAll } = await import('./python-files.ts');
    const pieces = [Uint8Array.of(1, 2), Uint8Array.of(3), Uint8Array.of(4, 5, 6)];
    const body = new ReadableStream({
      start(controller) {
        for (const piece of pieces) controller.enqueue(piece);
        controller.close();
      },
    });
    const counts: number[] = [];
    const all = await readAll(new Response(body), (count) => counts.push(count));
    expect(counts).toEqual([2, 1, 3]);
    expect([...new Uint8Array(all)]).toEqual([1, 2, 3, 4, 5, 6]);
    expect((await readAll(new Response(null), () => {})).byteLength).toBe(0);
  });
});

describe('the integration', () => {
  it('tells the page the version, the sizes and the identity of the Python in package-lock.json', async () => {
    const { facts } = await integration();
    const lock = JSON.parse(await readFile(path.join(directory, '../../package-lock.json'), 'utf8'));
    expect(facts.version).toBe(lock.packages['node_modules/pyodide'].version);
    expect(Object.keys(facts.files).sort()).toEqual(names);
    for (const name of names) expect(facts.files[name]).toBe((await stat(path.join(directory, name))).size);
    expect(facts.info).toMatchObject({ arch: 'wasm32', python: expect.stringMatching(/^3\.\d+\.\d+/) });
  });

  it('ships the version whose licenses THIRD-PARTY-LICENSES gives', async () => {
    const { facts } = await integration();
    const text = await readFile(path.join(directory, '../../THIRD-PARTY-LICENSES'), 'utf8');
    expect(text).toContain(`pyodide (npm), ${facts.version}\n`);
    expect(text).toContain(`/pyodide/${facts.version}/`);
    expect(text).toContain(`Python-${facts.info.python}.tgz`);
    for (const name of names) expect(text).toContain(name);
  });

  it('serves the four files in development, below the base path, and nothing else', async () => {
    const { hooks, facts } = await integration();
    for (const base of ['/', '/sub', '/sub/']) {
      let handle: (...request: unknown[]) => void = () => {};
      const middlewares = { use: (middleware: typeof handle) => (handle = middleware) };
      await hooks['astro:server:setup']({ server: { config: { base }, middlewares } });
      const server = createServer((request, response) => {
        handle(request, response, () => response.writeHead(404).end());
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}${base.replace(/\/$/, '')}/pyodide/`;
      try {
        const response = await fetch(`${root}${facts.version}/pyodide.mjs?v=1`);
        expect(response.headers.get('content-type')).toBe('text/javascript');
        expect((await response.arrayBuffer()).byteLength).toBe(facts.files['pyodide.mjs']);
        const wasm = await fetch(`${root}${facts.version}/pyodide.asm.wasm`, { method: 'HEAD' });
        expect(wasm.headers.get('content-type')).toBe('application/wasm');
        for (const other of ['package.json', '..%2Fpackage.json', '../../package.json', 'toString', '']) {
          expect((await fetch(`${root}${facts.version}/${other}`)).status).toBe(404);
        }
        expect((await fetch(`${root}0.0.0/pyodide.mjs`)).status).toBe(404);
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    }
  });

  it('copies the four files into a build, under the version', async () => {
    const { hooks, facts } = await integration();
    const target = await mkdtemp(path.join(tmpdir(), 'pyodide-'));
    try {
      const dir = pathToFileURL(`${target}/`);
      await hooks['astro:build:done']({ dir, logger: { info: () => {} } });
      const copied = path.join(target, 'pyodide', facts.version);
      expect((await readdir(copied)).sort()).toEqual(names);
      for (const name of names) expect((await stat(path.join(copied, name))).size).toBe(facts.files[name]);
    } finally {
      await rm(target, { recursive: true });
    }
  });
});
