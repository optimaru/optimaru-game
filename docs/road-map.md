# The roads of Gangnam Run

Gangnam Run asks two things of a road network: how long the drive from one place to another takes, and which streets it follows. Both answers come from [OSRM](https://github.com/Project-OSRM/osrm-backend), an open-source route planner, compiled to WebAssembly and running in the page on a map of Gangnam. No server is asked.

| File | What it is | Bytes | With gzip |
| --- | --- | --- | --- |
| `public/osrm/osrm.wasm` | the query side of OSRM 26.10.0 | 870,284 | 333,578 |
| `public/osrm/osrm.mjs` | the loader Emscripten writes for it | 45,494 | |
| `public/osrm/osrm.json` | what the two were built from | | |
| `public/osrm/gangnam.roads` | the road network, packed and compressed | 3,605,415 | (is one) |
| `src/games/gangnam-run/map.json` | 92 places, and the shapes the board draws under the loop | | |
| `src/lib/roads/native.json` | what OSRM answers natively, for the tests | | |

They are committed, so the site builds without a compiler, without Python and without a map. A visitor downloads the first two and the network when Gangnam Run is opened, about 4 MB, and at no other time. That is why the game has `download: true` in the catalog: the home page, which opens a board unasked, leaves it out.

## What the answers mean

- **The car arrives on the right side of the road.** Every question is asked with OSRM's `approaches=curb`: the car leaves and arrives with the place on its right. A place across a wide road can be a drive around the block. Of all ordered pairs of 150 random places in Gangnam, 42% took over a minute more or less than the way back.
- **Time, not distance.** The board counts whole seconds, rounded once in `city.ts`. Player and engine are measured with that one table.
- **No traffic.** OSRM's own car profile knows the class of a road, its speed limit, its turns and its restrictions. It knows no jams and allows little for traffic lights, so a real drive takes longer. The page says so.
- **The same everywhere.** The module gives the answers of native OSRM 26.10.0 to the last digit: `src/lib/roads/roads.test.ts` compares every pair of the 92 places, with and without the curb, and some of the ways, point by point.

## The module

`osrm/build.mjs` downloads the sources that `osrm/osrm.json` pins by hash (OSRM, the headers of Boost and of FlatBuffers) into `.cache/osrm-build`, compiles the OSRM files listed there with the wrapper `osrm/src/osrm.cpp`, and writes `public/osrm/`.

```sh
npm run osrm:build                # needs the Emscripten version in osrm/osrm.json
node osrm/build.mjs --check       # whether the committed files belong to the sources; part of npm test too
```

Only what answers a question is compiled. Everything that turns a map into a network (extracting, contracting) stays on the computer that makes the map. The browser has no files, no shared memory and, on this site, no threads, so `osrm/shim/` has stand-ins for the headers that need them: loops that run one after the other, and a mapped file that is a piece of memory. One header of OSRM is edited during the build, because it checks that an index is a file on a disk; the edit is a constant in `build.mjs`, and the build stops when the line is not there any more.

`src/lib/roads/open.ts` is the interface: `table`, `route` and `nearest`, with places in millionths of a degree. `browser.ts` and `node.ts` bring the files. The wrapper's calls take milliseconds (a table of 150 places 57 ms under Node), so they run on the page's own thread, once, when the game opens.

## The map

`osrm/map.py` makes the network, the places and the shapes from an OpenStreetMap extract of South Korea (a `.osm.pbf` file; the one used is of 2026-12-23):

```sh
uv run osrm/map.py south-korea.osm.pbf
```

1. **Cut.** The roads of a box somewhat larger than the board, so that a way that is quicker around the outside is found, with the turn restrictions on them, and the river, the parks and the public places.
2. **Prepare.** OSRM's own `osrm-extract` and `osrm-contract` with its own car profile, on one thread. A second run on the same extract gives the same bytes.
3. **Pack.** OSRM keeps its data in memory just as it lies in its files. The parts a table and a route need go into one file: a head of text, `osrm-play 1 26.10.0` and then `name entries bytes offset` a line, an empty line, and the blocks at offsets that are multiples of 64. The file is compressed in place, because hosts compress by the ending of a name. The page unpacks it.
4. **Places and shapes.** Subway stations, schools, libraries, post offices, police and fire stations, parks and district offices of Gangnam-gu that have a name in Korean and in English; no shops and no firms. Water, green and roads are simplified for a board of 1000 units.
5. **Native answers.** What OSRM says on the computer that made the map, for the tests.

A new map is a new game: other roads give other times, so every board of the past changes with it. The network, `map.json`, `native.json` and the pinned boards in `src/games/gangnam-run/model.test.ts` go into one change, and so does the date in [NOTICE](../NOTICE). The network and the module belong together: a network of another OSRM version is refused when it is opened.

## Licences

OSRM is under the BSD 2-Clause License. The map is OpenStreetMap data under the Open Database License 1.0, and so is everything made from it: the three data files are not under this repository's Apache License. The board and the picture a player shares carry "© OpenStreetMap contributors", and that has to stay. The rest is in [NOTICE](../NOTICE) and [THIRD-PARTY-LICENSES](../THIRD-PARTY-LICENSES).
