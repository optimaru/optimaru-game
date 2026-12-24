# The Lab's code runner

`src/lab/run/` runs a visitor's own solver, in JavaScript or in Python, in the visitor's browser. The page hands it a program, a problem and a time limit, and gets back routes, output and errors as plain values. A program counts as untrusted, also when the visitor wrote it, because people paste what they find. So it runs without a network, without storage and without a way to the page, and it ends at its time limit whatever it does.

```ts
import { createCodeRunner } from '@/lab/run';

const runner = createCodeRunner(); // one per page; nothing is loaded yet
void runner.preload('python'); // optional: loads Python ahead of the first run

const run = runner.run(
  { language: 'python', source, problem, timeLimitMs: 10_000, seed: 1, start }, // problem: buildProblem(instance, rules)
  {
    onPhase: (phase) => showPhase(phase), // loading, with its progress, then running
    onReport: ({ routes, elapsedMs }) => draw(routes), // at most 20 times a second, always the latest one
    onLog: ({ level, text, cut }) => print(level, text), // console.log, print, and the way to an error
  }
);
stopButton.onclick = run.stop;
const { status, routes, elapsedMs, reports, error } = await run.result; // never rejects
```

`types.ts` documents every field and is the contract with the page. Routes come as arrays of whole numbers, and nothing else about them has been checked: the page gives them to the Lab's checker, like any other answer. Only a press of the Run button starts a program, never a link.

| Where | What |
| --- | --- |
| `types.ts` | the contract |
| `runner.ts` | `createCodeRunner()`: one sandbox, one run at a time, the page's own clock |
| `frame.ts` | the frame: its document, its policy, who may send messages |
| `messages.ts` | the messages that may come out of the frame, and the check each of them goes through |
| `limits.ts`, `hints.ts` | every number that bounds a run; what to do about the mistakes the runner recognizes |
| `sandbox/frame.js`, `sandbox/supervisor.js` | ours, inside the frame: pass messages on; start, time and kill programs |
| `sandbox/program.js` | the worker a program runs in: `problem`, `lab`, the console, answers, errors |
| `sandbox/python.js`, `sandbox/bridge.py` | start Python in that worker; the same things on the Python side |
| `python-files.ts`, `integrations/pyodide.mjs` | download Python; serve it |
| `starters.ts`, `starters/` | the programs a visitor starts from |
| `check/`, `src/pages/code-check.astro` | the programs and probes of `/code-check/` |

## Writing a program

A program defines one function, `solve(problem, lab)`, and returns the routes: a list of routes, each a list of customers (1 to n) in the order they are visited, without the depot.

| `problem` | |
| --- | --- |
| `n` | the number of customers. They are numbered 1 to n, and 0 is the depot |
| `d[i][j]` | the distance from i to j, which is also the travel time |
| `matrix` | the same numbers in one flat list, row by row: `matrix[i * (n + 1) + j]` |
| `demand[i]`, `capacity` | what a customer takes, what a vehicle holds |
| `ready[i]`, `due[i]` | service must start within this window. A vehicle that comes early waits. For the depot: when routes leave, and when they must be back |
| `service[i]` | how long the service takes |
| `vehicles` | the most routes allowed, or `null` when there is no limit |
| `objective` | `'routes-then-distance'` (XTW) or `'distance'` (Solomon, Gehring & Homberger) |
| `x[i]`, `y[i]` | the coordinates, in the file's units |
| `name`, `rules`, `unit` | the instance, the rules it is scored by, and how many units make 1 on the page |

Every number is a whole number in one unit (tenths for the two older sets), so adding them up loses nothing.

| `lab` | in Python | |
| --- | --- | --- |
| `report(routes)` | the same | hands over a better answer while the search goes on. It is checked and drawn at once |
| `timeLeft()` | `time_left()` | the time until the program is stopped: milliseconds, in Python seconds |
| `random()` | the same | a number from 0 up to 1. The same seed gives the same series, so a run can be repeated |
| `start` | the same | the answer to start from, or `null` |

In Python the names are the same and `null` is `None`. A program that is stopped at its limit counts with its last report, so a search that reports every better answer loses nothing. After the limit it has half a second to return by itself.

### In JavaScript

