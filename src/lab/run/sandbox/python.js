// Python in the program's worker (program.js imports this file when the language is Python).
//
// Pyodide's loader fetches its files by URL, and this worker has no network: while Python starts, `fetch` is a
// stand-in that answers with the bytes the page has downloaded. The WebAssembly module was compiled once, by the
// supervisor, and is only instantiated here.

/** A name that resolves nowhere. Only the stand-in for fetch ever sees it. */
const HOME = 'https://python.invalid/';

/**
 * Starts an interpreter with the Python side of the runner (bridge.py) in it, and resolves to the function that
 * runs one program.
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
  // Without a package index every missing module is just that: missing.
  python.runPython(files.bridge, { filename: 'bridge.py' });
  const Run = python.globals.get('Run');

  return async ({ source, problem, start, seed, timeLimitMs, maxCells }) => {
    const { matrix, ...fields } = problem;
    const { log, sendReport, begin, startClock, end, fail, limits } = tools;
    try {
      const run = Run(source, JSON.stringify(fields), matrix, {
        maxCells,
        lineChars: limits().logLineChars,
        log,
        report: sendReport,
        done: (data) => end({ type: 'done', data }),
        failed: (message, line, column, hint) => fail(null, { message, line, column, hint }),
      });
      begin(source, timeLimitMs);
      startClock();
      const pending = run.start(seed, timeLimitMs, start ?? undefined);
      if (pending !== undefined) await run.finish(pending);
    } catch (error) {
      // The interpreter itself gave up (its memory, its stack): Python could not turn this into an exception.
      fail(error);
    }
  };
}
