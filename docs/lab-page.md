# The Lab's page

At `/<lang>/lab/`, visitors can compare optimaru with their own solvers on public VRPTW problems. The page combines the [benchmark data and checker](lab-data.md), [search driver](lab-engine.md), [sandbox](lab-code-runner.md) and [WebAssembly modules](engine.md).

Keep both workflows usable when changing the page.

- **First run.** Load a practice problem by default. A visitor coming from Dispatch should be able to select Run and see routes immediately.
- **Solver comparison.** Show the exact score, reference value and elapsed time for each run. Let users export every solution as a `.sol` file.

## The parts

| Where | What it is |
| --- | --- |
| `src/pages/[lang]/lab.astro` | The page: title, the island, and under it the text that is in the HTML without JavaScript (what is solved, the three sets, how to write a solver, the Python program, how results are verified, whose instances these are) |
| `src/lab/ui/LabApp.tsx` | The island: lays the parts out and wires them |
| `lab.ts` | Which instance is open and how it got there: the address, offers, dropped files, what this browser keeps. No React, no browser API |
| `session.ts` | One open instance: its answers and its runs. No React either |
| `browser.ts` | What those two need from a real browser: downloads, storage, frames, the engine driver and the code runner, both loaded when they are first used |
| `prepare.ts`, `prepare.worker.ts` | From a file to something that can run (parse, rules, matrix, baseline), in a worker above some two hundred customers |
| `files.ts`, `desk.ts` | What stays in this browser: instance files in IndexedDB, the program in local storage |
| `drop.ts` | Files and folders dropped anywhere on the page |
| `practice.ts` | The practice instances, made from a seed |
| `board.ts` | A board of the Dispatch game as an instance |
| `race.ts`, `scene.ts`, `ladder.ts`, `focus.ts` | The geometry of the chart, an answer as a map, the scoreboard's order, the route the visitor looks at |
| `words.ts`, `say.ts`, `problems.ts` | All text of the app: labels, sentences about answers, and a sentence for every error, warning and violation code |
| `first-fit.js`, `solve_vrp.py` | The two programs printed on the page. The first is run by a unit test, the second by hand (see [Checks](#checks)) |
| `Stage`, `RaceChart`, `Scoreboard`, `EngineTab`, `CodeTab`, `FileTab`, ... | The components, one per file. `lab.css` is their stylesheet, made of tokens only |

Pure modules have their test beside them. A disk that ignores case cannot hold `lab.ts` beside `Lab.tsx`, so no component may be called like a module: that is why the root is `LabApp.tsx` and the CodeMirror setup is `codemirror.ts`.

### How a run gets on the screen

1. The visitor presses Run, and `session.ts` starts the engine driver (`src/lab/drive/`) or the code runner (`src/lab/run/`).
2. The driver only hands over answers that the Lab's checker accepted. Answers of a program or a file are checked in `session.ts`.
3. A run counts with its best valid answer. One that has none shows an answer that breaks a rule and says so. The author of a program also sees which rules its last bad answer broke, stop by stop ("What is wrong with its answer" in the tab).

Rules for changes:

- A run can bring hundreds of answers a second. The state changes at once, but the page is told at most once a frame, and less often when drawing takes long (`pacer` in `browser.ts` leaves the page three quarters of its time). Make what is only needed for drawing, like the colours of the routes, when something is drawn.
- Runs belong to the instance, not to a tab: they go on behind another tab and end when the instance is left. Its answers are kept for the visit.
- The driver, the code runner, the editor and the Dispatch game are loaded when they are first needed. When one does not arrive, the page says so (`NotLoaded` in `problems.ts`) and the next press of the button tries again. Without CodeMirror the program is written in a plain text field.

### What becomes of a dropped file

`kindOf` in `lab.ts` tells instances, solutions and programs apart by what is in them, and by the extension only for programs.

- **One instance** opens. **Several** are stored, and the list they are in opens, with the files that are at hand first.
- **A solution** is checked on the open instance, unless its name belongs to another one (`XTW-n401.sol`, or `day.sol` that came with `day.vrp`). Then the page says so, and checks it as soon as that instance is open. A folder with instances and solutions can be dropped as it is.
- **A program** goes into the editor and does not run by itself.

### Addresses

| Address | What it opens |
| --- | --- |
| `/<lang>/lab/` | `practice-100-1` |
| `?instance=practice-200-7` | Another practice instance: 25, 100, 200 or 400 customers, seed 1 to 9999 |
| `?instance=XTW-n101`, `?instance=R101` | A published instance: from this browser when it is there, else an offer to load or drop its file |
| `?file=my-day` | A file of the visitor's own, if this browser has it |
| `?board=12:dispatch:2026-12-24` | A board of Dispatch, `<level>:<seed>`. The game's result card links here (`next.query` in `src/games/dispatch/text.ts`) |

**An address never starts a download or a run**, so a link cannot make somebody's browser work or fetch anything. Picking an instance on the page itself loads it.

### What leaves the browser, and what stays

- One kind of request goes to another site: the file of a Solomon or a Gehring & Homberger instance, from the public mirror, when the visitor picks one. The page says so beside the list and names the two hosts. No other request goes to another site, and nothing is sent.
- XTW files are published by CVRPLIB, which lets no other site read them, and we have no permission to pass them on. So the page links to the file, and the visitor drops it. All of them at once work too, also as a folder.
- Instance files stay in IndexedDB (`optimaru-play-lab`), the program of each language in local storage (`optimaru-play:lab`). A browser that refuses to store them keeps them for the visit, and the page says so.
- A visitor's program runs in the sandbox of `src/lab/run/`: no network, no storage, no way to the page. It starts when Run is pressed and never by itself.

## The race chart

XTW ranks by the number of routes first and by distance second, and the two are never combined into one figure. The chart's vertical axis therefore has a **lane per number of routes**, fewer routes lower, and distance places an answer inside its lane. The better answer by the set's rules is always the lower one, even when it saved a route and got longer. Where distance alone counts there is one scale. The comment on top of `race.ts` has the details, and "Show as a table" gives the same race as numbers.

A comparison in words follows the same rule: a difference in routes is said as routes ("2 routes more than the best known"), and there is a percentage only between answers with the same number of routes, or where distance alone counts.

## What must never be claimed

`AGENTS.md` ("What the site may claim") has the rules. On this page they mean:

- **No record.** A value from the table is "best known", with the date of the snapshot and a link to the live table. An answer that beats it is "better than the best known in our snapshot of <date>", followed by what to do: save it, look at the live table, have it checked at CVRPLIB (`News.tsx`).
- **Nothing is optimal** except a value the table marks as proven, and then the mark is quoted ("marked as proven optimal"). An answer that reaches it "equals" that value. An answer below such a value means a mistake, probably ours: the page says that and asks for a report.
- **The engine's strength is what was measured**, with the time it had, and the sentence says that it was our run: `engineTruth` in `words.ts`, one text per set and language. The engine's tab shows the one of the open set, and "How we verify results" under the app shows all three. The numbers are those of [lab-engine.md](lab-engine.md#what-was-measured); when they are measured again, change the texts with them. Never say that the engine reaches the best-known answers of XTW in general, and never fold routes and distance into one figure.
- **A time-limited answer carries its time.** The scoreboard and the line above the map name the limit; two runs with the same seed can differ.
- **An answer that breaks a rule is compared with nothing.** It has no place on the scoreboard, and neither has it a gap.
- **The baseline is ours**, "a simple baseline", and not the engine's. Where it breaks a rule itself (too few vehicles for it), nothing is measured against it.
- **A file that only carries a published name** (`catalog-name-mismatch`) has no best-known value. The page says that the name is known and the data differ.
- **Values that move** are said with their numbers and dates: `setActivity('xtw')`, with `bksSnapshot.xtwReleased` and `bksSnapshot.fetched`.
- **Nobody is named** as the holder of a best-known solution. The snapshot has no such field, and the scripts never read that column.

`say.test.ts` and `words.test.ts` hold the words to the parts of this that a machine can check.

## Where the settings are

| What | Where |
| --- | --- |
| How the engine spends its time, and its own settings | The constants on top of `src/lab/drive/drive.ts`, with the reasons in [lab-engine.md](lab-engine.md) |
| The times to choose from, the largest seed | `RunFields.tsx`; what a visit begins with (10 s, seed 1): `LabApp.tsx`. Engine and program share them, so a race is run on equal terms |
| The practice instances | `practice.ts`. `practice.test.ts` pins them: `practice-100-1` has to stay the same instance for everybody, so a change to the generator needs a new version in its seed and new pinned values |
| Which starter a language begins with | `firstStarter` in `programs.ts`; the programs themselves are in `src/lab/run/starters/` |
| Limits of a visitor's program (time, reports, output) | `src/lab/run/limits.ts`, explained in [lab-code-runner.md](lab-code-runner.md#limits) |
| Limits of a dropped file | `MOST_BYTES` and `MOST_FILES` in `drop.ts`; the parsers have their own (`docs/lab-data.md`) |
| How long a download may take | `PATIENCE_MS` in `browser.ts` |
| Where a mistake is to be reported | `REPORT_URL` in `News.tsx` |

## Refreshing the snapshot

```sh
node scripts/update-bks.mjs
```

It rewrites `src/lab/data/bks.json`, from which every date, count and sentence about the table on the page is made. [lab-data.md](lab-data.md#the-best-known-snapshot) says what the script checks. Run it before a release and whenever the date on the page looks old. Then read the story above the XTW list once: it was written for a set that is still moving.

## XTW files on your own machine

```sh
node scripts/fetch-xtw.mjs XTW-n101 XTW-n401    # into public/instances/xtw/, which git ignores
npm run dev                                     # the Lab opens these without a drop
KEEP_LOCAL_INSTANCES=1 npm run build            # a build that has them too, for this machine only
```

`lab.astro` lists the folder while the page is built, so the page never asks for a file that is not there. An ordinary build leaves the files out.

## Changing it

- **A text** is changed in English and Korean together, in `words.ts`, `say.ts`, `problems.ts` or `lab.astro`. A Korean particle that depends on the word before it is written around, never "을(를)".
- **A new error, warning or violation code** in the data layer needs its sentence in `problems.ts`; `npm run check` fails until it has one.
- **A published example** (`first-fit.js`, `solve_vrp.py`) is a file of its own, so that it is formatted and tested. What the page prints is the file.
- **A new kind of instance** needs a `Choice` in `address.ts` and a case in `lab.ts`; it becomes a `Ready`, and everything after that is the same for all.
- **Live regions** speak when a run begins and when it ends (`Announcer.tsx`), never for the answers in between.

## Checks

```sh
npx vitest run src/lab/ui                       # the pure parts and the words
npx playwright test tests/e2e/lab.spec.ts       # the page, on the built site
```

No published instance file is in the repository, so the tests drop files they wrote themselves. After a change to loading, checking or drawing, try the real ones once: an XTW file, a Solomon and a large Gehring & Homberger instance, and the published best-known solution of one of them, which has to come out as "equals the best known".

The Python program on the page has no automatic test. Run it after a change, in a folder of its own, with the release the page names (`command` in `lab.astro`), on a file saved with "Download file", and drop the `.sol` file it writes on the page:

```sh
uv run --with optimaru==0.20.0 solve_vrp.py practice-100-1.vrp 10
```
