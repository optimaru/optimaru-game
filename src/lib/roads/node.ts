// The same road network under Node, for the unit tests.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Roads, RoadsGlue } from './open';
import { openRoads } from './open';

export function readRoads(network: string): Promise<Roads> {
  const url = (name: string): URL => new URL(`../../../public/osrm/${name}`, import.meta.url);
  const read = async (name: string): Promise<ArrayBuffer> =>
    new Uint8Array(await readFile(fileURLToPath(url(name)))).buffer;
  return openRoads({
    glue: import(/* @vite-ignore */ url('osrm.mjs').href) as Promise<RoadsGlue>,
    wasm: read('osrm.wasm'),
    network: read(`${network}.roads`),
  });
}
