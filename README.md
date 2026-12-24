# optimaru play

Play nine optimization games against [optimaru](https://github.com/optimaru/optimaru) at [play.optimaru.com](https://play.optimaru.com). While you play, a WebAssembly build of the engine solves the same puzzle in your browser. The site runs from static files in `dist/`.

## The games

| Game | What you do | The problem behind it | Engine module |
| --- | --- | --- | --- |
| Round Trip | Visit every stop and come home on the shortest loop | Travelling salesman problem | `routing` |
| Gangnam Run | The same loop on the real streets of Gangnam, Seoul | Asymmetric travelling salesman problem | `routing` |
| Dispatch | Deliver a day of orders on time with a few couriers | Vehicle routing with time windows | `routing` |
| Pick Sides | Split a group into two teams and keep the rivals apart | Maximum cut | `maxcut` |
| Carry-On | Pack a bag for the most points within its weight limit | Knapsack problem | `knapsack` |
| Load Up | Cover the truck floor with boxes | Two-dimensional packing | `loading` |
| Shop Floor | Order the jobs on every machine and finish early | Job shop scheduling | `jobshop` |
| Seat Plan | Give every team a room so that people walk the least | Quadratic assignment problem | `qap` |
| Whole Works | Schedule paint production and deliveries for a week | Integrated production and distribution planning | `works` |

## How to play

Each game uses the date as the seed for its daily puzzle. Free play generates a new seed and includes it in the share link.

Finish your first attempt to see the difference between your score and the engine’s. You can keep improving your score before you reveal the engine’s solution. Choose **Optimize from here** to keep your choices and let optimaru finish the puzzle. After a game, you can also see which choice cost you the most.

The engine uses a fixed seed and step limit for reproducible scores. Its score is a benchmark. Some games also check the optimum independently. Your results and streaks stay in local storage.

## Gangnam Run

Opening Gangnam Run downloads about 4 MB. [OSRM](https://github.com/Project-OSRM/osrm-backend) uses [OpenStreetMap](https://www.openstreetmap.org/copyright) data to estimate driving times in the browser. The car must stop on the correct side of the road, so reversing a route can change the time. Estimates exclude traffic. See [Map preparation](docs/road-map.md).

## The Lab

In the [Lab](https://play.optimaru.com/en/lab/), compare solvers on vehicle routing problems with time windows (VRPTW) for up to 1,000 customers. Run optimaru, write a JavaScript or Python solver in the browser sandbox, or load a solution file.

The checker applies the scoring rules for Solomon, Gehring & Homberger or XTW and compares each result with a dated snapshot of the best known values. Check the live table for updates. Download XTW files directly from CVRPLIB and drop them into the Lab. We lack permission to redistribute them.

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

The seven WebAssembly modules in `public/engine/` include six standard optimaru solvers and the custom `works` model. We commit the compiled files so contributors can build the site without a C++ compiler. `npm test` checks the files against the source and the release pinned in `engine/engine.json`.

Rebuild the modules after changing a wrapper in `engine/src/` or updating the pinned release.

```sh
emsdk install <version> && emsdk activate <version>     # the version in engine/engine.json
npm run engine:build                                    # or: npm run engine:build routing
```

See the [engine guide](docs/engine.md) for the module API, reproducibility settings and instructions for adding a solver.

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

To publish `main` to [play.optimaru.com](https://play.optimaru.com), start the [deploy workflow](.github/workflows/deploy.yml) manually.

For other static hosts, set these variables before running `npm run build`, then upload `dist/`.

- `SITE_URL`: the address the site will have, for canonical links and the sitemap (default `https://play.optimaru.com`)
- `SITE_BASE`: the sub-path, when the site does not sit at the root of its host (for example, `/optimaru-game/`)

Serve `.mjs` files with a JavaScript MIME type. The engine uses standard web workers and requires no extra headers.

## Licence

See [LICENSE](LICENSE) for the Apache License 2.0. The engine is a modified derivative of Timefold Solver. Gangnam Run uses OpenStreetMap data under the Open Database License. See [NOTICE](NOTICE) for attribution and [THIRD-PARTY-LICENSES](THIRD-PARTY-LICENSES) for font and library licenses. The site serves all three files under `/licenses/`.
