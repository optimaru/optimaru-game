// OSRM in the page: a road network that answers how long a drive takes and which streets it follows. The module is
// OSRM's own code compiled to WebAssembly (osrm/), the network one packed file beside it. docs/road-map.md explains both.
// browser.ts and node.ts bring the files; everything after that is here.

/** Places as longitude, latitude, longitude, ... in millionths of a degree. */
export type Places = Int32Array;

export interface Drive {
  seconds: number;
  metres: number;
  /** The way along the road: longitude, latitude per point, in degrees. */
  line: Float64Array;
}

export interface Roads {
  /**
   * Seconds from every place to every place, row by row; -1 where there is no way. With `curb` a car leaves and arrives
   * on the side of the road that the place is on, so a drive may have to go around the block.
   */
  table(places: Places, curb: boolean): Float64Array;
  /** The quickest way through the places in their order. Null where there is none. */
  route(places: Places, curb: boolean): Drive | null;
  /** Per place where on the road a car stops for it: longitude, latitude in degrees, and how many metres away that is. */
  nearest(places: Places, curb: boolean): Float64Array;
}

/** What `import('.../osrm.mjs')` gives. */
export interface RoadsGlue {
  default(options: { wasmBinary: ArrayBuffer }): Promise<{ Roads: new (packed: Uint8Array) => Roads }>;
}

/** The first two bytes of a gzip file. A host that sent the file as compressed content has unpacked it already. */
const isPacked = (bytes: Uint8Array): boolean => bytes[0] === 0x1f && bytes[1] === 0x8b;

async function unpack(file: ArrayBuffer): Promise<Uint8Array> {
  const bytes = new Uint8Array(file);
  if (!isPacked(bytes)) return bytes;
  const stream = new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function openRoads(files: {
  glue: Promise<RoadsGlue>;
  wasm: Promise<ArrayBuffer>;
  network: Promise<ArrayBuffer>;
}): Promise<Roads> {
  const [module, network] = await Promise.all([
    Promise.all([files.glue, files.wasm]).then(([glue, wasmBinary]) => glue.default({ wasmBinary })),
    files.network.then(unpack),
  ]);
  return new module.Roads(network);
}
