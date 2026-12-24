// Python in the program's worker (program.js imports this file when the language is Python).
//
// Pyodide's loader fetches its files by URL, and this worker has no network: while Python starts, `fetch` is a
// stand-in that answers with the bytes the page has downloaded. The WebAssembly module was compiled once, by the
// supervisor, and is only instantiated here.

/** A name that resolves nowhere. Only the stand-in for fetch ever sees it. */
const HOME = 'https://python.invalid/';

/** How long before the supervisor would end the worker a program ends itself. */
const AHEAD_MS = 100;

/**
 * Lets the interpreter end by itself just before the supervisor ends its worker. In most browsers that would not be
 * needed. WebKit, however, does not stop WebAssembly when it ends a worker, and an endless loop in Python would keep a
 * processor core busy for as long as the tab is open. One whose worker was ended before its time, by hand, still ends
 * itself when the time comes.
 *
 * The interpreter looks every few dozen steps, and while it matches a regular expression, whether it was interrupted.
 * It never is, as a program can catch that. But an error thrown by the look itself goes through all of the interpreter,
 * and no program can catch it.
 */
function endsItself(python) {
  const { now } = performance;
  const clock = now.bind(performance);
  let last = Infinity;
  let over = false;
  const never = [0];
  python.setInterruptBuffer(never);
  Object.defineProperty(python._module, 'Py_EmscriptenSignalBuffer', {
    get() {
      if (clock() > last) {
        // Not only once: Pyodide reads this several times for one look, and catches what the later ones throw.
        over = true;
        throw new Error('The time is up.');
      }
      return never;
    },
  });
  return {
    endIn: (ms) => (last = clock() + ms),
    /** It has ended, and Pyodide's way of dealing with that looks again. */
    ended: () => (last = Infinity),
    isOver: () => over,
  };
}

/**
 * Starts an interpreter with the Python side of the runner (bridge.py) in it. Resolves to `run`, which runs one program,
 * and `explain`, which knows more about an error that reached JavaScript.
 *
 * `files` is what the supervisor keeps: the compiled `module`, the `stdlib` archive, the URLs of Pyodide's two scripts
 * (`loaderUrl`, `asmUrl`), the `lock` that stands for its package index, and the text of the `bridge`. `tools` is what
 * program.js lends.
 */
export async function startPython(files, tools) {
  const { fetch, importScripts } = self;
  const { instantiateStreaming } = WebAssembly;
  // Pyodide refuses a classic worker, and tells one by an importScripts that works. All it needs a module worker
  // for is import(), which this one has.
  self.importScripts = undefined;
  self.fetch = async (url) => {
    const name = String(url).slice(HOME.length);
    if (name === 'python_stdlib.zip') return new Response(files.stdlib);
    if (name === 'pyodide.asm.wasm') return new Response();
    throw new TypeError(`${name} is not part of this Python`);
  };
  WebAssembly.instantiateStreaming = async (_response, imports) => ({
    module: files.module,
    instance: await WebAssembly.instantiate(files.module, imports),
  });

  let python;
  try {
    const { loadPyodide } = await import(files.loaderUrl);
    const { default: createPyodideModule } = await import(files.asmUrl);
    python = await loadPyodide({
      createPyodideModule,
      indexURL: HOME,
      packageBaseUrl: HOME,
      lockFileContents: files.lock,
      stdin: () => null,
      stdout: (text) => tools.log('log', text),
      stderr: (text) => tools.log('warn', text),
    });
  } finally {
    WebAssembly.instantiateStreaming = instantiateStreaming;
    self.fetch = fetch;
    self.importScripts = importScripts;
  }
  const { endIn, ended, isOver } = endsItself(python);
  // Without a package index every missing module is just that: missing.
  python.runPython(files.bridge, { filename: 'bridge.py' });
  const Run = python.globals.get('Run');
  const lastError = python.globals.get('last_error');

  // What Pyodide prints about its own end is for the people who make it. The page gets a message and a hint.
  const { error: print } = self.console;
  self.console.error = (...values) => {
    if (String(values[0]).startsWith('Pyodide has suffered a fatal error')) {
      ended();
      tools.hush();
    } else print(...values);
  };

  const explain = (error) => {
    if (error.pyodide_fatal_error) return { hint: error.name === 'RuntimeError' ? 'crashed' : 'too-deep' };
    return error.name === 'PythonError' ? JSON.parse(lastError()) : undefined;
  };

  const run = async ({ source, problem, start, seed, timeLimitMs, maxCells }) => {
    const { matrix, ...fields } = problem;
    const { log, sendReport, begin, startClock, end, fail, limits } = tools;
    try {
      const program = Run(source, JSON.stringify(fields), matrix, {
        maxCells,
        lineChars: limits().logLineChars,
        log,
        report: sendReport,
        done: (data) => end({ type: 'done', data }),
        failed: (message, line, column, hint) => fail(null, { message, line, column, hint }),
      });
      begin(source, timeLimitMs);
      startClock();
      endIn(timeLimitMs + limits().graceMs - AHEAD_MS);
      const pending = program.start(seed, timeLimitMs, start ?? undefined);
      if (pending !== undefined) await program.finish(pending);
    } catch (error) {
      // The supervisor is about to say so.
      if (isOver()) return;
      // The interpreter itself gave up (its memory, its stack): Python could not turn this into an exception.
      fail(error);
    }
  };
  return { run, explain };
}