```js
// Plan after plan, each from another order of the customers. The best one counts.
function solve(problem, lab) {
  const { n, d, demand, ready, due, service, capacity, vehicles, objective } = problem;

  // In the given order, each customer goes to the end of the route where that adds the least, or opens a new one.
  function build(order) {
    const routes = [];
    let distance = 0;
    for (const c of order) {
      let chosen = null;
      let least = Infinity;
      for (const route of routes) {
        const start = Math.max(route.leaves + d[route.at][c], ready[c]);
        const added = d[route.at][c] + d[c][0] - d[route.at][0];
        const onTime = start <= due[c] && start + service[c] + d[c][0] <= due[0];
        if (onTime && route.load + demand[c] <= capacity && added < least) {
          chosen = route;
          least = added;
        }
      }
      if (chosen === null) {
        chosen = { customers: [], at: 0, leaves: ready[0], load: 0 };
        least = d[0][c] + d[c][0];
        routes.push(chosen);
      }
      chosen.customers.push(c);
      chosen.leaves = Math.max(chosen.leaves + d[chosen.at][c], ready[c]) + service[c];
      chosen.load += demand[c];
      chosen.at = c;
      distance += least;
    }
    return { routes: routes.map((route) => route.customers), distance };
  }

  // One route too many outweighs any distance. Where the fewest routes come first, every route does.
  const free = objective === 'distance' ? (vehicles ?? n) : 0;
  const customers = Array.from({ length: n }, (_, i) => i + 1);
  let best = null;
  let price = Infinity;
  let plans = 0;
  while (best === null || lab.timeLeft() > 0) {
    // By the end of their time windows, shaken a little.
    const key = due.map((time) => time + 0.2 * due[0] * lab.random());
    const { routes, distance } = build(customers.sort((a, b) => key[a] - key[b]));
    const total = distance + 1e9 * Math.max(0, routes.length - free);
    plans += 1;
    if (total < price) {
      best = routes;
      price = total;
      lab.report(best);
    }
  }
  console.log(plans, 'plans');
  return best;
}
```

Any way to write the function works: `async`, an arrow function in a `const`, `export default`. `import` and `require` do not, because there is nothing to import from. Up to 2,000 customers the rows of `problem.d` are plain arrays; above that they are typed arrays, which read the same and need no memory of their own. Besides the language there are `console`, timers, `performance`, `crypto`, `structuredClone`, `TextEncoder` and `TextDecoder`, `Blob`, `URL`, `MessageChannel`, `AbortController` and `WebAssembly`. Everything else a worker usually has is taken away before the program is loaded (`KEPT` in `sandbox/program.js`).

### In Python

```python
# Plan after plan, each from another order of the customers. The best one counts.
def solve(problem, lab):
    d, demand, ready, due, service = problem.d, problem.demand, problem.ready, problem.due, problem.service

    # In the given order, each customer goes to the end of the route where that adds the least, or opens a new one.
    def build(order):
        routes, ends, distance = [], [], 0  # ends: per route its last customer, when the vehicle leaves there, its load
        for c in order:
            chosen, least = None, float("inf")
            for k, (at, leaves, load) in enumerate(ends):
                start = max(leaves + d[at][c], ready[c])
                added = d[at][c] + d[c][0] - d[at][0]
                on_time = start <= due[c] and start + service[c] + d[c][0] <= due[0]
                if on_time and load + demand[c] <= problem.capacity and added < least:
                    chosen, least = k, added
            if chosen is None:
                chosen, least = len(routes), d[0][c] + d[c][0]
                routes.append([])
                ends.append((0, ready[0], 0))
            at, leaves, load = ends[chosen]
            routes[chosen].append(c)
            ends[chosen] = (c, max(leaves + d[at][c], ready[c]) + service[c], load + demand[c])
            distance += least
        return routes, distance

    # One route too many outweighs any distance. Where the fewest routes come first, every route does.
    free = 0
    if problem.objective == "distance":
        free = problem.n if problem.vehicles is None else problem.vehicles
    best, price, plans = None, float("inf"), 0
    while best is None or lab.time_left() > 0:
        # By the end of their time windows, shaken a little.
        key = [time + 0.2 * due[0] * lab.random() for time in due]
        routes, distance = build(sorted(range(1, problem.n + 1), key=key.__getitem__))
        total = distance + 10**9 * max(0, len(routes) - free)
        plans += 1
        if total < price:
            best, price = routes, total
            lab.report(best)
    print(plans, "plans")
    return best
```

`async def solve` works too. The standard library is all there is: no package can be installed. `problem["n"]` is `problem.n`. Up to 2,000 customers `problem.matrix` and the rows of `problem.d` are lists; above that they are arrays of the module `array`, which read the same and are a fifth of the size. What goes to `sys.stderr` is shown as a warning.

