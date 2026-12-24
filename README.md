# optimaru play

Small optimization games, played against a real solver. You solve a puzzle by hand. The [optimaru](https://github.com/optimaru/optimaru) engine, compiled to WebAssembly, solves the same puzzle in your browser, and the page shows how far apart the two of you are. A page for people who write solvers, the Lab, runs the engine or your own code on public vehicle routing benchmarks.

There is no server behind it. The build is a folder of static files; puzzles, solves, checks and results all happen on the visitor's device.

## The games

| Game | What you do | The problem behind it | Engine module |
| --- | --- | --- | --- |
| Round Trip | Visit every stop and come home on the shortest loop | Travelling salesman problem | `routing` |
| Gangnam Run | The same loop on the real streets of Gangnam, Seoul | Asymmetric travelling salesman problem | `routing` |
| Dispatch | Deliver a day of orders on time with a few couriers | Vehicle routing with time windows | `routing` |
| Pick Sides | Split a group into two teams and keep the rivals apart | Maximum cut | `maxcut` |
| Carry-On | Pack a bag for the most points within its weight limit | Knapsack problem | `knapsack` |
| Load Up | Fill the floor of a truck with the most valuable load | Two-dimensional packing | `loading` |
| Shop Floor | Order the jobs on every machine and finish early | Job shop scheduling | `jobshop` |
| Seat Plan | Give every team a room so that people walk the least | Quadratic assignment problem | `qap` |
| Whole Works | Plan a week of a small paint works, line and trucks together | Integrated production and distribution planning | `works` |

Every game works the same way:

- **A puzzle is its seed.** The day's puzzle is the date, so everyone gets the same one; free play makes a new seed, and the link carries it.
- **Par is optimaru's answer** to exactly that puzzle, computed on the visitor's device while they play. The solve has a fixed seed and a step limit, which makes the answer the same in every browser. It is the engine's answer and not a proven optimum, and the site says so.
- **The first try is blind.** Par stays hidden until there is a complete answer. Then the gap shows, and there is time to close it before the engine's answer is revealed and replayed.
- **Optimize from here.** At any moment the player can ask what comes out when everything they have decided stays and optimaru decides the rest. Once a board is finished, the same question asked of its first few decisions shows where the gap opened.
- **Nothing leaves the browser.** Results and streaks are in local storage. There is no account and no tracking.

## Real roads

Gangnam Run is played on a map. How long a drive takes and which streets it follows comes from [OSRM](https://github.com/Project-OSRM/osrm-backend), an open-source route planner, compiled to WebAssembly like the engine and running in the page on the roads of [OpenStreetMap](https://www.openstreetmap.org/copyright). A car leaves and arrives on the side of the road the place is on, so there and back are different drives. Opening this game downloads about 4 MB. [docs/road-map.md](docs/road-map.md) says how the map is made.

## The Lab

The Lab (`/en/lab/`) takes the routing problem of Dispatch to the size researchers work at: vehicle routing with time windows (VRPTW), up to 1,000 customers. Open an instance of the Solomon, the Gehring & Homberger or the XTW benchmark set, then

- run the optimaru engine on it,
- run a solver of your own, written in JavaScript or Python on the page, in a sandbox in your browser,
- or check a solution file made anywhere else.

Every answer goes through the same checker, in the exact integer arithmetic of the set's rules, and is compared with the best known value in a dated snapshot. The XTW table changes almost daily, so the page links to the live one and never speaks of a record. The site does not ship the XTW files, which come without a licence to pass them on: download the ones you want and drop them on the page.

## Run it

Node 22.22 or later.

```sh
npm ci
npm run dev                 # http://localhost:4321
```

| Command | What it does |
| --- | --- |
| `npm run build` | builds the site into `dist/` |
| `npm run preview` | serves `dist/` |
| `npm run lint`, `npm run format:check`, `npm run check` | ESLint, Prettier, types (`npm run format` fixes the formatting) |
| `npm test` | unit tests on Node, the compiled engine included |
| `npm run test:e2e` | builds the site and plays it in a browser, desktop and phone (`npx playwright install chromium` once) |
| `npm run engine:build` | rebuilds the engine modules; needs Emscripten, see below |
| `npm run osrm:build` | rebuilds the route planner of Gangnam Run; needs Emscripten too |
| `uv run osrm/map.py <extract.osm.pbf>` | makes the map of Gangnam Run again from an OpenStreetMap extract |
| `node scripts/fetch-xtw.mjs` | downloads the XTW instances for the Lab on your own computer; never committed, never in a build |
| `node scripts/update-bks.mjs` | refreshes the snapshot of best known values |
| `node scripts/og-image.mjs` | draws the preview images for shared links again |

## The engine

`public/engine/` holds the engine as seven modules: six are use cases of optimaru, and `works` is a model of this site's own on the engine's generic solver. They are compiled from the release that `engine/engine.json` pins. The files are committed, so the site builds without a C++ compiler. `npm test` fails when they do not match their sources.

Changing a wrapper in `engine/src/` or the pinned release means building them again:

```sh
emsdk install <version> && emsdk activate <version>     # the version in engine/engine.json
npm run engine:build                                    # or: npm run engine:build routing
```

[docs/engine.md](docs/engine.md) says how to call a module, why its answers are the same everywhere, and how to add one.

## Where things are

| Folder | What is in it |
| --- | --- |
| `engine/` | the WebAssembly build and one C++ wrapper per module |
| `public/engine/` | the built modules |
| `osrm/` | the build of the route planner OSRM, and the script that makes its map |
| `public/osrm/` | the built route planner and the road network |
| `src/games/` | the catalog and one folder per game: its model, board, texts and tests |
| `src/lab/` | the Lab: file formats, rules, checker, best known values, code runner, page |
| `src/lib/` | what games share, without React: seeds, the daily puzzle, scoring, storage, sharing, the engine client |
| `src/ui/` | the React components games share |
| `src/pages/` | the pages, in English and Korean |
| `src/styles/` | the design tokens and the shared classes |
| `tests/e2e/` | the browser tests |

More to read:

- [docs/adding-a-game.md](docs/adding-a-game.md): the contract of a game, and a complete example
- [docs/engine.md](docs/engine.md): the engine in the browser
- [docs/road-map.md](docs/road-map.md): real roads in the browser, and how the map is made
- [docs/lab-data.md](docs/lab-data.md): formats, rules and checker of the Lab
- [docs/lab-engine.md](docs/lab-engine.md): how the Lab drives the engine on large instances
- [docs/lab-code-runner.md](docs/lab-code-runner.md): how a visitor's code runs, and what keeps it contained
- [docs/lab-page.md](docs/lab-page.md): the Lab's page

## Deploying

The site is at https://play.optimaru.com. The `deploy` workflow (`.github/workflows/deploy.yml`) puts `main` there, by hand: Actions > deploy > Run workflow.

Anywhere else, run `npm run build`, then put `dist/` on any static host. Two settings, both read by the build:

- `SITE_URL`: the address the site will have, for canonical links and the sitemap (default `https://play.optimaru.com`)
- `SITE_BASE`: the sub-path, when the site does not sit at the root of its host (`/play/`)

The host has to send `.mjs` files with a JavaScript type. It needs no special headers: the engine runs in ordinary web workers, without threads.

## Licence

Apache License 2.0, see [LICENSE](LICENSE). The engine that the site runs is a modified derivative of Timefold Solver; The map of Gangnam Run is OpenStreetMap data under the Open Database License. [NOTICE](NOTICE) has the attributions and [THIRD-PARTY-LICENSES](THIRD-PARTY-LICENSES) the fonts and libraries. The site serves all three under `/licenses/`.
