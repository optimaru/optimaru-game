# The Lab's data layer

`src/lab/index.ts` is the Lab's data layer: file parsers, scoring rules, a solution checker, the benchmark catalog with dated best-known values, a baseline solver and an adapter for optimaru. The [engine driver](lab-engine.md), the [code runner](lab-code-runner.md) and the interface (`src/lab/ui/`) use it.

It runs in browsers, workers and Node, and calculates in integers so that its scores equal CVRPLIB's. The [acceptance test](#the-real-files) checks all 456 published reference solutions.

## In one example

```ts
import {
  baseline, bestKnownFor, buildProblem, check, chooseRules, compareOutcomes, formatSolution, fromEngineSolution,
  parseInstance, toEngineProblem, toEngineSolution,
} from '@/lab/index';
import { getEngine } from '@/lib/engine';

const instance = parseInstance(text, { fileName: file.name }); // any of the three layouts; throws a LabError
const { rules } = chooseRules(instance);                        // the visitor may change it afterwards
const problem = buildProblem(instance, rules);                  // plain data: matrix, windows, demands, one unit

const first = baseline(problem);                                // routes: arrays of customers 1..n
const before = check(instance, rules, first, { matrix: problem.matrix });

const input = toEngineProblem(problem);
const start = first.length <= input.vehicles ? toEngineSolution(input, first) : undefined;
const { solution } = await getEngine().solve('routing', input.problem, { timeLimitMs: 10_000, start }).result;
const { routes } = fromEngineSolution(input, solution);

const result = check(instance, rules, routes, { matrix: problem.matrix });
result.feasible;                                                // true, or result.violations says why not
rules.formatOutcome(result);                                    // "9 / 14,502" for XTW, "828.9" for the other sets
compareOutcomes(rules, result, before);                         // { verdict: 'better', routes, distance, gap }

const best = bestKnownFor(instance, rules);                     // null when there is nothing to compare with
if (best) compareOutcomes(rules, result, best).gap;             // 0.0052 = 0.52 % longer than the snapshot's

formatSolution(routes, rules, result.distance);                 // a file CVRPLIB's checker reads
```

Routes are the same everywhere: an array of routes, each an array of customers numbered 1..n in visit order, without the depot.

## The conventions

| | XTW | Solomon, Gehring & Homberger |
|---|---|---|
| Rules object | `xtwRules` | `tenthsRules` |
| Distance, with s = dx² + dy² | √s rounded to the nearest integer, halves up | √s truncated to one decimal |
| Computed as | `(isqrt(4 s) + 1) / 2`, rounded down | `isqrt(100 s)`, in tenths |
| Unit of every number | 1 | 0.1: distances and all times are counted in tenths |
| A better result has | fewer routes, or as many and less distance | less distance; the number of routes does not count |
| Routes | as many as you like | at most K, the fleet size in the file |
| Written as | `9 / 14,427` | `827.3` |

Common to both:

- Travel time equals distance. The cost of a solution is its total distance; waiting and service are not part of it.
- A route leaves the depot when it opens, `ready[0]`, and must be back by `due[0]`.
- Service must **start** within `[ready, due]`; it may end later. A vehicle that arrives early waits, at no cost. A start after `due` is not allowed, however little.
- The load of a route may not exceed the capacity. Every customer is visited exactly once.

Sources, read on 2026-12-23 and 24:

- CVRPLIB's page on the VRPTW, <https://galgos.inf.puc-rio.br/cvrplib/en/vrptw>: the definition of a feasible route, and per set the objective, the distance and the limit on routes ("Euclidean truncated to one decimal", "At most K"; "Euclidean rounded to the nearest integer (TSPLIB)", "Minimize the number of routes, then the total distance", "Free").
- For XTW also <https://galgos.inf.puc-rio.br/cvrplib/en/challenges/vrptw/overview>, "Problem Definition and Conventions", and the document the set was published with, <https://galgos.inf.puc-rio.br/cvrplib/uploads/files/vrptw_challenge/instances.pdf>.
- For the other two sets also DIMACS, <https://dimacs.rutgers.edu/programs/implementation-challenges/vehicle-routing/implementation-challenge-vehicle-routing/vrp-with-time-windows>: total distance only, distances truncated to one decimal place.

