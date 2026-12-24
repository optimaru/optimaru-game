// The supervisor: a worker of ours between the page and the worker that runs a visitor's program.
//
// The program's worker is started from here, so whatever it posts arrives on this thread and never on the
// page's. The supervisor
//   - starts a fresh worker for every run and keeps the next one warm, so that a run never sees anything of the
//     run before and Python does not have to load again;
//   - stamps every report with its own clock, hands on at most one message every `flushMs`, always with the
//     latest report, and cuts endless output off;
//   - kills the worker at the time limit, on stop, and when the program has ended.
// The program shares no memory and no objects with this file. What it posts is checked here for its shape, and by
// the page once more (../messages.ts). The page has its own clock too: when this thread should ever fail to
// answer, the page removes the whole frame.
(() => {
  'use strict';

  /** { scripts: { program, python, bridge }, limits } from the page's first message. */
  let setup = null;
  /** The URL of the script every program worker runs. */
  let programUrl = '';
  /** What a worker needs to start Python, the WebAssembly module compiled once for all runs (python.js). */
  let python = null;
  /** The worker that is ready for the next run, per language: { worker, ready }. */
  const spare = { javascript: null, python: null };
  /** The run in progress, or null. */
  let run = null;

  const now = () => performance.now();
  const say = (message) => self.postMessage(message);
  const scriptUrl = (text) => URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));

  // -------------------------------------------------------------------------------------------------------
  // Workers

  /** Starts a worker for one run. `ready` settles when its language can take a program. */
  function prepare(language) {
    const worker = new Worker(programUrl, { name: `program (${language})` });
    const ready = new Promise((resolve, reject) => {
      worker.onmessage = (event) => {
        const message = event.data;
        if (message !== null && typeof message === 'object' && message.type === 'ready') resolve();
        else reject(new Error(textOf(message && message.message, 400) || 'the language did not start'));
      };
      worker.onerror = (event) => {
        event.preventDefault();
        reject(new Error(event.message || 'the worker did not start'));
      };
    });
    // Reported where `ready` is awaited; a spare that fails before anybody waits for it is no unhandled rejection.
    ready.catch(() => {});
    worker.postMessage({
      type: 'boot',
      language,
      limits: setup.limits,
      python: language === 'python' ? { ...python, script: setup.scripts.python, bridge: setup.scripts.bridge } : null,
    });
    return { language, worker, ready };
  }

  /** Makes sure a worker of the language is waiting for the next run. */
  function keepSpare(language) {
    if (spare[language] === null && (language !== 'python' || python !== null)) spare[language] = prepare(language);
  }

  function takeSpare(language) {
    const box = spare[language] ?? prepare(language);
    spare[language] = null;
    return box;
  }

  // -------------------------------------------------------------------------------------------------------
  // A run

  function start(message) {
    if (run !== null) finish(run, { status: 'stopped' });
    const { language, limits } = message;
    const box = takeSpare(language);
    const mine = {
      id: message.run,
      language,
      box,
      limits,
      timeLimitMs: message.timeLimitMs,
      startedAt: null,
      timer: null,
      reports: 0,
      latest: null,
      lines: [],
      lineCount: 0,
      charCount: 0,
      cut: false,
      flushedAt: -Infinity,
      flushTimer: null,
      pulse: setInterval(() => say({ type: 'alive', run: message.run }), 1000),
    };
    run = mine;
    box.ready.then(
      () => {
        if (run !== mine) return;
        box.worker.onmessage = (event) => receive(mine, event.data);
        // The worker handles its own errors; what still arrives here is one it never got to see (Firefox reports
        // an uncaught "too much recursion" to the parent only).
        box.worker.onerror = (event) => {
          event.preventDefault();
          const { message, lineno: line } = event;
          const hint = /recursion|call stack/.test(message) ? 'too-deep' : null;
          if (run === mine) finish(mine, { status: 'error', error: errorOf({ message, line, hint }) });
        };
        mine.timer = setTimeout(
          () =>
            finish(mine, {
              status: 'error',
              error: { message: 'the browser did not load the program', hint: 'not-loaded' },
            }),
          limits.startMs
        );
        const { source, problem, start, seed, timeLimitMs, transfer } = message;
        box.worker.postMessage(
          { type: 'run', source, problem, start, seed, timeLimitMs, maxCells: limits.maxCells },
          transfer
        );
      },
      (error) => {
        if (run === mine) finish(mine, { status: 'error', error: { message: error.message, hint: 'not-loaded' } });
      }
    );
  }

  /** A message from the program's worker. Untrusted: plain data of any shape. */
  function receive(mine, message) {
    if (run !== mine || message === null || typeof message !== 'object') return;
    const { startedAt, limits } = mine;
    if (startedAt === null) {
      if (message.type !== 'running') return;
      mine.startedAt = now();
      clearTimeout(mine.timer);
      mine.timer = setTimeout(() => {
        // On a busy device this thread can be late as well: what has arrived in the meantime is read first.
        mine.timer = setTimeout(() => finish(mine, { status: 'time-limit' }), 20);
      }, mine.timeLimitMs + limits.graceMs);
      say({ type: 'running', run: mine.id });
      return;
    }
    if (message.type === 'report') {
      if (!isAnswer(message.data, limits)) return;
      mine.reports += 1;
      mine.latest = { data: message.data, elapsedMs: now() - startedAt };
      flushSoon(mine);
    } else if (message.type === 'log') {
      log(mine, message.level, message.text);
    } else if (message.type === 'done') {
      if (isAnswer(message.data, limits)) finish(mine, { status: 'finished', data: message.data });
      else finish(mine, { status: 'error', error: { message: 'the program returned something that is no answer' } });
    } else if (message.type === 'failed') {
      finish(mine, { status: 'error', error: errorOf(message.error) });
    }
  }

  function log(mine, level, text) {
    if (mine.cut || typeof text !== 'string') return;
    const { limits } = mine;
    if (mine.lineCount >= limits.logLines || mine.charCount >= limits.logChars) {
      mine.cut = true;
      const count = mine.lineCount.toLocaleString('en-US');
      mine.lines.push({ level: 'warn', text: `Output cut off after ${count} lines.`, cut: true });
    } else {
      const line = textOf(text, limits.logLineChars);
      mine.lineCount += 1;
      mine.charCount += line.length;
      mine.lines.push({ level: level === 'warn' || level === 'error' ? level : 'log', text: line });
    }
    flushSoon(mine);
  }

  /** Hands on what has gathered: now when the last time is long enough ago, else as soon as it is. */
  function flushSoon(mine) {
    const wait = mine.flushedAt + mine.limits.flushMs - now();
    if (wait <= 0) flush(mine);
    else if (mine.flushTimer === null) mine.flushTimer = setTimeout(() => flush(mine), wait);
  }

  function flush(mine) {
    clearTimeout(mine.flushTimer);
    mine.flushTimer = null;
    mine.flushedAt = now();
    if (mine.latest === null && mine.lines.length === 0) return;
    say({ type: 'news', run: mine.id, report: mine.latest, reports: mine.reports, lines: mine.lines });
    mine.latest = null;
    mine.lines = [];
  }

  /** Ends a run and says how it went. Nothing its worker posts from here on counts. */
  function finish(mine, { status, data = null, error = null }) {
    if (run !== mine) return;
    run = null;
    clearTimeout(mine.timer);
    clearInterval(mine.pulse);
    const { worker } = mine.box;
    // A program that has ended by itself gets a moment to fall silent: Firefox logs an error for a worker that is
    // killed in the middle of a callback. Any other is killed on the spot.
    if (status === 'finished' || status === 'error') setTimeout(() => worker.terminate(), 500);
    else worker.terminate();
    const elapsedMs = mine.startedAt === null ? 0 : now() - mine.startedAt;
    flush(mine);
    say({ type: 'end', run: mine.id, status, data, elapsedMs, reports: mine.reports, error });
    keepSpare(mine.language);
  }

  // -------------------------------------------------------------------------------------------------------
  // Shapes

  function isAnswer(data, limits) {
    return data instanceof Int32Array && data.length <= limits.maxCells;
  }

  function textOf(value, max) {
    if (typeof value !== 'string') return '';
    return value.length <= max ? value : `${value.slice(0, max)}...`;
  }

  function errorOf(value) {
    const error = value !== null && typeof value === 'object' ? value : {};
    return {
      message: textOf(error.message, 2000) || 'the program failed',
      line: Number.isInteger(error.line) ? error.line : null,
      column: Number.isInteger(error.column) ? error.column : null,
      hint: textOf(error.hint, 40) || null,
    };
  }

  // -------------------------------------------------------------------------------------------------------
  // From the page

  async function loadPython({ files, lock }) {
    try {
      python = {
        module: await WebAssembly.compile(files.wasm),
        asmUrl: scriptUrl(files.asm),
        loaderUrl: scriptUrl(files.loader),
        stdlib: files.stdlib,
        lock,
      };
      keepSpare('python');
      await spare.python?.ready;
      say({ type: 'prepared', language: 'python' });
    } catch (error) {
      python = null;
      spare.python?.worker.terminate();
      spare.python = null;
      say({ type: 'unprepared', language: 'python', message: String(error && error.message) });
    }
  }

  self.onmessage = (event) => {
    const message = event.data;
    if (message.type === 'setup') {
      setup = { scripts: message.scripts, limits: message.limits };
      programUrl = scriptUrl(setup.scripts.program);
      say({ type: 'supervisor' });
      keepSpare('javascript');
    } else if (message.type === 'python') {
      loadPython(message);
    } else if (message.type === 'run') {
      start(message);
    } else if (message.type === 'stop') {
      if (run !== null && run.id === message.run) finish(run, { status: 'stopped' });
    }
  };
})();
