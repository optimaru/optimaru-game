# The roads of Gangnam Run

Gangnam Run uses [OSRM](https://github.com/Project-OSRM/osrm-backend) to estimate driving times and draw routes between stops. The WebAssembly build runs in the browser using a local map of Gangnam.

| File | What it is | Bytes | With gzip |
| --- | --- | --- | --- |
| `public/osrm/osrm.wasm` | the query side of OSRM 26.10.0 | 870,284 | 333,578 |
| `public/osrm/osrm.mjs` | the loader Emscripten writes for it | 45,494 | |
| `public/osrm/osrm.json` | what the two were built from | | |
| `public/osrm/gangnam.roads` | the road network, packed and compressed | 3,605,415 | (is one) |
| `src/games/gangnam-run/map.json` | 92 places, and the shapes the board draws under the loop | | |
| `src/lib/roads/native.json` | what OSRM answers natively, for the tests | | |

The files are committed, so the site builds without a compiler, Python or an extract. Opening Gangnam Run downloads the module and the network, about 4 MB. That is why the game has `download: true` in the catalog and is not on the home page.

## What the answers mean

- **The car arrives on the right side of the road.** Every question uses OSRM's `approaches=curb`, so reversing a drive can change its time. Of all ordered pairs of 150 random places in Gangnam, 42% took over a minute more or less than the way back.
- **Time, not distance.** The board counts whole seconds, rounded once in `city.ts`. Player and engine use the same table.
- **No traffic.** OSRM's car profile knows road classes, speed limits, turns and restrictions, but no jams and little about traffic lights. A real drive takes longer, and the page says so.
- **The same everywhere.** The module gives the answers of native OSRM 26.10.0 to the last digit (`src/lib/roads/roads.test.ts`).

## The module

`osrm/build.mjs` downloads the sources that `osrm/osrm.json` pins by hash (OSRM, the headers of Boost and of FlatBuffers) into `.cache/osrm-build`, compiles the OSRM files listed there with the wrapper `osrm/src/osrm.cpp`, and writes `public/osrm/`.

```sh
npm run osrm:build                # needs the Emscripten version in osrm/osrm.json
node osrm/build.mjs --check       # whether the committed files belong to the sources; part of npm test too
```

Only the query side of OSRM is compiled. The browser has no files, no shared memory and here no threads, so `osrm/shim/` replaces the headers that need them. The build also edits one line of an OSRM header, which checks that an index is a file on disk; it stops when that line is no longer there.

`src/lib/roads/open.ts` is the interface: `table`, `route` and `nearest`, with places in millionths of a degree. `browser.ts` and `node.ts` bring the files. The calls take milliseconds (a table of 150 places 57 ms under Node), so they run on the page's own thread.

## The map

`osrm/map.py` makes the network, the places and the shapes from an OpenStreetMap extract of South Korea (a `.osm.pbf` file; the one used is of 2026-12-23):

```sh
uv run osrm/map.py south-korea.osm.pbf
```

1. **Cut** the roads of a box somewhat larger than the board, with their turn restrictions, and the river, parks and public places.
2. **Prepare** the network with OSRM's own `osrm-extract` and `osrm-contract` and its car profile, on one thread. The same extract gives the same bytes.
3. **Pack** the parts a table and a route need into one file: a text head (`osrm-play 1 26.10.0`, then a line `name entries bytes offset` per block, then an empty line) and the blocks at offsets that are multiples of 64. The file is compressed in place, because hosts choose what to compress by the ending of the name.
4. **Places and shapes.** Stations, schools, libraries, post offices, police and fire stations, parks and district offices of Gangnam-gu with a Korean and an English name; no shops or firms. Water, green and roads are simplified for a board of 1000 units.
5. **Native answers** of OSRM on the computer that made the map, for the tests.

**A new map changes every past board of the game.** Put these into one change: the network, `map.json`, `native.json`, the pinned boards in `src/games/gangnam-run/model.test.ts` and the date in [NOTICE](../NOTICE). A network of another OSRM version is refused when it is opened.

## Licences

OSRM is under the BSD 2-Clause License. The map is OpenStreetMap data under the Open Database License 1.0, and so is everything made from it: the three data files are not under this repository's Apache License. The board and the picture a player shares carry "© OpenStreetMap contributors", and that has to stay. The rest is in [NOTICE](../NOTICE) and [THIRD-PARTY-LICENSES](../THIRD-PARTY-LICENSES).