Results that rank by the number of vehicles first, or that use distances that are not truncated, cannot be compared with the Solomon and Gehring & Homberger values here. With untruncated distances, 95 of the 300 best-known Gehring & Homberger solutions are not feasible.

Use integers only. One-decimal legs added as floating-point numbers drift by about 10⁻¹⁴, and a checker that adds them that way refuses 6 of the 300 published best-known Gehring & Homberger solutions.

## Instance files

`parseInstance(text, { fileName })` recognises the layout by itself:

- **VRPLIB as XTW is published**: `KEY : value` headers, then `NODE_COORD_SECTION`, `DEMAND_SECTION`, `SERVICE_TIME_SECTION`, `TIME_WINDOW_SECTION` and `DEPOT_SECTION`. No fleet size.
- **VRPLIB as the mirror of the two older sets writes it**: a `VEHICLES` header, and one `SERVICE_TIME` header for every customer in place of the section. `TYPE` is `VRPTW` or `CVRPTW`.
- **The classic Solomon text**, which CVRPLIB serves for the two older sets: the name, `VEHICLE`, `NUMBER CAPACITY`, then a row of seven numbers per node with the depot as number 0.

Accepted without a warning: CRLF, LF or CR line ends, tabs, blank lines, leading and trailing blanks, a byte-order mark, keywords in any letter case, `KEY : value` and `KEY: value`, headers in any order before the sections, sections in any order, rows in any order, a missing `EOF`, a depot section without its `-1`, numbers written `40.00` or `+40`.

What a visitor may run into:

- **A number with a true fraction is refused** (`number-fraction`). A rounded coordinate would be another instance.
- **More than one depot is refused** (`depot-count`), and so is a depot that is not the first node (`depot-position`).
- **A section must list every node exactly once** (`node-count`, `node-duplicate`, `node-id`).
- **An unknown header is accepted with a warning, an unknown section is refused**, because a section changes the problem.
- **A demand above the capacity is accepted with a warning.** The checker then reports that the customer cannot be served.
- **Only the plain VRPTW is read**: one depot, one kind of vehicle, distances from the coordinates. `EDGE_WEIGHT_TYPE` must be `EUC_2D` or absent.
- **The rounding rule is never read from the file.** The mirror's Solomon files say `EUC_2D`, as XTW's do, but are scored in truncated tenths.

Limits: 100,001 nodes (`MAX_NODES`), coordinates up to ±1,000,000 (`COORD_MAX`), times up to 100,000,000 (`TIME_MAX`), demands up to 10⁹ (`DEMAND_MAX`), a capacity up to 10¹⁵ (`CAPACITY_MAX`), a fleet of up to 1,000,000 (`VEHICLES_MAX`). Within them every distance, load and time is an integer that a double holds exactly.

The result, an `Instance`, holds the file's own numbers, unscaled, per node with the depot at index 0: `x`, `y`, `demand`, `ready`, `due`, `service`; also `n` (customers), `capacity`, `vehicles` (or null), `horizon` (`due[0]`), `comment`, `format`, `fingerprint` and `warnings`.

`set` and `name` tell whose data it is. A file whose numbers equal a published instance's, whatever it is called and in whichever layout it came, has `set` filled in and the published name. A file that only carries a published name has `set: null` and the warning `catalog-name-mismatch`; its results are compared with nothing.

### Which rules a file gets

`chooseRules(instance)` returns `{ rules, reason }`:

| `reason` | when | rules |
|---|---|---|
| `published` | the data are a published instance's | that set's |
| `name` | only the name is a published instance's | that set's |
| `fleet-stated` | an unknown file that states a fleet size | `tenthsRules`: only the two older sets are published that way |
| `no-fleet` | an unknown file that states none | `xtwRules`: laid out like XTW and the same publisher's larger XLTW files |

For the last two, show which rules were chosen and let the visitor switch between `allRules`. `rulesForSet(set)` and `rulesById(id)` give a rules object directly.

### What is refused

Every refusal is a `LabError` with `code`, `data`, `line` (1-based, or null when it is about the whole file) and an English `message` for logs. Translate by `code`; `isLabError(error)` tells it from a bug. Quoted text in `data` is cut after 40 characters.

