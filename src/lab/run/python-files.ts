// The download of Python: the four files of Pyodide the runner needs, fetched from the site itself.
//
// integrations/pyodide.mjs serves them under pyodide/<version>/ (from node_modules in development, copied into the
// build otherwise) and tells this file their version and sizes at build time.
import { asset } from '@/lib/paths';

/** Set by integrations/pyodide.mjs: the package's version, the sizes of its files and its Python's identity. */
declare const __PYODIDE__: {
  version: string;
  files: Record<string, number>;
  info: Record<string, string>;
};

/** What the supervisor gets: the bytes, and the part of the package index that names this Python. */
export interface PythonFiles {
  files: Record<'wasm' | 'asm' | 'loader' | 'stdlib', ArrayBuffer>;
  lock: { info: Record<string, string>; packages: Record<string, never> };
}

const NAMES = {
  wasm: 'pyodide.asm.wasm',
  asm: 'pyodide.asm.mjs',
  loader: 'pyodide.mjs',
  stdlib: 'python_stdlib.zip',
} as const;

/** The address of one of the files. */
export function pythonFileUrl(name: string): string {
  return asset(`pyodide/${__PYODIDE__.version}/${name}`);
}

/** The bytes of a response, telling how many arrived with every piece. */
export async function readAll(response: Response, onBytes: (count: number) => void): Promise<ArrayBuffer> {
  if (response.body === null) {
    const buffer = await response.arrayBuffer();
    onBytes(buffer.byteLength);
    return buffer;
  }
  const pieces: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    pieces.push(value);
    size += value.byteLength;
    onBytes(value.byteLength);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const piece of pieces) {
    all.set(piece, at);
    at += piece.byteLength;
  }
  return all.buffer;
}

/** Downloads the files. `onProgress` gets the share that has arrived, 0 to 1. */
export async function fetchPython(onProgress: (progress: number) => void): Promise<PythonFiles> {
  // Counted in the files' own bytes: a compressed response states another length, which is why the sizes come
  // with the build.
  const sizes = __PYODIDE__.files;
  const total = Object.values(NAMES).reduce((sum, name) => sum + sizes[name], 0);
  let arrived = 0;
  const get = async (name: string): Promise<ArrayBuffer> => {
    const response = await fetch(pythonFileUrl(name));
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    const bytes = await readAll(response, (count) => {
      arrived += count;
      onProgress(Math.min(1, arrived / total));
    });
    if (bytes.byteLength !== sizes[name]) throw new Error(`${name} did not arrive in full`);
    return bytes;
  };
  const [wasm, asm, loader, stdlib] = await Promise.all([
    get(NAMES.wasm),
    get(NAMES.asm),
    get(NAMES.loader),
    get(NAMES.stdlib),
  ]);
  return { files: { wasm, asm, loader, stdlib }, lock: { info: __PYODIDE__.info, packages: {} } };
}

/** The one download of this page: in progress, or done. */
let shared: { files: Promise<PythonFiles>; progress: number; listeners: Set<(progress: number) => void> } | null = null;

/**
 * Python's files, downloaded once per page and kept in memory: a sandbox that had to be removed is filled again
 * without the network. A failed download is forgotten, so the next call tries again.
 */
export function pythonFiles(onProgress: (progress: number) => void): Promise<PythonFiles> {
  if (shared === null) {
    const mine = {
      files: Promise.resolve() as unknown as Promise<PythonFiles>,
      progress: 0,
      listeners: new Set<(progress: number) => void>(),
    };
    mine.files = fetchPython((progress) => {
      mine.progress = progress;
      for (const listener of mine.listeners) listener(progress);
    });
    mine.files.then(
      () => mine.listeners.clear(),
      () => {
        if (shared === mine) shared = null;
      }
    );
    shared = mine;
  }
  shared.listeners.add(onProgress);
  onProgress(shared.progress);
  return shared.files;
}
