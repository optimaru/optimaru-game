# Agent instructions

optimaru play is a static website of small optimization games. Each game makes a puzzle from a seed, the visitor solves it by hand, and the [optimaru](https://github.com/optimaru/optimaru) engine, compiled to WebAssembly, solves the same puzzle in the visitor's browser. The Lab page runs the engine, or a visitor's own JavaScript or Python solver, on public VRPTW benchmark instances. Nothing runs on a server: `dist/` is the whole site.

Read `README.md` for the layout and the commands, `docs/engine.md` before touching `engine/`, `docs/road-map.md` before touching `osrm/`, `docs/adding-a-game.md` before adding or changing a game, and the `docs/lab-*.md` guides before touching `src/lab/`.

## Words

- Write everything in English: code, comments, docs, commit messages and PR text. The one exception is the site's Korean text, which sits next to the English (`const t = { en: {...}, ko: {...} }` at the top of a page or component, `Text` values in data). Change English and Korean in the same edit and keep their facts identical. Korean is written for Korean readers in the formal "-습니다" style, not translated word for word.
- The name is always lowercase: optimaru, also at the start of a sentence and in "optimaru play". Compound names capitalize the second word (optimaru Engine).
- Do not name third-party vendors, products or competitors in code, docs, sample data or UI text, and use fictional sample names. The exceptions: the Timefold attribution that `NOTICE` requires; the public benchmark sets and where they are published (Solomon, Gehring & Homberger, the XTW set, CVRPLIB, DIMACS), with their download or mirror URLs; the open-source libraries listed in `THIRD-PARTY-LICENSES`. Never name who holds a best-known solution.
- Do not use game names or phrases that lean on someone else's trademark.

## What the site may claim

- The opponent is the real engine. A number shown as the engine's was computed by the engine module in `public/engine/` on this visitor's device, for this exact puzzle. Never show a stored, typed-in or estimated number as the engine's.
- The engine's answer is "optimaru's answer" (par), never "the optimum" or "optimal", unless the page proved it by an exact method of its own (exhaustive search, dynamic programming) and says so. The engine gives no proof.
- A puzzle and its par are the same for everyone: a puzzle comes from its seed alone (`src/lib/rng.ts`, never `Math.random`), and par comes from a solve with a seed and a step limit, which gives the same answer in every browser (`docs/engine.md`). A time-limited solve is not reproducible, so it is labelled with the time it had.
- A game's own `evaluate` is what scores both the player and the engine. It must agree exactly with the engine's score of the same answer; each game has a test for that. All cost data are integers.
- In the Lab, a best-known value is "best known in our snapshot of <date>", with a link to the live table. A better answer is "better than our snapshot", never "a record": the tables change daily.
- The driving times of Gangnam Run are what OSRM works out on this device from OpenStreetMap roads, without traffic. Never call them real or live travel times.
- Engine facts (use cases, versions, what a constraint means) come from the optimaru release pinned in `engine/engine.json`. Do not state features that release does not have. Running in the browser is this site's build of the engine, not an engine feature.
- No tracking and no accounts. The site stores results in the browser's local storage only, and the About page says so.

## Licence and attribution

- This repository is Apache-2.0. It redistributes a compiled derivative of the optimaru engine, which is a modified derivative of Timefold Solver: `LICENSE`, `NOTICE` and `THIRD-PARTY-LICENSES` ship with the site (`/licenses/`) and the notices page is linked from the footer of every page. Keep the attribution sentences in words that match `NOTICE`; never remove or soften them, and never use the Timefold name in comparisons or marketing.
- A new engine module that compiles another use case, a new font or a new bundled library updates `NOTICE` or `THIRD-PARTY-LICENSES` in the same change.
- The map of Gangnam Run is OpenStreetMap data (ODbL 1.0): its board and its shared picture carry "© OpenStreetMap contributors", and `NOTICE` names the files made from it and their date.
- Do not commit benchmark instance files. The Lab reads Solomon and Gehring & Homberger instances at run time from a public mirror pinned to a commit, and XTW instances from files the visitor provides (or from `public/instances/xtw/`, which is git-ignored and filled for local use by `scripts/fetch-xtw.mjs`). Best-known values are numbers with a date and a source, in `src/lab/data/`.

## Layout

- `engine/`: the WebAssembly build. `engine/engine.json` pins the optimaru release and the Emscripten version; `engine/src/<module>.cpp` is one wrapper per engine module; `engine/build.mjs` fetches the pinned source into `.cache/` and writes `public/engine/<module>.mjs`, `.wasm` and `.json`. The build output is committed, so the site builds without Emscripten.
- `osrm/`: the route planner of Gangnam Run. `osrm/osrm.json` pins OSRM and what it is compiled with; `osrm/build.mjs` writes `public/osrm/osrm.*`; `osrm/map.py` makes the road network and the map from an OpenStreetMap extract. The output is committed. `src/lib/roads/` opens it in the page and under Node.
- `src/lib/engine/`: `types.ts` is the contract every module and every caller follows; `client.ts` runs a module in a Web Worker; `node.ts` runs the same module in-process for tests.
- `src/lib/`: what games share and no React: seeded random numbers, the daily puzzle, local storage, scoring and ranks, share text, paths.
- `src/ui/`: React components games share (the game shell, the result card, the route map).
- `src/games/catalog.ts` lists the games; `src/games/<id>/` holds one game: its model (generator, `evaluate`, engine mapping), its board component, its text and its tests.
- `src/lab/`: the VRPTW Lab (instance parsers, per-set scoring rules, the solver sandbox, its page component).
- `src/site.ts` holds the site's name and the few constants pages, scripts and tests share; `src/i18n.ts` the languages.
- `src/layouts/` and `src/components/`: the frame around every page (head, bar, footer, language menu).
- `src/pages/[lang]/`: the pages, in English and Korean: `/<lang>/`, `/<lang>/<game>/`, `/<lang>/lab/`, `/<lang>/about/`, `/<lang>/notices/`. `/` redirects to the visitor's language.
- `src/styles/tokens.css` holds every colour, size and space; `src/styles/global.css` the shared classes.
- `integrations/`: two steps of the Astro build for the Lab: one serves its Python runtime, one keeps local XTW files out of `dist/`.
- `scripts/`: the command-line tools (benchmark files, best-known values, the preview images, measuring the Lab's engine runs), with their tests.
- `docs/`: the guides.
- `tests/e2e/`: Playwright tests against the built site.

## Design

- Use the tokens: no colour, font size, radius or shadow written by hand in a component. One accent (go green); amber only for "not there yet"; red only for a broken rule. The site is flat: no shadows on cards or buttons.
- Never tell things apart by colour alone: a route, team or machine also carries a number, a letter or a shape.
- Touch first: every target is at least 44px, every game is playable with one finger and with a mouse, and with a keyboard wherever the board allows it. Respect `prefers-reduced-motion`.
- A visitor plays within seconds: no modal, sign-up or tutorial stands before the board, and the board never waits for the engine to download. Gangnam Run waits for its roads (about 4 MB), which is why the catalog marks it `download` and the home page never features it.
- Every internal link and asset URL goes through `src/lib/paths.ts` (the site may be served under a sub-path).

## Checks

- Before finishing: `npm run lint`, `npm run format:check` (`npm run format` fixes), `npm run check` (types), `npm test` (unit tests, including the engine under Node), `npm run build`, and `npm run test:e2e` when a page or a game changed.
- A change to `engine/src/` or `engine/engine.json` rebuilds the modules (`npm run engine:build`, needs the Emscripten version in `engine/engine.json`) and commits the new `public/engine/` files in the same change. `npm test` fails when the committed modules do not match the wrappers' recorded hashes.
- A change to `osrm/src/`, `osrm/shim/`, `osrm/osrm.json` or the flags in `osrm/build.mjs` rebuilds the route planner (`npm run osrm:build`) in the same change; `npm test` checks that too. A new map changes every board of Gangnam Run (`docs/road-map.md`).
- Generators are pinned by tests: a change that would alter an existing daily puzzle needs a deliberate update of the pinned values.
- Keep docs in sync with code in the same change: `README.md`, `docs/engine.md`, `docs/road-map.md`, `docs/adding-a-game.md`, the `docs/lab-*.md` guides, and this file when it states something the change alters.
- Never change `engine/engine.json` to another optimaru release as a side effect: an engine bump changes every par and is its own change.
- Deploying and making the repository or the site public are the owner's.