| `code` | `data` | what is wrong |
|---|---|---|
| `empty` | | the file holds nothing |
| `unknown-format` | | neither VRPLIB nor the classic text |
| `header-bad` | `text` | a line before the first section that is no `KEY : value` |
| `header-missing` | `key` | `DIMENSION` or `CAPACITY` is absent |
| `header-duplicate` | `key` | a header given twice |
| `header-value` | `key`, `value` | a header whose value is not a number, or a `DIMENSION` below 2 |
| `type-unsupported` | `value` | `TYPE` is neither `VRPTW` nor `CVRPTW` |
| `edge-weight-unsupported` | `value` | `EDGE_WEIGHT_TYPE` is not `EUC_2D` |
| `section-unsupported` | `section` | a section the Lab does not read |
| `section-missing` | `section` | a section that is needed; in the classic text `VEHICLE`, the line with the fleet and the capacity |
| `section-duplicate` | `section` | a section given twice |
| `service-conflict` | | both a `SERVICE_TIME` header and a `SERVICE_TIME_SECTION` |
| `row-fields` | `section`, `expected`, `found` | a row with too few or too many numbers |
| `number-bad` | `token`, `field` | not a number |
| `number-fraction` | `token`, `field` | not a whole number |
| `number-range` | `token`, `field`, `min`, `max` | outside the limits above |
| `node-id` | `id`, `min`, `max` | a node number the file has no place for |
| `node-duplicate` | `id`, `section` | a node listed twice |
| `node-count` | `section`, `expected`, `found` | nodes missing from a section |
| `depot-count` | `count` | no depot, or more than one |
| `depot-position` | `depot` | the depot is not the first node |
| `depot-demand` | `value` | the depot has a demand |
| `depot-service` | `value` | the depot has a service time |
| `window-inverted` | `node`, `ready`, `due` | a window that opens after it closes (node 0 is the depot) |
| `too-large` | `nodes`, `max` | more nodes than the Lab reads |
| `line-unexpected` | `text` | text after `EOF`, or words among the rows |

`field` is an `InstanceField`: `node`, `x`, `y`, `demand`, `service`, `ready`, `due`, `depot`, `capacity` or `vehicles`. For the classic text `section` is `VEHICLE` or `CUSTOMER`.

