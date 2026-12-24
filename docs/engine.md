# The engine in the browser

The opponent in every game is the [optimaru](https://github.com/optimaru/optimaru) engine itself: C++, compiled to WebAssembly, running in a Web Worker on the visitor's device. This page is about that build: how to call it, why its answers are the same for everyone, how it is made, and how to add a module.

A **module** is one optimaru use case behind a small C++ wrapper: `routing` is vehicle routing, `maxcut` is max-cut. One is a model of this site's own on the engine's generic solver: `works`, the week of Whole Works. A module is three files in `public/engine/`, which are committed, so the site builds and its tests run without a C++ compiler:

- `<module>.wasm`: the engine, the use case and the wrapper, compiled;
- `<module>.mjs`: the loader script the compiler writes for it;
- `<module>.json`: what the two were built from (releases, flags, sources), their sizes and their hashes.

| Where | What |
| --- | --- |
| `engine/engine.json` | the pins: the optimaru release (tag and commit) and the Emscripten release |
| `engine/build.mjs` | the build |
| `engine/src/<module>.cpp`, `<module>.json` | a module: its wrapper, and the engine sources it needs |
| `engine/src/common.hpp`, `engine/src/ext/` | what all wrappers share, and the step hook |
| `engine/licenses/` | the licenses of the runtime libraries inside a `.wasm` |
| `src/lib/engine/types.ts` | the contract: every module's problem and solution, the options, the results, the errors |
| `src/lib/engine/index.ts` | `getEngine()`, the site's way in; `client.ts` is its pool of workers, `worker.ts` the worker |
| `src/lib/engine/node.ts` | `createNodeEngine()`: the same modules in-process, for tests and scripts |
| `src/lib/engine/samples/<module>.ts` | one sample problem per module, for `/engine-check/` and the end-to-end test |

## Calling the engine

```ts
import { getEngine } from '@/lib/engine';

const handle = getEngine().solve(
  'routing',
  problem,
  { timeLimitMs: 60_000, stepLimit: 3000, seed: 1 },
  (best) => draw(best.solution), // optional: every new best
  ({ steps, elapsedMs }) => show(steps, elapsedMs) // optional: about ten times a second
);
const { solution, score, reproducible } = await handle.result;
```

`score(module, problem, solution)` is the engine's own score of any answer, without a search. `preload(module)` downloads a module ahead of its first solve. `types.ts` documents every field; this is what it takes to use them well.

### Limits

| `timeLimitMs` | `stepLimit` | The solve ends | `reproducible` |
| --- | --- | --- | --- |
| 0 | any | after the construction; a complete `start` comes back unchanged | true |
| above 0 | above 0 | after that many steps, or when the time is up | true unless the time ended it |
| above 0 | 0 or absent | when the time is up | false |

- **A par needs a step limit**, with a time limit far above what the solve takes (the samples use 60 seconds). The answer is then the same for everyone. On a device so slow that the time limit ends the solve after all, `reproducible` is false and the answer is not the par.
- **The construction comes first and reports nothing** until it is done: next to nothing for a puzzle, seconds for a thousand customers (see [Size and speed](#size-and-speed)). With a step limit it always runs to its end, whatever the time limit. Without one the time limit covers it too and may cut it short: a second may not be enough for a thousand customers, and routing then leaves out those it did not get to.
- **A solve may end before its limits**, when nothing is left to search for: the loading module stops once every item is on the floor, and routing with `lateUnitsPerLeftOut` at its first plan that keeps every rule (how the Lab uses that, solve after solve, is in [lab-engine.md](lab-engine.md)).
- **`cancel()`** ends the solve at once, wherever it is. The promise resolves with the best so far and `cancelled: true`, or rejects when there is none yet.

### A part that is settled

Every module can be told what is decided already, and then decides only the rest. That is what "Optimize from here" is made of. The answer is always a whole one, with the settled part in it.

| Module | Field of the problem | What it settles |
| --- | --- | --- |
| `routing` | `fixed` | the customers each vehicle visits first, in their order |
| `maxcut`, `knapsack` | `fixed` | per vertex or item one side or the other (1 or 0), -1 for an open one |
| `loading` | `fixed` | per item where it lies, null for an open one |
| `jobshop` | `fixed` | per operation when it starts, -1 for an open one |
| `qap` | `fixed` | per facility its location, -1 for an open one |
| `works` | `keptRuns`, `keptTrips` | the switches that stay on (1); every other one (0) is open |

A problem without the field is solved exactly as before. With it, two modules search differently, because little is left to move: `routing` kicks harder (after the default ones a search with few open customers never got out of its first valley), and `loading` uses a model of its own on the generic solver, as the engine's use case has no items that stay put. The comments at the top of the wrappers have the reasons.

### Errors

Every failure is an `EngineError`. Its `reason` says what to do about it, its message is for a developer:

| `reason` | What happened | What to do |
| --- | --- | --- |
| `refused` | the engine cannot work with the input; the message names the field and says what it must be | fix the caller |
| `unavailable` | there is no engine to ask: the module could not be fetched, the browser cannot run it, or its worker died | offer another try: the next call starts afresh |
| `cancelled` | `cancel()` came before the first answer | nothing |

A callback that throws ends the solve too, and the promise rejects with what it threw.

### Workers

Every solve runs in a worker, so the page never blocks and several solves can run side by side. There are at most as many workers as the device has cores less one, but at least one and never more than four; a call beyond them waits its turn, `score` and `preload` included. A free worker is used again, preferably one that has the module already, and two are kept when there is nothing to do. `cancel()` terminates the worker, which cannot hear anything while it solves; nothing is lost, as the page has every best already. A module instance that grew beyond 64 MiB is let go after its solve, because WebAssembly memory never shrinks.

### Under Node

```js
// try.mjs, run with "node try.mjs": Node reads these TypeScript files as they are
import { createNodeEngine } from './src/lib/engine/node.ts';

const engine = createNodeEngine();
const { score } = await engine.solve('maxcut', problem, { timeLimitMs: 60_000, stepLimit: 5000 }).result;
```

A solve blocks the thread here, so `cancel()` works from inside a callback only. For Node to read them, the files behind `node.ts` import each other by relative path with the `.ts` extension.

## The same answer everywhere

The same module, problem, seed and step limit give the same answer, new best by new best, in every browser and under Node, as long as `reproducible` is true. That is what makes a par a par. It rests on four things:

- **Integers.** Problems and scores are whole numbers that a double holds exactly. A wrapper refuses anything else, and anything so large that a score could leave that range.
- **Nothing from the browser.** The random numbers come from the engine's own generator and the seed. `exp`, `log` and `pow` are compiled into the module, and WebAssembly arithmetic is the same on every device.
- **One thread.** A module runs one search and never starts a thread.
- **No clock.** The engine steers a search by the share of its budget that is used up, by time or by steps, whichever is further. With a step limit a wrapper takes the time out of that: it tells the engine that its time starts far in the future, and looks at the time limit itself, between two steps, where all it can do is end the solve (`play::Solve` in `common.hpp`).

Two tests stand behind it. Each module's own test solves again and again with one seed, on a used and on a new instance, and compares everything but the times. `tests/e2e/engine.spec.ts` solves every sample in the browser and compares a hash over every new best (step, score, solution) with the one Node computes. It runs in Chromium; when this page was written it was also run in Playwright's builds of Firefox 162 and WebKit 27.2, for all seven modules, with the same answers.

So a par changes only when the build does. A new optimaru release changes the answers; a new Emscripten release may, as it brings its own `exp`, `log` and `pow`. `routing.test.ts` pins the whole course of one solve and fails on either.

The costs a game computes must be the same everywhere too. Whole numbers, `+ - * /`, `Math.sqrt` and rounding are; `Math.hypot`, `Math.pow`, `**` and the trigonometric functions may differ in the last digit from one browser to the next.

## The build

```sh
npm run engine:build                        # every module
npm run engine:build routing maxcut         # these two
npm run engine:build -- --jobs 2 routing    # no more than two compilers at once
npm run engine:build -- --check             # are the committed files up to date? (npm test asks this too)
```

The top of `engine/build.mjs` lists the other options.

A build needs the Emscripten release that `engine/engine.json` names, and accepts no other: `emsdk install <version> && emsdk activate <version>`. It looks for it in `$EMSDK`, on `PATH` and in `~/.cache/emsdk`. The engine's source is cloned at the pinned tag into `.cache/optimaru` the first time. A checkout at another commit, or with a changed or added file, is refused: the modules are built from unmodified sources, as `NOTICE` says.

Each `<module>.json` holds an **input hash** over everything in this repository that determines the two other files: the wrapper, `common.hpp`, the step hook, the module's description, the flags and the pins. `--check` computes it again and compares, which needs no Emscripten. So a wrapper that was edited and not rebuilt fails `npm test`. The hash is also compiled into both files, which is how a loader and a `.wasm` of different builds are told apart. The files are the same bytes wherever the repository is checked out.

### Flags

`engine/build.mjs` holds them, for every module alike. The figures are from the routing module (see [Size and speed](#size-and-speed)).

| Compiler | Why |
| --- | --- |
| `-O2` | `-O3` is no faster and 7 KB larger after gzip; `-Os` is 25 KB smaller and 8 to 13% slower |
| `-fwasm-exceptions` | The engine refuses a bad problem by throwing. WebAssembly's own exceptions cost next to nothing until one is thrown; with exceptions emulated in JavaScript a solve takes 1.7 to 2 times as long. This is the older of their two encodings, which Chrome 95, Firefox 100 and Safari 15.2 read; the newer one needs Chrome 137, Firefox 131 or Safari 18.4 |
| `-ffp-contract=off` | No compiler may fuse a multiplication and an addition, which rounds differently |
| `-fno-strict-aliasing` | No surprise from a cast. It costs nothing that can be measured |
| `-DNDEBUG`, `-std=c++17` | No assertions; the engine's language standard |
| `-Wall -Wextra`, `-Werror` for wrappers | The engine compiles without a warning, and so must a wrapper |

| Linker | Why |
| --- | --- |
| `-lembind` | The wrappers take and give JavaScript values |
| `-sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=web,worker,node` | One file that loads in a page, in a worker and under Node, and leaves nothing global |
| `-sALLOW_MEMORY_GROWTH`, `-sMAXIMUM_MEMORY` of 2 GiB | A module starts with 16 MiB, enough for 400 customers, and takes more when it needs it: 40 MiB for 1,000 customers, 130 MiB for 2,000. When there is no more, the solve is refused with a message, and the module goes on working |
| `-sSTACK_SIZE` of 1 MiB, `-Wl,--stack-first` | The deepest stack measured is 11 KiB, from 8 to 2,000 customers. The stack lies below the data, so one that ran over would stop the module instead of overwriting something |
| `-sFILESYSTEM=0`, `-sASSERTIONS=0`, `-sSUPPORT_LONGJMP=0`, `--no-entry` | Nothing here is used, so none of it is downloaded |
| `-sDYNAMIC_EXECUTION=0` | No `eval`: the modules run under a content security policy that allows `'wasm-unsafe-eval'` but not `'unsafe-eval'` |
| `-sINCOMING_MODULE_JS_API`, `-sEXPORTED_RUNTIME_METHODS` | The loader takes the few options that are used, and shows nothing but the wrapper's three functions |

The modules run in Chrome 95, Firefox 114, Safari 15.4 and later (exceptions, workers that are ES modules, the loader script). That asks no more of a browser than the site's other scripts do, which are built for Chrome 111, Firefox 114 and Safari 16.4.

There are no threads, so no `SharedArrayBuffer` and no special response headers: any static host will do, as long as it sends `.mjs` with a JavaScript type. A host that sends `.wasm` without its type (`application/wasm`) works too, only a little slower.

### The step hook

The engine has an extension point for a build's own hooks: it includes `optimaru/ext/run.hpp` when that is on the include path (`docs/extending.md` in its repository). Ours is `engine/src/ext/optimaru/ext/run.hpp`. At the head of every step it counts the step, which is where `steps` comes from, and about once a millisecond it lets the wrapper look at the clock, for `onProgress` and for the time limit of a step-limited solve. It never hands anything to the search, which takes the same steps with it and without it.

### Loading, and old files in caches

The bundler never sees a module: `getEngine()` fetches it from `public/engine/` at run time. The page compiles the `.wasm`, once for all workers, and hands it to them; a worker imports the `.mjs` by its URL. Both URLs carry the first digits of the input hash (`routing.wasm?v=e58e69d13b24`), so a new build of a module has new addresses. If a cache still answers with an old file, the hash inside it gives it away, and the page fetches both files once more past every cache before it gives up.

The only thing bundled is each module's input hash, read out of `public/engine/<module>.json`. The dev server remarks on that once per module ("Assets in public directory cannot be imported from JavaScript"), which is harmless.

## Inside a wrapper

A wrapper turns the module's problem into the engine's, solves it, and turns the engine's answer back. It exports three functions through embind. This is the shape of all of them; `engine/src/maxcut.cpp` is a short real one, `routing.cpp` the most thorough:

```cpp
val solve(val problemInput, val optionsInput, val hooks) {
    return play::answer([&] {
        play::Solve run(optionsInput, hooks);              // first: its clock is the solve's
        const Problem problem = readProblem(problemInput); // validated, with a play::Reader
        Model model = buildModel(problem);                 // the use case's own type
        if (run.hasStart()) { /* read run.start() as the module's solution, into the model */ }

        Solver::Config config;
        run.configure(config);                             // the limits, the seed, one start
        config.on_new_best = [&](std::int64_t, const auto& score) {
            run.best(scoreOf(score), solutionOf(model));   // the model being solved is that best
        };
        run.search([&] { Solver(config).solve(model); });
        return run.finish([&] { return play::Answer{scoreOf(model.score), solutionOf(model)}; });
    });
}

val score(val problemInput, val solutionInput);  // play::answer and play::scored: the engine's own calculator

EMSCRIPTEN_BINDINGS(play_example) {
    emscripten::function("solve", &solve);
    emscripten::function("score", &score);
    emscripten::function("version", &play::version);
}
```

The rules behind it:

- **No exception leaves a wrapper.** The body of `solve` and of `score` is inside `play::answer`, which turns whatever is thrown into `{ error: message }`. JavaScript cannot read a C++ exception.
- **Everything is read through `play::Reader`**, field by field, with the least and the greatest value it may have, and `done()` at the end, which refuses a field nobody asked for. A message names the field, shows its value and says what it must be: "problem.demand[3] is -2: it must be a whole number from 0 to 2147483647".
- **Check what the engine does not.** Find out what it takes on trust (a customer listed twice, a sum that leaves the range of its score levels) and refuse it with `play::refuse`.
- **The limits are not the wrapper's.** `run.configure` sets them. It fits every use case whose `Config` is on the engine's `SolverConfigBase`, which is all of them but food packaging.
- **`score` solves nothing** and builds the same model as `solve`, so the two agree.
- **The comment at the top says how the problem maps to the engine**: which constraint carries which number, which defaults were changed and why, what the engine does that a caller may not expect.
- **No state between two calls.** An instance is used for many solves.

On the JavaScript side `module.ts` calls these functions, for the worker and for Node alike.

## Adding a module

Apart from its types there is no list to add it to: the build, the tests and the check page find a module by its files.

1. **The contract.** In `src/lib/engine/types.ts`, describe its problem and its solution and enter both in `EngineModules`, and the use case in `moduleUseCase` (null for a model of the site's own, such as `works`). Say what each score level counts.
2. **The description**, `engine/src/<module>.json`. The sources are those of the use case's `CMakeLists.txt` in `.cache/optimaru/optimaru/<use case>/cpp/`, without its demo and its bindings; the linker names what is missing.

   ```json
   {
     "description": "Max-cut on an undirected weighted graph (MaxCutProblem in src/lib/engine/types.ts).",
     "wrapper": "maxcut.cpp",
     "includeRoot": "optimaru/max_cut/cpp",
     "sources": [
       "optimaru/max_cut/cpp/mc/solver.cpp",
       "optimaru/max_cut/cpp/mc/score/calculation/score_calculator.cpp"
     ]
   }
   ```

   All paths but `wrapper` are relative to the engine's repository. A header of your own next to the wrapper goes in `"extra"`, so that it is part of the input hash.

3. **The wrapper**, `engine/src/<module>.cpp`, as above.
4. **Build it**: `npm run engine:build <module>`. Compiler output stays in `.cache/engine-build/<module>/`.
5. **A sample**, `src/lib/engine/samples/<module>.ts`, whose default export is an `EngineSample<'<module>'>`: a problem as a game would pose it, a step limit that takes well under a second, and a time limit of a minute.
6. **A test**, `src/lib/engine/<module>.test.ts`, with the real module under Node (`createNodeEngine()`). `routing.test.ts` is the model. At the least: the same seed gives the same answer; the sample gets the score it is known to get; the score of many random answers, computed by the test itself from the definition in `types.ts`, equals `score()`; a small problem is solved to the best answer that trying everything finds; the bests get strictly better and the last one is the result; a start comes back unchanged with a time limit of 0; bad input is refused with a message that names it, and the module works afterwards.
7. **Look at it in a browser**: `npm run dev` and `/engine-check/`.
8. **The notices.** `NOTICE` covers the engine. If the build now links a runtime library without a text in `engine/licenses/`, `npm test` says so.

Commit the sources and the three files in `public/engine/` together.

## Checks

- `npm test` runs every module under Node (`<module>.test.ts`), compares the committed files with the sources (`build.test.ts`), and drives the site's client with its real worker (`client.test.ts`: reuse, waiting, cancelling, failures, old files).
- `npm run test:e2e` opens `/engine-check/` and compares the browser's answers with Node's (`engine.spec.ts`).
- `/engine-check/` is a page of the site that is linked from nowhere. It solves every sample in the browser it is opened in, tries the client's promises (solves side by side, progress, cancelling, refusals) and says what works. Open it first when somebody reports that the engine does not run.

## Size and speed

The seven modules are 113 to 219 KB each after gzip, and 9 KB for the loader script. Loading is the largest: 588 KB, 219 KB after gzip, 163 KB after Brotli. Every build writes the sizes to `<module>.json`.

From a local server a module is ready to solve in about 10 ms, and the first one in about 40 ms, as its worker has to start. The routing sample (24 customers, 3,000 steps) takes 110 ms, and 150 ms in a new worker, while the browser is still optimizing the module. Longer solves:

| Routing problem | Construction | Steps per second |
| --- | --- | --- |
| 25 customers, 6 vehicles | 1 ms | 27,000 |
| 100 customers, 25 vehicles | 8 ms | 15,000 |
| 400 customers, 100 vehicles | 0.11 s | 6,900 |
| 1,000 customers, 250 vehicles | 0.74 s | 2,500 |

This is Chromium 161 on a laptop without a fan (arm64, 8 cores) that was hot and busy with other work. In a better moment the same laptop did 34,000 steps per second with 100 customers and 14,600 with 400 (Node 26). So a device can be more than two times slower than itself: choose a step limit with that in mind, and with phones. Listening to a solve (`onBest`, `onProgress`) costs nothing that can be measured.

## Runtime libraries inside a module

A `.wasm` holds more than the engine: the C and C++ libraries that Emscripten links. Their licenses are in `engine/licenses/`, written as entries for the third section of `THIRD-PARTY-LICENSES`, which ships with the site.

| Library | Archives (`runtimeLibraries` in `<module>.json`) | License | Text |
| --- | --- | --- | --- |
| Emscripten 7.0.5: the loader script, embind, support code | `libembind-rtti`, `libemcc`, `libnoexit`, parts of `libc` and `libdlmalloc` | MIT (or University of Illinois/NCSA) | `1-emscripten.txt` |
| musl 1.2.6, the C library | `libc` | MIT; the maths files carry notices of their own | `2-musl.txt` |
| LLVM 23.1.3: libc++, libc++abi, libunwind, compiler-rt | `libc++-legacyexcept`, `libc++abi-legacyexcept`, `libunwind-legacyexcept`, `libclang_rt.builtins` | Apache License 2.0 with LLVM Exceptions | `3-llvm.txt` |
| dlmalloc 2.8.6, the allocator | `libdlmalloc` | public domain (CC0 1.0) | `4-dlmalloc.txt` |

## Moving to another release

An engine release changes every par, so it is a change of its own.

1. Set the version, the tag and the commit in `engine/engine.json`, and check out that tag in `.cache/optimaru` (or delete the folder, and the build clones it).
2. Read the engine's `CHANGELOG.md` for the use cases here. What a wrapper relies on is in the comment at its top.
3. `npm run engine:build`, then `npm test`. The answers pinned in the tests change; look at each one before you pin the new one.
4. Update what names the release: `NOTICE`, this page.

A new Emscripten release goes the same way. It also brings new runtime libraries: take the texts in `engine/licenses/` and in `THIRD-PARTY-LICENSES` from it again.
