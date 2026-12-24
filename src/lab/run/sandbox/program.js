// The worker that runs one program of a visitor, once, and is then thrown away.
//
// A classic worker: a module worker from a blob URL does not start in Chromium when the origin is opaque, and
// importScripts is what gives a program its line numbers in every browser.
//
// The program runs in this same realm, so it can replace any global and any prototype. What keeps the page safe
// is not here (the frame's policy, the supervisor and the page are). But an honest run must not be disturbed by
// accident and a hostile one must not get at `post`, so every line that runs after the program was loaded
//   - reaches the platform only through what was captured below, and
//   - indexes its own arrays instead of iterating them.
(() => {
  'use strict';

  const post = self.postMessage.bind(self);
  const loadScript = self.importScripts.bind(self);
  const reportError = typeof self.reportError === 'function' ? self.reportError.bind(self) : null;
  const createUrl = URL.createObjectURL.bind(URL);
  const now = performance.now.bind(performance);
  const globalEval = eval;
  const Ints = Int32Array;
  const { apply, ownKeys, getPrototypeOf } = Reflect;
  const { defineProperty } = Object;
  const { toString: tagOf } = Object.prototype;
  const { isArray } = Array;
  const { isView } = ArrayBuffer;
  const { iterator } = Symbol;
  const { preventDefault } = Event.prototype;
  const { slice, indexOf, split } = String.prototype;
  const { exec } = RegExp.prototype;
  const { stringify } = JSON;
  const { min } = Math;

  /** The global function that the program's first line calls. It is gone once it was called. */
  const START = '__startTheClock';

  let limits = null;
  /** Python, once it has started: { run, explain } of python.js. */
  let python = null;
  /** The program's own URL: what a stack frame of the program names. */
  let programUrl = '';
  /** What stands in front of the program's first line (`prefixed` below). It must not move the columns there. */
  let prefix = '';
  /** Set once the run has ended or failed; nothing is posted after that. */
  let over = false;
  /** While a load error is being located: receives its ErrorEvent. */
  let locating = null;

  // -------------------------------------------------------------------------------------------------------
  // What a program finds: the language, timers and a clock. No network, no storage, no other threads, and no
  // way to post: without them an endless loop of messages cannot be written.

  const KEPT = new Set(
    (
      'Object Function Array Number parseFloat parseInt Infinity NaN undefined Boolean String Symbol Date Promise ' +
      'RegExp Error AggregateError EvalError RangeError ReferenceError SyntaxError TypeError URIError InternalError ' +
      'SuppressedError globalThis JSON Math Intl ArrayBuffer SharedArrayBuffer Atomics Uint8Array Int8Array ' +
      'Uint16Array Int16Array Uint32Array Int32Array Float16Array Float32Array Float64Array Uint8ClampedArray ' +
      'BigUint64Array BigInt64Array DataView Map BigInt Set Iterator WeakMap WeakSet WeakRef FinalizationRegistry ' +
      'Proxy Reflect DisposableStack AsyncDisposableStack Temporal decodeURI decodeURIComponent encodeURI ' +
      'encodeURIComponent escape unescape eval isFinite isNaN WebAssembly ' +
      'self console setTimeout clearTimeout setInterval clearInterval queueMicrotask structuredClone performance ' +
      'crypto TextEncoder TextDecoder atob btoa URL URLSearchParams Blob DOMException Event EventTarget ' +
      'AbortController AbortSignal MessageChannel MessagePort constructor'
    ).split(' ')
  );

  /** Removes everything else from the global object and from the prototypes it inherits from. */
  function scrub() {
    for (let at = self; at !== null && at !== EventTarget.prototype; at = getPrototypeOf(at)) {
      for (const key of ownKeys(at)) {
        if (typeof key !== 'string' || KEPT.has(key)) continue;
        try {
          delete at[key];
        } catch {
          try {
            defineProperty(at, key, { value: undefined });
          } catch {
            // A property the browser neither removes nor changes; the frame's policy still holds.
          }
        }
      }
    }
  }

  // -------------------------------------------------------------------------------------------------------
  // Errors

  /** Whatever was thrown, as the language states it. Reads a possibly hostile value, so every step may throw. */
  function messageOf(error) {
    try {
      if (error !== null && typeof error === 'object') {
        const { name, message } = error;
        if (typeof message === 'string' && typeof name === 'string') {
          // Chromium puts the call that loaded the script in front of what the parser said.
          const said = message.replace("Failed to execute 'importScripts' on 'WorkerGlobalScope': ", '');
          return said === '' ? name : `${name}: ${said}`;
        }
      }
      return typeof error === 'string' && error !== '' ? error : `the program threw ${show(error, 1)}`;
    } catch {
      return 'the program threw something that cannot be shown';
    }
  }

  /** A position the browser gave, in the program's own text. */
  function placed(line, column) {
    return { line, column: line === 1 && column > prefix.length ? column - prefix.length : column };
  }

  /** The stack frames of an error that are the program's, the innermost first: { name, line, column }. */
  function framesOf(error) {
    if (error === null || typeof error !== 'object' || typeof error.stack !== 'string') return [];
    const frames = [];
    const rows = apply(split, error.stack, ['\n']);
    for (let i = 0; i < rows.length; i++) {
      // Chromium writes "    at name (url:line:column)", the others "name@url:line:column".
      const at = apply(indexOf, rows[i], [`${programUrl}:`]);
      if (at < 0) continue;
      const place = apply(exec, /^:(\d+):(\d+)/, [apply(slice, rows[i], [at + programUrl.length])]);
      const name = apply(exec, /^(?: +at )?(?:async )?([^@(]*?) ?[@(]?$/, [apply(slice, rows[i], [0, at])]);
      if (place === null) continue;
      frames[frames.length] = { name: (name && name[1]) || '', ...placed(Number(place[1]), Number(place[2])) };
    }
    return frames;
  }

  /** The line and column of an error in the program's text: { line, column }, or {} when they cannot be known. */
  function placeOf(error) {
    try {
      const frames = framesOf(error);
      if (frames.length > 0) return { line: frames[0].line, column: frames[0].column };
      if (error === null || typeof error !== 'object' || error.name !== 'SyntaxError' || reportError === null)
        return {};
      // The text did not parse, so no frame of it exists. The browser knows the place all the same, and tells it to
      // whoever listens for reported errors.
      let event = null;
      locating = (reported) => (event = reported);
      reportError(error);
      locating = null;
      if (event === null || event.filename !== programUrl || !(event.lineno > 0)) return {};
      // WebKit (whose errors have a `line`) gives the column of the call that loaded the script.
      if (error.line !== undefined || !(event.colno > 0)) return { line: event.lineno };
      return placed(event.lineno, event.colno);
    } catch {
      return {};
    }
  }

  /** The way to an error through the program's functions, for the log: what a debugger would show first. */
  function logCalls(error) {
    try {
      const frames = framesOf(error);
      if (frames.length < 2) return;
      let text = messageOf(error);
      let last = '';
      for (let i = 0; i < frames.length; i++) {
        // Firefox writes "async*solve" and, for a function inside another, "solve/<".
        const name = frames[i].name.replace(/^async\*|\/<.*$/g, '');
        const row = `\n    ${name === '' ? '' : `in ${name}, `}line ${frames[i].line}`;
        if (row !== last) text += row;
        last = row;
      }
      log('error', text);
    } catch {
      // The message alone has to do.
    }
  }

  /** What else is known of an error: the code of a hint for the mistakes that are easy to recognize (../hints.ts). */
  function explain(error) {
    try {
      const told = python === null ? undefined : python.explain(error);
      if (told !== undefined) return told;
      const { name, message } = error;
      const absent = /\b(?:require|module|exports|process|window|document|alert|fetch|XMLHttpRequest|localStorage)\b/;
      if (name === 'ReferenceError' && apply(exec, absent, [message])) return { hint: 'alone' };
      if (apply(exec, /^lab\.report got /, [message])) return { hint: 'bad-report' };
      if (apply(exec, /call stack|too much recursion/, [message])) return { hint: 'too-deep' };
      if (apply(exec, /out of memory|allocation failed/i, [message])) return { hint: 'crashed' };
    } catch {
      // Then the message has to do.
    }
    return {};
  }

  function fail(error, more) {
    if (over) return;
    startClock();
    const { message, line, column, hint } = {
      message: messageOf(error),
      ...placeOf(error),
      ...(more ?? explain(error)),
    };
    if (more === undefined) logCalls(error);
    end({ type: 'failed', error: { message, line, column, hint } });
  }

  function end(message) {
    if (over) return;
    over = true;
    post(message);
  }

  self.addEventListener('error', (event) => {
    apply(preventDefault, event, []);
    if (locating !== null) locating(event);
    // An error in a timer or an event of the program: nobody is left to handle it, so the run ends with it.
    else if (event.error !== null && event.error !== undefined) fail(event.error);
    else fail(event.message, event.filename === programUrl ? { line: event.lineno, column: event.colno } : {});
  });
  self.addEventListener('unhandledrejection', (event) => {
    apply(preventDefault, event, []);
    fail(event.reason);
  });

  // -------------------------------------------------------------------------------------------------------
  // The console

  let lines = 0;
  let chars = 0;
  let full = false;

  /** Posts a line of output. Returns false once the log is full, so that a flood can stop early. */
  function log(level, text) {
    if (over || full) return false;
    // The first line beyond the limit is still posted: that is how the supervisor learns that there was more.
    full = lines >= limits.logLines || chars >= limits.logChars;
    const max = limits.logLineChars + 1;
    const line = text.length > max ? apply(slice, text, [0, max]) : text;
    lines += 1;
    chars += line.length;
    post({ type: 'log', level, text: line });
    return true;
  }

  /** A value the way a console shows it, cut to what fits a line of the log. */
  function show(value, depth = 0, parents = []) {
    if (typeof value === 'string') return depth === 0 ? value : stringify(value);
    if (typeof value === 'bigint') return `${value}n`;
    if (typeof value === 'function') return `[function ${value.name || 'anonymous'}]`;
    if (typeof value !== 'object' || value === null) return Object.is(value, -0) ? '-0' : String(value);
    if (parents.includes(value)) return '[circular]';
    if (value instanceof Error) {
      const { line } = placeOf(value);
      return line === undefined ? messageOf(value) : `${messageOf(value)} (line ${line})`;
    }
    if (value instanceof Date || value instanceof RegExp) return String(value);
    const tag = tagOf.call(value).slice(8, -1);
    const inside = [...parents, value];
    const some = (items, max, write) => {
      const shown = [];
      let count = 0;
      for (const item of items) {
        if (count < max) shown.push(write(item));
        count += 1;
        if (count > max) break;
      }
      const total = items.length ?? items.size ?? count;
      if (total > max) shown.push(`... ${total - max} more`);
      return shown.join(', ');
    };
    const list = isArray(value) || (isView(value) && value.length !== undefined);
    if (depth >= 3) return list ? `${tag}(${value.length})` : `[${tag}]`;
    if (list) {
      const items = some(value, 100, (item) => show(item, depth + 1, inside));
      return `${isArray(value) ? '' : `${tag}(${value.length}) `}[${items}]`;
    }
    if (value instanceof Set)
      return `Set(${value.size}) {${some(value, 100, (item) => show(item, depth + 1, inside))}}`;
    if (value instanceof Map) {
      const pair = ([key, item]) => `${show(key, depth + 1, inside)} => ${show(item, depth + 1, inside)}`;
      return `Map(${value.size}) {${some(value, 100, pair)}}`;
    }
    const name = value.constructor?.name;
    const entry = (key) => `${key}: ${show(value[key], depth + 1, inside)}`;
    const body = some(Object.keys(value), 50, entry);
    return `${name && name !== 'Object' ? `${name} ` : ''}${body === '' ? '{}' : `{ ${body} }`}`;
  }

  function makeConsole() {
    const counts = new Map();
    const timers = new Map();
    let indent = '';
    const write = (level, values) => {
      if (over || full) return;
      let text;
      try {
        text = values.map((value) => show(value)).join(' ');
      } catch (error) {
        text = `[a value that cannot be shown: ${messageOf(error)}]`;
      }
      log(level, indent + text);
    };
    const out =
      (level) =>
      (...values) =>
        write(level, values);
    const spent = (label) => `${label}: ${timers.has(label) ? (now() - timers.get(label)).toFixed(1) : '?'} ms`;
    return {
      log: out('log'),
      info: out('log'),
      debug: out('log'),
      dir: (value) => write('log', [value]),
      table: (value) => write('log', [value]),
      warn: out('warn'),
      error: out('error'),
      trace: out('log'),
      assert: (ok, ...values) => {
        if (!ok) write('error', ['Assertion failed', ...values]);
      },
      count: (label = 'default') => {
        counts.set(label, (counts.get(label) ?? 0) + 1);
        write('log', [`${label}: ${counts.get(label)}`]);
      },
      countReset: (label = 'default') => counts.delete(label),
      time: (label = 'default') => timers.set(label, now()),
      timeLog: (label = 'default', ...values) => write('log', [spent(label), ...values]),
      timeEnd: (label = 'default') => {
        write('log', [spent(label)]);
        timers.delete(label);
      },
      group: (...values) => {
        if (values.length > 0) write('log', values);
        indent += '  ';
      },
      groupCollapsed: (...values) => {
        if (values.length > 0) write('log', values);
        indent += '  ';
      },
      groupEnd: () => {
        indent = indent.slice(2);
      },
      clear: () => {},
    };
  }

  // -------------------------------------------------------------------------------------------------------
  // Answers. A list of routes travels as whole numbers in one typed array: for every route its length, then its
  // customers. Nothing else can be in there, whatever the program handed over.

  let cells = null;

  function named(value) {
    if (typeof value === 'string')
      return `the text ${stringify(value.length > 20 ? `${value.slice(0, 20)}...` : value)}`;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (value === null || value === undefined) return String(value);
    if (typeof value === 'object')
      return `${/^[AEIO]/.test(tagOf.call(value).slice(8)) ? 'an' : 'a'} ${tagOf.call(value).slice(8, -1)}`;
    return `a ${typeof value}`;
  }

  const listed = (value) => typeof value === 'object' && value !== null && typeof value[iterator] === 'function';

  /** Turns routes into that array. Throws a TypeError that says what is wrong and where. */
  function pack(routes, what) {
    if (!listed(routes)) {
      throw new TypeError(`${what} ${named(routes)}, not a list of routes`);
    }
    let size = 0;
    let r = 0;
    const full = () => new RangeError(`${what} more than ${limits.maxCells.toLocaleString('en-US')} numbers`);
    for (const route of routes) {
      if (!listed(route)) {
        throw new TypeError(`${what} a list whose entry ${r} is ${named(route)}, not a route (a list of customers)`);
      }
      const head = size;
      size += 1;
      if (size > cells.length) throw full();
      let c = 0;
      for (const customer of route) {
        if (typeof customer !== 'number' || customer !== (customer | 0)) {
          throw new TypeError(
            `${what} a list in which routes[${r}][${c}] is ${named(customer)}, not a customer number`
          );
        }
        if (size >= cells.length) throw full();
        cells[size] = customer;
        size += 1;
        c += 1;
      }
      cells[head] = c;
      r += 1;
    }
    const packed = new Ints(size);
    for (let i = 0; i < size; i++) packed[i] = cells[i];
    return packed;
  }

  /** The way back, for the answer a program starts from. */
  function unpack(packed) {
    const routes = [];
    for (let at = 0; at < packed.length; at += 1 + packed[at]) {
      routes.push(Array.from(packed.subarray(at + 1, at + 1 + packed[at])));
    }
    return routes;
  }

  // -------------------------------------------------------------------------------------------------------
  // lab

  let timeLimit = 0;
  let deadline = Infinity;
  let credit = 0;
  let creditAt = 0;

  /** The program's time begins: called with its first statement, and before anything is said about it. */
  function startClock() {
    if (deadline !== Infinity) return;
    creditAt = now();
    credit = limits.reportBurst;
    deadline = creditAt + timeLimit;
    post({ type: 'running' });
  }

  /** Posts an answer. Beyond a burst, a program that reports without end waits here: about one report a millisecond. */
  function sendReport(packed) {
    let at = now();
    credit = min(limits.reportBurst, credit + ((at - creditAt) * limits.reportsPerSecond) / 1000);
    creditAt = at;
    if (credit < 1) {
      const until = at + ((1 - credit) * 1000) / limits.reportsPerSecond;
      while (at < until) at = now();
      credit = 1;
      creditAt = at;
    }
    credit -= 1;
    if (!over) post({ type: 'report', data: packed });
  }

  const timeLeft = () => {
    const left = deadline - now();
    return left > 0 ? left : 0;
  };

  /** The generator of the site's puzzles (src/lib/rng.ts, sfc32), so a seed means the same everywhere. */
  function generator(seed) {
    const text = String(seed);
    let h = 1779033703 ^ text.length;
    for (let i = 0; i < text.length; i++) {
      h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    const word = () => {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      return (h ^= h >>> 16) >>> 0;
    };
    let a = word();
    let b = word();
    let c = word();
    let d = word();
    const next = () => {
      const t = (((a + b) | 0) + d) | 0;
      d = (d + 1) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      c = (c + t) | 0;
      return (t >>> 0) / 4294967296;
    };
    for (let i = 0; i < 12; i++) next();
    return next;
  }

  // -------------------------------------------------------------------------------------------------------
  // JavaScript

  /** The nodes up to which the rows are plain arrays. Beyond, those would take more memory than the matrix itself. */
  const LARGE = 2001;

  /** The problem with `d`, the rows of its matrix: problem.d[i][j]. */
  function withRows(problem) {
    const nodes = problem.n + 1;
    const d = new Array(nodes);
    for (let i = 0; i < nodes; i++) {
      const row = problem.matrix.subarray(i * nodes, (i + 1) * nodes);
      d[i] = nodes <= LARGE ? Array.from(row) : row;
    }
    return { ...problem, d };
  }

  /**
   * The program's text with a call in front that starts the clock. The browser takes a moment to load the text, and now
   * and then much longer: that is not the program's time. A "use strict" at the top has to stay the first statement.
   */
  function prefixed(source) {
    const comment = String.raw`//[^\n\r\u2028\u2029]*[\n\r\u2028\u2029]|/\*(?:[^*]|\*(?!/))*\*/`;
    const strict = new RegExp(`^(?:\\s|${comment})*(?:'use strict'|"use strict")`).test(source);
    prefix = `${strict ? '"use strict";' : ''}${START}();`;
    // A first line "#!..." is a comment only at the very beginning.
    return prefix + (source.startsWith('#!') ? `//${source.slice(2)}` : source);
  }

  /** Loads the program's text and returns its `solve`, whichever way it is defined. */
  async function define(source) {
    try {
      loadScript(programUrl);
    } catch (error) {
      // `export` and `import` belong to modules. A text that does not parse has not run, so it can be tried again.
      if (!(START in self) || !/^\s*(?:export|import)\b/m.test(source)) throw error;
      let module;
      try {
        module = await import(programUrl);
      } catch (failure) {
        // It imports something, and there is nothing to import from.
        if (START in self && failure instanceof TypeError) {
          fail(null, { message: 'the program imports something that cannot be loaded', hint: 'alone' });
        }
        throw failure;
      }
      return module.solve ?? module.default;
    }
    // A top-level const, let or class is no property of the global object, but code of the same realm sees it.
    return globalEval('typeof solve === "undefined" ? undefined : solve');
  }

  async function runJavaScript({ source, problem, start, seed, timeLimitMs }) {
    const data = withRows(problem);
    const lab = {
      report: (routes) => sendReport(pack(routes, 'lab.report got')),
      timeLeft,
      random: generator(seed),
      start: start === null ? null : unpack(start),
    };
    begin(prefixed(source), timeLimitMs);
    self[START] = () => {
      delete self[START];
      startClock();
    };
    try {
      const solve = await define(source);
      startClock();
      if (typeof solve !== 'function') {
        fail(null, { message: 'the program defines no function solve(problem, lab)', hint: 'no-solve' });
        return;
      }
      let result = solve(data, lab);
      if (result !== null && typeof result === 'object' && typeof result.then === 'function') result = await result;
      let packed;
      try {
        packed = pack(result, 'solve returned');
      } catch (error) {
        fail(error, { line: undefined, column: undefined, hint: 'no-routes' });
        return;
      }
      end({ type: 'done', data: packed });
    } catch (error) {
      fail(error);
    }
  }

  /** Everything is in place: takes the platform away. The program's text comes next. */
  function begin(text, timeLimitMs) {
    programUrl = createUrl(new Blob([text], { type: 'text/javascript' }));
    timeLimit = timeLimitMs;
    scrub();
  }

  // -------------------------------------------------------------------------------------------------------
  // From the supervisor: first `boot`, then one `run`.

  async function boot({ language, python: files }) {
    if (language === 'python') {
      const url = createUrl(new Blob([files.script], { type: 'text/javascript' }));
      const { startPython } = await import(url);
      const hush = () => (full = true);
      python = await startPython(files, { log, hush, sendReport, begin, startClock, end, fail, limits: () => limits });
    }
    post({ type: 'ready' });
  }

  self.onmessage = (event) => {
    const message = event.data;
    if (message.type === 'boot') {
      limits = message.limits;
      self.console = makeConsole();
      boot(message).catch((error) => post({ type: 'unready', message: messageOf(error) }));
    } else if (message.type === 'run') {
      self.onmessage = null;
      cells = new Ints(message.maxCells);
      limits = { ...limits, maxCells: message.maxCells };
      if (python === null) runJavaScript(message);
      else python.run(message);
    }
  };
})();