Solution files have a table of their own [below](#solution-files). The other refusals are not about a file:

| `code` | `data` | what is wrong |
|---|---|---|
| `matrix-size` | `nodes`, `max` | `buildProblem`: too many nodes for a full distance matrix |
| `engine-range` | `what`, `value`, `max` | `toEngineProblem`: numbers the engine's score cannot hold; `what` is `cost`, `fleet`, `demand` or `horizon` |
| `engine-fleet` | `routes`, `vehicles` | `toEngineSolution`: more routes than the engine problem has vehicles |
| `engine-visit` | `customer` | `toEngineSolution`: a customer visited twice, or one that does not exist |
| `instance-unavailable` | `name`, `set`, `reason` | `loadInstance`: no address delivered the published file |

### What is accepted with a warning

`instance.warnings` lists `{ code, line, data }`. The published files have none.

| `code` | `data` | worth telling |
|---|---|---|
| `header-ignored` | `key` | a header the Lab did not use |
| `service-time-absent` | | a VRPLIB file without any service time: 0 is used for everybody. A lost section looks the same |
| `demand-above-capacity` | `customer`, `demand`, `capacity`, `count` | the first of `count` customers no route can serve |
| `catalog-name-mismatch` | `name`, `set` | named like a published instance, but holding other data: no best-known value applies |

## Solution files

`parseSolution(text)` reads the format CVRPLIB publishes and checks:

```
Route #1: 17 56 47 26
Route #2: 18 4 13
Cost 14427
```

Accepted: `Cost 827.3` and `Cost: 827.3`, or no Cost line; `Route #3:`, `Route 3:` and `route#3 :`; blank lines; comment lines that start with `#` or `//`; routes in any order; a route line without customers; every kind of line end. The result holds `routes` in the order of the file, `labels` (the number each route line carries: a label, not an index), `cost` (the text after Cost, or null) and `costLine`.

| `code` | `data` | what is wrong |
|---|---|---|
| `solution-empty` | | no `Route #k:` line |
| `line-unexpected` | `text` | neither a route, a cost nor a comment |
| `route-duplicate` | `number` | two lines with the same route number |
| `customer-bad` | `token` | a route entry that is not a non-negative integer |
| `cost-duplicate` | | two Cost lines |
| `cost-bad` | `token` | a Cost line without a plain decimal number |

The parser does not check whether the customers exist and are visited once; the checker reports that.

`formatSolution(routes, rules, distance)` writes a file in the layout of CVRPLIB's own best-known files. Pass the distance the checker returned, so that the file states a recomputed cost. Offer it for download as `<instance name>.sol`: CVRPLIB's checker takes the instance from the file name.

`costAgreement(rules, solution.cost, result.distance)` returns `status` `'agrees'`, `'differs'` or `'absent'`. When they differ, the computed cost counts, as at CVRPLIB. Tell the visitor: it usually means the solution was made under other rules.

## The checker

`check(instance, rules, routes, { matrix })` replays the routes and returns everything the page shows. It takes any arrays of numbers, never throws for what they hold, runs in linear time, and reports every violation, not the first one. `matrix` is optional (`problem.matrix`, when it exists already).

| field | |
|---|---|
| `feasible` | true when `violations` is empty |
| `routes`, `distance` | the two numbers a result is ranked by |
| `emptyRoutes` | routes without a customer; they are not vehicles |
| `served` | customers visited at least once |
| `duration`, `wait` | sums over the routes |
| `routeReports` | per non-empty route: `route`, `load`, `distance`, `departure`, `end`, `duration`, `wait`, and `stops` |
| `stops` | per visit: `customer`, `arrival`, `start`, `wait`, `late` |
| `violations` | see below |

Times and distances are in the rules' unit: show them with `rules.formatDistance(value)`. `route` is the index in the routes you passed, and `position` the index within that route, both from 0; for a file show `labels[route]`.

| violation | data | |
|---|---|---|
| `customer-missing` | `customer` | in no route |
| `customer-repeated` | `customer`, `times`, `routes` | visited more than once, and in which routes |
| `customer-out-of-range` | `route`, `position`, `value` | an entry that is no customer. 0, the depot, is one of them: files do not list it |
| `capacity-exceeded` | `route`, `load`, `capacity`, `excess` | |
| `late-start` | `route`, `position`, `customer`, `start`, `due`, `late` | service starts `late` units after the window closed |
| `late-return` | `route`, `end`, `due`, `late` | back at the depot after it closed |
| `fleet-exceeded` | `routes`, `limit`, `excess` | more routes than K; never under the XTW rules |

An entry out of range is left out of the replay. A customer visited twice counts, with its demand and its time, at every visit.

## Comparing results

`compareOutcomes(rules, a, b)` says how `a` stands against `b`:

- `verdict` is `better`, `equal`, `worse`, or `infeasible` when `a` is a check result that is not feasible.
- `routes` and `distance` are `a` minus `b`.
- `gap` is the distance difference as a fraction of `b`'s. It is null under the XTW rules when the numbers of routes differ, because a plan with fewer routes is usually longer and still better. Show the two differences then: "2 routes more".

`bestKnownFor(instance, rules)` is the value to compare a result with. It is null for a file that is not a published instance, and for a published instance scored by rules other than its set's.

To rank several outcomes, leave out those that are not feasible and sort the rest with `rules.compare`.

## The catalogue and the best-known snapshot

`catalogSets` lists the three sets, each with `instances`; `catalog` is all 456 in one list. An entry has `set`, `name`, `customers`, `cvrplibId` and `fingerprint`. `findInstance(name)` ignores letter case.

`loadInstance(entry, { asset, signal })` downloads and parses a published instance. Pass `asset` from `@/lib/paths`.

- **Solomon, Gehring & Homberger** come from the public mirror, pinned to one commit: first through a CDN that allows cross-origin reads, then from the repository itself.
- **XTW cannot be fetched by a page**: CVRPLIB sends no cross-origin headers and no mirror has the set. The visitor downloads the file (`instanceLinks(entry).download`, a plain link) and drops it on the page. `loadInstance` finds an XTW file only where `scripts/fetch-xtw.mjs` has filled `public/instances/xtw/`, for local work.
- **Failures**: when no address delivers the instance, it rejects with the `LabError` `instance-unavailable` (`name`, `set`, `reason`). Every file is compared with the entry's fingerprint, so a "not found" page is never taken for an instance. An aborted download rejects with the signal's own reason.

`instanceLinks(entry)` gives every address: `mirror` (`cdn`, `raw`), `local`, `download`, `bestKnownFile`, `history` (the instance's best-known values over time), `plot`. Link to CVRPLIB's; do not fetch them.

`bestKnown(entry)` is the snapshot's value of an instance: `routes`, `distance` in the unit of the set's rules, `optimal` (marked as proven optimal in the table), and for XTW `improvements` (times improved since the set was published) and `since` (when the current value was accepted). For the two older sets `routes` is what the best-known solution happens to use. `bksSnapshot.fetched` is the date to show next to every best-known value, and `BEST_KNOWN_TABLE_URL` the live table to link.

`setActivity('xtw')` counts what the page tells about a set whose values move: `instances`, `improved`, `improvements`, `provenOptimal`, `latest`.

## The baseline

`baseline(problem)` is a nearest feasible neighbour: from the depot, keep going to the customer that costs the least distance and time and can still be served, then start the next route. It is deterministic, takes about 10 ms for 1,000 customers, and is feasible on all 456 published instances, their fleet limit included. On average its distance is 49 % above the best known on XTW (with 1.4 times the routes), 51 % on Solomon and 80 % on Gehring & Homberger.

`baselineSource` is the same solver as JavaScript text, a function `solve(problem)` for the editor a visitor starts from. A test runs the text on all published instances and holds it to `baseline`.

`problem` is what `buildProblem(instance, rules)` returns and what every solver gets, a visitor's too: `n`, `matrix` (row-major, `matrix[i * (n + 1) + j]`), `demand`, `ready`, `due`, `service`, `capacity`, `vehicles` (or null for no limit), `objective`, all in the rules' unit, and `x`, `y` in the file's. It is plain data and can be posted to a worker.

The matrix takes 4 bytes per pair of nodes (4 MB at 1,000 customers) and is built for up to 5,001 nodes (`MAX_MATRIX_NODES`). Beyond that, `buildProblem` throws `matrix-size` (`nodes`, `max`): the instance can still be checked, but not solved. From about 2,000 customers on, build the matrix and run the baseline in a worker, because together they can take seconds on a slow device.

## The engine

`toEngineProblem(problem)` returns an `EngineInput`: `problem` for `engine.solve('routing', ...)`, and what the page may want to say about it: `vehicles`, `fleet`, `fixedCost`, `distanceBound`. The engine gets the same integer matrix and windows the checker uses, so it optimizes exactly what the rules score. `expectedEngineScore(input, result)` is the score the engine must give an answer the checker has checked, and `engine.parity.test.ts` holds the real engine to it.

This is one solve. The page runs the engine through `src/lab/drive/` only, which spends the visitor's time on several solves ([lab-engine.md](lab-engine.md)).

**The objective.** For "fewest routes first" every vehicle used costs `fixedCost`, one more than any plan's distance can be, so a route always outweighs the distance. That bound is `distanceBound`: the longest leg into each customer plus its leg to the depot, added up over all customers. For "distance alone" it is 0.

**The fleet.** Where the file states K, the engine gets K vehicles (`fleet.kind: 'limit'`). XTW has no limit (`'free'`): too few vehicles leave customers out, too many slow the search down. The default is the baseline's route count, which is enough (`fleet.enough`), plus a quarter and two. `toEngineProblem(problem, { vehicles })` asks for another number, up to `fleet.max`, the bound that keeps the engine's score exact (below 10⁹): with n customers, R vehicles and the longest leg L, R × (L + `fixedCost`) must stay below 10⁹ − n × L. On the published XTW instances the maximum is more than twice the default.

**The start.** Pass `start: toEngineSolution(input, baseline(problem))`. The engine places every customer before it searches, and its time limit covers that part: at 1,000 customers it takes about a second, so a one-second solve from nothing ends with customers left out. From the baseline's answer there is a complete plan at once, and the engine never returns a worse one than its start. At equal numbers of steps the two starts end about equally well (one seed on 12 instances at two step limits: the baseline start was better 15 times, worse 7 times and equal twice).

`toEngineSolution` refuses routes the engine cannot hold: `engine-fleet` (`routes`, `vehicles`) for more routes than vehicles, `engine-visit` (`customer`) for a customer twice or one that does not exist. The first can happen with the baseline of a visitor's own file whose fleet is tight: solve without a start then, as the example at the top does.

**Customers left out.** `fromEngineSolution(input, solution)` returns `routes`, `unassigned` and `fleetTooSmall`:

- `unassigned` is empty: check the routes as usual.
- `fleetTooSmall`: every vehicle is in use and customers are left. With a free fleet offer more vehicles, up to `fleet.max`; with a limit, the engine found no plan within K in the time it had.
- otherwise a vehicle is still free: the time ran out before every customer was placed, or a customer cannot be served at all. More time is the remedy, not more vehicles.

The checker reports those customers as missing, so the answer is not feasible in any case.

**What the engine cannot take.** `toEngineProblem` throws `engine-range` (`what`, `value`, `max`) when the numbers do not fit the engine's score: `cost` or `fleet` when a plan could reach 10⁹ (`ENGINE_SOFT_LIMIT`), `demand` above 2³¹ − 1 in all, `horizon` for a depot that closes at 0. It never happens on the three sets. On the publisher's larger XLTW test files, 1,047 to 10,000 customers, it starts at about 2,700 customers, and only on instances that need many vehicles; the baseline and the checker still work there. The engine runs on the others (tried up to 4,737 customers), but gets only a few steps done in a short time limit.

**Time limits.** A solve that ends at its time limit depends on the device: label it with the time it had. With a `stepLimit`, and a time limit that does not end it first, the same seed gives the same answer in every browser.

## What the page may say

AGENTS.md has the rules; this is what they mean for each number here.

- **A best-known value** is "best known in our snapshot of <date>", with the date from `bksSnapshot.fetched` and a link to the live table (`BEST_KNOWN_TABLE_URL`, or the instance's `history`). XTW values change daily: three moved in the two hours between the first snapshot and its first refresh.
- **`better`** is "better than our snapshot", never "a record" or "a new best". The table may hold a better value by now, and CVRPLIB's own checker decides (`CHECKER_URL`; with an account the solution can be published from there). Say what to do: compare with the live table, download the `.sol` file, check it there.
- **`better` on a value marked `optimal`** cannot be right. Do not celebrate it; ask the visitor to check the file at CVRPLIB and to tell us.
- **`optimal`** belongs to the table's value: "marked as proven optimal on CVRPLIB". An answer that equals it "equals a value marked as proven optimal". optimaru's answer is never "optimal" by itself: the engine gives no proof.
- **An answer that is not feasible** is compared with nothing. Show its violations.
- **The engine's result** is "optimaru's answer", computed on this device, with its time limit next to it. The baseline is ours and is not the engine: call it "a simple baseline".
- **A file that is not a published instance** has no best-known value. For `catalog-name-mismatch` say that the name is known and the data differ.
- **"Values that are being improved right now"** needs its numbers and its date: `setActivity('xtw')` with `bksSnapshot.xtwReleased` and `bksSnapshot.fetched`.
- **Nobody who holds a best-known solution is named.** The snapshot has no such field, and the scripts never read that column.

## Keeping the data up to date

### The best-known snapshot

```sh
node scripts/update-bks.mjs             # one page, and one or two small files per value that changed
node scripts/update-bks.mjs --dry-run   # the same requests, nothing written
node scripts/update-bks.mjs --history   # also read the 100 XTW history pages again; resumes when interrupted
node scripts/update-bks.mjs --offline   # no request: rebuild from the files in .cache/instances/
```

What it does:

1. Reads CVRPLIB's table and downloads the solution file behind every value that differs from the committed snapshot. Requests go one at a time, 1.5 seconds apart, with a user agent that names nobody.
2. Replays each solution with the Lab's checker when the instance file is on this machine. It refuses to write when a file, the table and the checker disagree.
3. Prints what changed and rewrites `src/lab/data/bks.json`, one instance per line.

Commit that file alone. Refresh the snapshot before a release, and whenever the page's date looks old.

### The XTW files

```sh
node scripts/fetch-xtw.mjs                     # all 100 into public/instances/xtw/, about five minutes
node scripts/fetch-xtw.mjs XTW-n101 XTW-n201   # only these
```

Sound files that are already there are skipped, and every download is checked against the catalogue before it is written.

The folder is git-ignored, and a build leaves the files out (`integrations/local-instances.mjs`), because CVRPLIB has given no permission to publish them elsewhere. **Never deploy a build made with `KEEP_LOCAL_INSTANCES=1`**: it holds them.

### The catalogue

`src/lab/data/catalog.json` holds each instance's name, CVRPLIB number, size and fingerprint. It changes only when a set does: `node scripts/build-catalog.mjs` rebuilds it from the local files and the saved table (`--check` compares without writing). A new set also needs a `SetId` and an entry in `catalogSets`, its rules in `rulesForSet`, and its name in `setOfTableName`.

## The real files

The unit tests use their own instances (`src/lab/testing/samples.ts`). Two suites also use the published files, and skip themselves with a message where these are missing:

- `src/lab/realfiles.test.ts` recognises all 456 files, replays all 456 best-known solutions (feasible; routes and cost equal to the file's Cost line and to the snapshot), writes them back, compares the mirror's 356 files with the classic ones, runs the baseline on every instance, times the largest matrix, and holds the snapshot to the saved pages.
- `src/lab/engine.parity.test.ts` runs the real engine (`public/engine/routing.wasm`) against the checker: its score of every best-known solution and of two damaged copies of each, and what it returns on six instances from its baseline start.

The files live in `.cache/instances/`, which is not committed:

```sh
node scripts/corpus.mjs --status           # what is there
node scripts/corpus.mjs --mirror           # the mirror's 356 files, a few minutes
node scripts/corpus.mjs --cvrplib          # everything of CVRPLIB's: about 1,000 requests, the better part of an hour
node scripts/corpus.mjs --from <folder>    # copy from a folder that has them already
npx vitest run src/lab --reporter=verbose  # the suites, with the numbers they find
```

Best-known solutions change. After `--cvrplib` run `node scripts/update-bks.mjs`, so that the snapshot and the solution files are of the same day.

## Terms of use

Facts as of December 2026, no legal advice.

- **XTW**: CVRPLIB's terms (<https://galgos.inf.puc-rio.br/cvrplib/en/register/terms>, section 6) say that its "instances, datasets, and challenge materials are provided for research use. Redistribution may be subject to additional terms specified in the dataset documentation"; neither the set's document nor its archive states any. So the files are neither committed nor deployed, and serving them from the public site needs CVRPLIB's written permission.
- **Solomon**: CVRPLIB serves the set under the same terms, and the Lab reads it at run time from a public repository whose owners publish it under the MIT licence. That licence is the mirror owners' grant, not the original author's, so the files are not copied into this repository either.
- **Gehring & Homberger**: the same as Solomon, from the same mirror and under the same two statements. Nothing of the set is part of this repository or of the deployed site.
- **Best-known values** are numbers with a date and a link to their source. The solution files behind them stay on the machine that fetched them.

## Reference

Everything `src/lab/index.ts` exports.

| functions | |
|---|---|
| `parseInstance(text, { fileName? }): Instance` | reads an instance in any of the three layouts; throws a `LabError` |
| `detectFormat(text): 'vrplib' \| 'solomon-text' \| null` | the layout, without parsing |
| `fingerprintOf(data): string` | 16 hexadecimal digits over an instance's numbers; equal data, equal digits |
| `chooseRules(instance): { rules, reason }` | the rules a file gets, and why |
| `defaultRules(instance): Rules` | the same without the reason |
| `rulesForSet(set): Rules`, `rulesById(id): Rules` | the rules of a set, or by `'xtw'` / `'tenths'` |
| `buildProblem(instance, rules): Problem` | the plain data a solver works on |
| `parseSolution(text): ParsedSolution` | reads a solution file; throws a `LabError` |
| `formatSolution(routes, rules, distance): string` | writes one as CVRPLIB does |
| `check(instance, rules, routes, { matrix? }): CheckResult` | the checker |
| `compareOutcomes(rules, a, b): Comparison` | how `a` stands against `b` |
| `costAgreement(rules, cost, distance): CostAgreement` | whether a file's Cost line is the computed cost |
| `baseline(problem): number[][]` | the baseline solver |
| `toEngineProblem(problem, { vehicles? }): EngineInput` | the engine's problem |
| `toEngineSolution(input, routes): RoutingSolution` | routes as the engine's solution, for `start` and `score` |
| `fromEngineSolution(input, solution): EngineAnswer` | the engine's solution as routes |
| `expectedEngineScore(input, result): EngineScore \| null` | the score the engine must give a checked answer |
| `findInstance(name): CatalogEntry \| null` | a catalogue entry by name |
| `catalogSet(id): CatalogSet` | one of the three sets |
| `instanceLinks(entry): InstanceLinks` | every address of an instance |
| `setArchiveUrl(set): string` | CVRPLIB's archive of a whole set (.7z) |
| `loadInstance(entry, { asset?, signal?, fetch? }): Promise<Instance>` | downloads a published instance |
| `instanceAddresses(entry, asset?): string[]` | where it looks, in order |
| `bestKnown(entryOrName): BestKnown \| null` | the snapshot's value of an instance, for lists |
| `bestKnownFor(instance, rules): BestKnown \| null` | the value a result may be compared with |
| `setActivity(set): SetActivity` | how much a set's values have moved |
| `isLabError(value): value is LabError` | a refusal, not a bug |
| `isqrt(v)`, `roundedDistance(dx, dy)`, `truncatedTenths(dx, dy)` | the exact integer square root (up to 2⁵²) and the two distance rules |

| values | |
|---|---|
| `LabError` | the class of every refusal: `code`, `data`, `line`, `message` |
| `xtwRules`, `tenthsRules`, `allRules` | the rules objects, and both in a list for a switch |
| `baselineSource` | the baseline as JavaScript text |
| `catalogSets`, `catalog` | the sets, and all instances |
| `bksSnapshot` | `fetched`, `source`, `xtwReleased` (ISO dates in UTC) |
| `BEST_KNOWN_TABLE_URL`, `CHECKER_URL`, `CONVENTIONS_URL`, `CVRPLIB_URL`, `XTW_DOCUMENT_URL` | CVRPLIB's pages, for links |
| `MIRROR_COMMIT`, `XTW_LOCAL_DIRECTORY` | where instance files are read from |
| `MAX_NODES`, `COORD_MAX`, `TIME_MAX`, `DEMAND_MAX`, `CAPACITY_MAX`, `VEHICLES_MAX`, `MAX_MATRIX_NODES` | the limits |
| `ENGINE_SOFT_LIMIT`, `ENGINE_LATE_UNIT` | the engine's score: exact below the first; late starts count in started units of the second |

A `Rules` object has `id`, `unit` (1 or 10 units per displayed unit), `decimals`, `objective` (`'routes-then-distance'` or `'distance'`), `fleetLimited`, and:

| | |
|---|---|
| `distance(dx, dy)` | one distance, in units |
| `matrix(instance)` | all of them |
| `fleetLimit(instance)` | the most routes allowed, or null |
| `time(fileValue)` | a time of the file, in units |
| `compare(a, b)` | negative when `a` is better, 0 when equal; does not look at feasibility |
| `formatDistance(units)` | "14427", "827.3": what files hold. Differences may be negative |
| `formatOutcome(outcome)` | "9 / 14,427", "1,068.0": what the published tables show |
| `toDisplay(units)` | a number for a chart or a locale's own formatting, with `decimals` decimals |
| `parseDistance(text)` | the units of a written distance, or null |

Types, all exported: `Instance`, `InstanceField`, `InstanceFormat`, `InstanceWarning`, `InstanceWarningCode`, `ParseInstanceOptions`, `Rules`, `RulesId`, `RulesReason`, `Objective`, `Outcome`, `Problem`, `ParsedSolution`, `CheckOptions`, `CheckResult`, `RouteReport`, `Stop`, `Violation`, `ViolationCode`, `Comparison`, `CostAgreement`, `EngineInput`, `EngineInputOptions`, `EngineAnswer`, `CatalogEntry`, `CatalogSet`, `InstanceLinks`, `SetId`, `BestKnown`, `SetActivity`, `LoadInstanceOptions`, `LabErrorCode`, `LabErrorData`.
