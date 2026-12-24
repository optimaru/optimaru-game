// The engine as the site uses it. `getEngine()` is the one way in for pages and games; tests pass their own
// `Engine` (src/lib/engine/node.ts runs the real modules under Node). docs/engine.md is the guide.
import { asset } from '@/lib/paths';
import type { ModuleFiles } from './client';
import { createClientEngine } from './client';
import type { Engine, EngineModuleId } from './types';
import type { FromWorker } from './worker';

export * from './types';

/**
 * The build of every module there is, by its description's path: the hash of all that went into it
 * (engine/build.mjs). It is part of the module's URLs, so a page never gets a file that an earlier version of
 * the site left in a cache.
 */
const builds = import.meta.glob<string>('/public/engine/*.json', { eager: true, import: 'inputHash' });

/** Long enough for a slow line, short enough for a line that hangs. */
const DOWNLOAD_TIMEOUT_MS = 90_000;

async function compile(url: string): Promise<WebAssembly.Module> {
  if (typeof WebAssembly === 'undefined') throw new Error('this browser does not run WebAssembly');
  const response = await fetch(url, { signal: AbortSignal.timeout?.(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`the server answered ${response.status} for ${response.url}`);
  // The streaming compiler insists on the proper type, which not every static host sends.
  if (response.headers.get('content-type')?.startsWith('application/wasm')) {
    return WebAssembly.compileStreaming(response);
  }
  return WebAssembly.compile(await response.arrayBuffer());
}

function fetchModule(module: EngineModuleId, attempt: number): ModuleFiles {
  const build = builds[`/public/engine/${module}.json`];
  if (!build) throw new Error('this site has no such module');
  let version = `v=${build.slice(0, 12)}`;
  if (attempt > 0) version += `&retry=${Date.now().toString(36)}`; // an address no cache has seen
  // Absolute: the worker has another base URL than the page.
  const file = (suffix: string): string =>
    new URL(`${asset(`engine/${module}.${suffix}`)}?${version}`, location.href).href;
  return { glue: file('mjs'), wasm: compile(file('wasm')) };
}

let engine: Engine | undefined;

/** The page's engine: modules run in Web Workers. One instance per page. */
export function getEngine(): Engine {
  engine ??= createClientEngine({
    startWorker({ message, died }) {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'optimaru engine' });
      worker.onmessage = (event: MessageEvent<FromWorker>) => message(event.data);
      worker.onerror = (event) => died(event.message || 'its script could not be loaded');
      worker.onmessageerror = () => died('it said something that could not be read');
      return { post: (order) => worker.postMessage(order), terminate: () => worker.terminate() };
    },
    fetchModule,
    // One core is left to the page.
    maxWorkers: Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)),
  });
  return engine;
}