## What the sandbox guarantees

```
page (runner.ts)                     checks every message, has a clock of its own, can remove the frame
└─ frame (sandbox/frame.js)          sandbox="allow-scripts": an origin of its own; a policy that allows no request
   └─ supervisor (a worker, ours)    starts and kills programs, keeps the time, bounds reports and output
      └─ program (a worker)          one visitor's program, once
```

| A program cannot | because |
| --- | --- |
| reach the network | the frame's Content-Security-Policy starts from `default-src 'none'` and has `connect-src 'none'`: no request of any kind, no script, picture or style sheet from an address. Only scripts that are already inside run (`script-src` allows inline, blob and `eval`), and the workers inherit the policy |
| read or write what the site stores | the frame has `sandbox="allow-scripts"` and nothing else, so its origin is opaque: no cookies, no local storage, no IndexedDB, no channel to the site |
| reach the page | a worker has no document, no `parent` and no `top`. The frame around it cannot read the page either, send it elsewhere or open a window |
| pass for another run | every run has a random 128-bit token. A program never sees it, and the page takes no message without it |
| hand the page anything but routes and text | answers travel as whole numbers in one typed array, output as strings. The supervisor checks their shape, `messages.ts` checks it again and copies everything into new plain values |
| go on after its limit | killing a worker ends whatever it is doing. The supervisor does it half a second after the limit. If it does not answer, the page removes the frame a second later, and the next run gets a new one |
| slow the page down | what a program posts arrives on the supervisor's thread. That passes on at most one message every 50 ms, with the latest report, and cuts the output off |
| leave something for the next run | every run has a worker of its own, in Python an interpreter of its own |

