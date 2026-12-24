// The road network as a page loads it: OSRM's module and the packed network, from the site itself.
import { asset } from '@/lib/paths';
import type { Roads, RoadsGlue } from './open';
import { openRoads } from './open';

/** The build of the module (osrm/build.mjs): part of its address, so a cache never answers with an older one. */
const builds = import.meta.glob<string>('/public/osrm/osrm.json', { eager: true, import: 'inputHash' });

/** Long enough for a slow line, short enough for a line that hangs. */
const DOWNLOAD_TIMEOUT_MS = 120_000;

async function download(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout?.(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`the server answered ${response.status} for ${response.url}`);
  return response.arrayBuffer();
}

/** `version` is the hash of the network's file: a page never gets one that an earlier version of the site left in a cache. */
export function loadRoads(network: string, version: string): Promise<Roads> {
  const inputHash = builds['/public/osrm/osrm.json'] ?? '';
  const file = (name: string, hash: string): string =>
    new URL(`${asset(`osrm/${name}`)}?v=${hash.slice(0, 12)}`, location.href).href;
  return openRoads({
    glue: import(/* @vite-ignore */ file('osrm.mjs', inputHash)) as Promise<RoadsGlue>,
    wasm: download(file('osrm.wasm', inputHash)),
    network: download(file(`${network}.roads`, version)),
  });
}