Each line is tried by a program of `/code-check/`, together with the same attempts from outside the sandbox, which do get through (see [Testing](#testing)). The names of the platform (`fetch`, `postMessage`, `Worker` and so on) are also removed from the program's world. That is for clear errors and against accidents: the frame holds without it, and the probes test it without it.

### What it does not bound

- **Memory.** No browser lets a page limit it. A program that takes all there is ends its own worker, the process of the frame, or the whole tab, depending on the browser. In Chrome on a desktop a sandboxed frame has a process of its own: the page survives, says after ten seconds that the sandbox stopped answering, and the next run works. In a browser that keeps the frame in the page's process the tab goes down with it, so the page must have saved the visitor's text by then.
- **One processor core**, until the time limit.
- **Wrong answers.** The checker is there for those.

### What the host must not do

The site needs no special headers and works below a path. But a frame made from text (`srcdoc`) inherits the policy of the page around it, so a host that adds a Content-Security-Policy to the site has to allow what the frame's own does: `script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:` and `worker-src blob:`. Without the two for blobs nothing starts, and the page says that the sandbox could not be loaded; without `'unsafe-eval'` JavaScript programs end with an error, and Python needs at least `'wasm-unsafe-eval'`. A policy on frames makes no difference.

## A run, step by step

1. The first call creates the frame. Its script starts the supervisor, and the supervisor keeps one worker per language ready for the next run.
2. `run()` stops the run before, waits until that one has ended, and for Python also until the language is there (`onPhase` with the progress). Then it posts the program, the problem and the limits.
3. The program's worker builds `problem` and `lab`, takes the platform away and loads the program's text. The clock starts with the program's first statement, so neither the download nor the start of Python counts.
4. Reports and output go to the supervisor, which stamps them with its own clock and passes them on.
5. The run ends when `solve` returns or throws, when the visitor stops it, or half a second after the time limit. The outcome has what `solve` returned or, in the other cases, the last report. `status` says which it was.
6. The worker is killed, and a new one gets ready.

During a run the supervisor gives a sign of life every second. After ten seconds of silence the page gives the frame up. A page that was asleep itself, like a closed laptop's, starts counting again.

## Limits

All of them are in `limits.ts`.

| Name | Value | What happens there |
| --- | --- | --- |
| `sourceChars` | 1,000,000 | a longer text is refused |
| `longestMs` | 3,600,000 | the longest time limit a caller can ask for: an hour |
| `graceMs` | 500 | the time a program has after its limit to return by itself |
| `killMs` | 1,000 | the time the supervisor then has to confirm that the program is gone, before the page removes the frame |
| `startMs` | 30,000 | the time the frame has to start, and a worker to begin with a program |
| `silenceMs` | 10,000 | the silence after which the page gives the frame up |
| `flushMs` | 50 | the time between two messages to the page |
| `reportBurst` | 5,000 | reports a program may hand over at once |
| `reportsPerSecond` | 1,000 | how fast that allowance comes back. Beyond it, `lab.report` takes its time |
| `logLines` | 1,000 | lines of output. The next one is a last line that says so (`cut`) |
| `logChars` | 200,000 | characters of output in all |
| `logLineChars` | 4,000 | characters of one line. The rest of it is cut |

An answer may have 4 n + 1,000 numbers (`maxCells`): enough for a wrong answer to reach the checker, which says what is wrong with it. A larger one is an error.

## Errors

An error has the message in the language's own words, the line and the column in the visitor's text when they are known, and for the common mistakes a hint in the page's languages (`hints.ts`). When it happened inside other functions, the way there is the last entry of the output: function by function, with their lines.

| Hint | When |
| --- | --- |
| `no-solve` | the program defines no function `solve`, or one that does not take the problem and the lab |
| `no-routes` | `solve` returned something else than a list of lists of whole numbers. The message says what, and where |
| `bad-report` | `lab.report` got something else than that |
| `no-package` | a Python module that is not in the standard library |
| `alone` | `require`, `window`, `fetch`, an `import` and the like: a program has no page, no network and no modules |
| `too-deep` | a recursion that does not come to an end |
| `crashed` | out of memory, or a frame that fell silent |
| `not-loaded` | the sandbox or Python could not be loaded. The next run tries again |

A few things are errors on purpose: an exception in a timer or a promise nobody waits for ends a JavaScript run, because the program would otherwise hang until its limit. In Python an exception in a lost `asyncio` task is written to the output and the program goes on, as Python does it. `sys.exit()` is an error like any other exception.

The clock's first call stands in front of the program's text, on its first line. `sandbox/program.js` takes it off again from the columns there.

## Python

Python is [Pyodide](https://github.com/pyodide/pyodide): CPython compiled to WebAssembly. Four files of its npm package are needed, and `integrations/pyodide.mjs` serves them from the site itself, below `/pyodide/<version>/`: from `node_modules` in development, and as copies in `dist/`. Nothing is committed, and nothing comes from another host. The version is in the address, so a host may let browsers keep the files for good.

| File | Bytes | gzip | brotli |
| --- | --- | --- | --- |
| `pyodide.asm.wasm` | 9,597,892 | 3,546,144 | 2,739,076 |
| `python_stdlib.zip` | 2,545,550 | 2,503,171 | 2,487,047 |
| `pyodide.asm.mjs` | 1,250,259 | 260,094 | 207,278 |
| `pyodide.mjs` | 17,758 | 7,082 | 6,389 |
| all of 314.0.8 | 13,411,459 | 6,316,491 | 5,439,790 |

A visitor who never picks Python never downloads any of it. Compression more than halves the download, so it is worth a look whether the host compresses `.wasm` files too, and not only text.

The sandbox has no network, so the page downloads the files (`python-files.ts`), counts the bytes for the progress and hands them in. The supervisor compiles the module once. In the program's worker `sandbox/python.js` starts the interpreter from the bytes: Pyodide's loader asks `fetch` for its files, and while it starts, `fetch` is a stand-in that answers with what is already there. Its package index is empty, so every package is simply missing.

Every run gets a new interpreter: names, imported modules and changed built-ins of one run are not there in the next. The download and the compilation are not repeated, and the next interpreter starts as soon as a run has ended, so it is usually ready when Run is pressed again.

Another version of Pyodide:

1. Read its change log for the loader's options (`createPyodideModule`, `indexURL`, `lockFileContents`) and what it fetches while it starts. `sandbox/python.js` stands on those.
2. Open `/code-check/` in all three browser engines.
3. Bring section 4 of `THIRD-PARTY-LICENSES` up to date. `python-files.test.ts` fails until it names the new version. The libraries inside and their versions are in `cpython/Makefile` and `Makefile.envs` of Pyodide's repository.

## The starter programs

Two in each language, the same two: the nearest neighbour, which is the Lab's baseline line by line, and a local search. They are complete programs of the interface above, meant to be read and changed. Both break no rule on any instance that has an answer within its number of vehicles, as far as we have tried, and where a customer cannot be served at all they serve the others.

The local search starts from the nearest neighbour or from `lab.start`. Then it makes one of two small changes at random, over and over: two routes swap their ends, or up to three customers in a row move to another place. A change that breaks a rule is dropped. One that makes the plan a little worse is sometimes kept (simulated annealing), often at first and hardly ever at the end. Where the fewest routes come first, a route has a price that depends on how few customers it has, so short routes empty themselves.

What they reach in 10 seconds, against the best known value of our snapshot, measured through this runner in Chromium on a laptop on 24 December 2026:

| Instance | Best known | Nearest neighbour | Local search, JavaScript | Local search, Python |
| --- | --- | --- | --- | --- |
| R101 | 1637.7 | +16.6 % | +0.1 % | +0.1 % |
| C101 | 827.3 | +6.2 % | 0.0 % | 0.0 % |
| RC101 | 1619.8 | +27.2 % | +0.9 % | +2.6 % |
| XTW-n101 | 9 routes, 14,427 | 12 routes, 22,888 | 9 routes, 14,737 | 9 routes, 14,903 |
| XTW-n200 | 18 routes, 33,012 | 29 routes, 54,975 | 18 routes, 34,089 | 19 routes, 36,121 |
| XTW-n401 | 34 routes, 82,970 | 45 routes, 106,039 | 39 routes, 85,380 | 42 routes, 93,213 |

In those 10 seconds the JavaScript program tried 8 to 12 million changes and the Python one about a million. On another device the figures are others.

## Differences between browsers

Found with `/code-check/` in Playwright's builds of Chromium 161, Firefox 162 and WebKit 27.2. The runner evens out what it can.

- **Module workers** from a blob do not start in Chromium inside a frame with an opaque origin. That is why every worker here is a classic one and the program is loaded with `importScripts`.
- **Lines of errors** come out the same everywhere. For a syntax error WebKit gives the wrong column, so the page gets the line alone. For a recursion without an end Chromium names the head of the function or the call in it.
- **A recursion without an end** goes past the worker's own error handler in Firefox. The supervisor catches it.
- **A killed worker** goes on in WebKit for as long as it is inside WebAssembly, even when its frame is gone and the page is reloaded. A Python program that runs into its limit therefore ends itself a tenth of a second before the supervisor would end it (`endsItself` in `sandbox/python.js`). In WebKit alone, a program that is stopped by hand in the middle of a loop goes on out of sight until its time limit, and a single long call inside the interpreter (`sum(range(10**12))`) until it is done or the tab is closed.
- **A cache of its own**: WebKit lets a frame with an opaque origin open `caches`. It is not the site's, and a program does not see it.
- **Firefox** writes a deprecation warning to the console whenever Python starts. It comes from Pyodide's code.
- **Processes**: Chrome on a desktop runs the frame in a process of its own. Playwright's headless Chromium keeps it in the page's, so a program that takes all the memory there takes the page down with it. No test does that.

## Testing

- `npx vitest run src/lab/run` runs the unit tests: the check of messages, the page's side with a sandbox that misbehaves, the supervisor with its limits, the program's worker in a Node context (with stacks recorded in the three browsers), the Python side and the starters on the `python3` of the machine, the download, and this page's programs and tables. The Python ones are skipped with a reason where there is no `python3`.
- `/code-check/` runs 49 programs and probes in the real sandbox, one line each, and says at the end whether all of them passed. It is a page of the site that nothing links to, so it can be opened wherever the site is served, also on a phone. `?only=walls` runs one group (`programs`, `mistakes`, `hostile`, `walls`), and `?only=none` nothing: then the page offers `window.lab` for programs of one's own.
- `tests/e2e/code-runner.spec.ts` opens that page, and watches from outside the page that nothing leaves the sandbox, that Python is downloaded only when it is needed and only once, and that a failed download is tried again. The suite runs in Chromium. For WebKit and Firefox open `/code-check/` with them.

In the console of `/code-check/?only=none`, with the text of an instance file in `text`:

```js
const { buildProblem, check, createCodeRunner, defaultRules, parseInstance, starters } = window.lab;
const instance = parseInstance(text);
const rules = defaultRules(instance);
const { language, source } = starters.find((starter) => starter.id === 'search');
const request = { language, source, problem: buildProblem(instance, rules), timeLimitMs: 10_000 };
const { routes } = await createCodeRunner().run(request, { onLog: ({ text }) => console.log(text) }).result;
check(instance, rules, routes);
```
