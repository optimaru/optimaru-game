// The runner: what the page calls to execute a visitor's program (types.ts is its contract).
//
// It owns one sandbox (frame.ts), created on the first use and again after it had to be removed, and it is the
// last line of defence for the page:
//   - it accepts only messages of the frame's window, for the run in progress (a random token), of a known shape
//     (messages.ts);
//   - it has its own clock. The supervisor inside the frame kills a program at its limit; when that does not
//     happen, for whatever reason, the page removes the frame a second later;
//   - `result` always resolves, whatever a program does and whatever goes wrong.
import type { Sandbox } from './frame.ts';
import { openSandbox } from './frame.ts';
import { HINTS } from './hints.ts';
import { LIMITS, maxCells } from './limits.ts';
import type { End, FromSandbox, News } from './messages.ts';
import { packRoutes, unpackRoutes } from './messages.ts';
import { pythonFiles } from './python-files.ts';
import type {
  CodeEvents,
  CodeHandle,
  CodeLanguage,
  CodeOutcome,
  CodeProblemReport,
  CodeRequest,
  CodeRunner,
} from './types.ts';

/** A run, from the call of run() to its outcome. */
interface Run {
  readonly id: string;
  readonly result: Promise<CodeOutcome>;
  /** Takes a message of the sandbox about this run. */
  receive(message: FromSandbox & { run: string }): void;
  /** Ends the run from this side: its sandbox is gone. */
  abandon(status: 'stopped' | 'error', error?: CodeProblemReport): void;
  stop(): void;
}

/** Python in the present sandbox: loading, or ready. */
interface Loading {
  done: Promise<void>;
  /** The latest progress, and who follows it. */
  progress: number | null;
  listeners: Set<(progress: number | null) => void>;
  /** Called with the supervisor's answer. */
  answer(problem: string | null): void;
}

/** 128 random bits: no program can guess the token of another run. */
function newToken(): string {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (word) => word.toString(16).padStart(8, '0')).join('');
}

/** Calls a listener of the page. Its errors are the page's, not the run's. */
function tell(call: () => void): void {
  try {
    call();
  } catch (error) {
    reportError(error);
  }
}

/** The request as plain data that can be posted (`buffers` are the large ones in it), or what is wrong with it. */
function readRequest(request: CodeRequest): { data: Record<string, unknown>; buffers: ArrayBufferLike[] } | string {
  const { language, source, problem, timeLimitMs, seed = 0 } = request;
  if (source.length > LIMITS.sourceChars) {
    return `the program is longer than ${LIMITS.sourceChars.toLocaleString('en-US')} characters`;
  }
  if (!(timeLimitMs > 0) || timeLimitMs > LIMITS.longestMs) return `the time limit cannot be ${timeLimitMs} ms`;
  const { name, rules, unit, objective, n, matrix, demand, ready, due, service, capacity, vehicles, x, y } = problem;
  if (matrix.length !== (n + 1) ** 2) return 'the problem has no full distance matrix';
  const start = request.start === undefined ? null : packRoutes(request.start, maxCells(n));
  if (start === null && request.start !== undefined) return 'the answer to start from is not a list of routes';
  return {
    data: {
      language,
      source,
      problem: { name, rules, unit, objective, n, matrix, demand, ready, due, service, capacity, vehicles, x, y },
      start,
      seed,
      timeLimitMs,
    },
    buffers: start === null ? [matrix.buffer] : [matrix.buffer, start.buffer],
  };
}

export function createCodeRunner(): CodeRunner {
  let sandbox: Sandbox | null = null;
  let python: Loading | null = null;
  /** The run that was asked for last, and the one the sandbox has. They differ while the one before ends. */
  let latest: Run | null = null;
  let active: Run | null = null;

  // -------------------------------------------------------------------------------------------------------
  // The sandbox

  function open(): Sandbox {
    if (sandbox === null) {
      const box = openSandbox(receive, () => close('error', { message: 'the sandbox sent something unexpected' }));
      // One that does not start is given up, so that the next run tries another one.
      box.ready.catch(() => {
        if (sandbox === box) close('error');
      });
      sandbox = box;
    }
    return sandbox;
  }

  /** Removes the frame with everything in it. The next run gets a new one. */
  function close(status: 'stopped' | 'error', error?: CodeProblemReport): void {
    const box = sandbox;
    const loading = python;
    const run = active;
    sandbox = null;
    python = null;
    active = null;
    box?.remove();
    loading?.answer('the sandbox was removed');
    run?.abandon(status, error);
  }

  function receive(message: FromSandbox): void {
    if (message.type === 'broken') {
      close('error', { message: `the sandbox could not start: ${message.message}` });
    } else if (message.type === 'prepared') {
      python?.answer(null);
    } else if (message.type === 'unprepared') {
      python?.answer(message.message);
    } else if ('run' in message && active !== null && message.run === active.id) {
      active.receive(message);
    }
    // Anything else is a late word of a run that has ended.
  }

  // -------------------------------------------------------------------------------------------------------
  // Languages

  /** Starts Python in the sandbox, or joins the start in progress. Resolves to the sandbox that has it. */
  async function loadPython(listener?: (progress: number | null) => void): Promise<Sandbox> {
    const box = open();
    if (python === null) {
      const mine: Loading = { done: Promise.resolve(), progress: 0, listeners: new Set(), answer: () => {} };
      const show = (progress: number | null): void => {
        mine.progress = progress;
        for (const each of mine.listeners) tell(() => each(progress));
      };
      const answered = new Promise<void>((resolve, reject) => {
        mine.answer = (problem) => (problem === null ? resolve() : reject(new Error(problem)));
      });
      answered.catch(() => {});
      mine.done = (async () => {
        const [{ files, lock }] = await Promise.all([pythonFiles(show), box.ready]);
        // From here on there is nothing to count: the browser compiles the module and Python starts.
        show(null);
        box.send({ type: 'python', files, lock }, Object.values(files));
        await answered;
        mine.listeners.clear();
      })();
      mine.done.catch(() => {
        // The next call tries again.
        if (python === mine) python = null;
      });
      python = mine;
    }
    if (listener) {
      python.listeners.add(listener);
      const { progress } = python;
      tell(() => listener(progress));
    }
    await python.done;
    return box;
  }

  // -------------------------------------------------------------------------------------------------------
  // A run

  function begin(request: CodeRequest, events: CodeEvents): Run {
    const id = newToken();
    const cells = maxCells(request.problem.n);
    let resolve: (outcome: CodeOutcome) => void = () => {};
    const result = new Promise<CodeOutcome>((done) => (resolve = done));
    /** 'waiting' for the run before and for the language, 'sent' to the sandbox, 'running', 'over'. */
    let phase: 'waiting' | 'sent' | 'running' | 'over' = 'waiting';
    let stopping = false;
    let sentAt = 0;
    let heardAt = 0;
    let startedAt = 0;
    let routes: number[][] | null = null;
    let reports = 0;
    let lines = 0;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    let watch: ReturnType<typeof setInterval> | undefined;

    /** The supervisor's clock, never beyond the time that has really passed here. */
    const elapsed = (claimed: number): number => Math.min(claimed, performance.now() - sentAt);

    const settle = (outcome: CodeOutcome): void => {
      if (phase === 'over') return;
      phase = 'over';
      clearTimeout(killTimer);
      clearInterval(watch);
      if (active === run) active = null;
      if (latest === run) latest = null;
      resolve(outcome);
    };

    const abandon: Run['abandon'] = (status, error) => {
      const elapsedMs = phase === 'running' ? performance.now() - startedAt : 0;
      settle({ status, routes, elapsedMs, reports, ...(error ? { error } : {}) });
    };

    /** Kills the whole sandbox after `ms`, unless the run has ended by then. */
    const killAfter = (ms: number, status: 'stopped' | 'time-limit'): void => {
      const kill = (): void => {
        const elapsedMs = phase === 'running' ? performance.now() - startedAt : 0;
        settle({ status, routes, elapsedMs, reports });
        close('stopped');
      };
      clearTimeout(killTimer);
      // The one that is late may be the page (a busy or a frozen tab): what has arrived by then is read first.
      killTimer = setTimeout(() => (killTimer = setTimeout(kill, 20)), ms);
    };

    const news = (message: News): boolean => {
      reports = message.reports;
      for (const line of message.lines) {
        if (lines > LIMITS.logLines) break;
        lines += 1;
        tell(() => events.onLog?.(line));
      }
      if (message.report !== null) {
        const read = unpackRoutes(message.report.data, cells);
        if (read === null) return false;
        routes = read;
        const elapsedMs = elapsed(message.report.elapsedMs);
        // The page gets a copy of its own: what it does with a report must not change the outcome.
        tell(() => events.onReport?.({ routes: read.map((route) => route.slice()), elapsedMs }));
      }
      return true;
    };

    const ended = (message: End): boolean => {
      const { status, elapsedMs, error } = message;
      if (message.data !== null) {
        const read = unpackRoutes(message.data, cells);
        if (read === null) return false;
        routes = read;
      }
      reports = message.reports;
      settle({ status, routes, elapsedMs: elapsed(elapsedMs), reports, ...(error ? { error } : {}) });
      return true;
    };

    const run: Run = {
      id,
      result,
      abandon,

      receive(message) {
        heardAt = performance.now();
        let fine = true;
        if (message.type === 'running') {
          phase = 'running';
          startedAt = heardAt;
          if (!stopping) killAfter(request.timeLimitMs + LIMITS.graceMs + LIMITS.killMs, 'time-limit');
          tell(() => events.onPhase?.({ name: 'running' }));
        } else if (message.type === 'news') {
          fine = news(message);
        } else if (message.type === 'end') {
          fine = ended(message);
        }
        if (!fine) close('error', { message: 'the sandbox sent an answer that cannot be read' });
      },

      stop() {
        if (phase === 'over' || stopping) return;
        if (phase === 'waiting') {
          settle({ status: 'stopped', routes, elapsedMs: 0, reports });
          return;
        }
        stopping = true;
        sandbox?.send({ type: 'stop', run: id });
        killAfter(LIMITS.killMs, 'stopped');
      },
    };

    /** A sandbox that can take the program now, or null when the run was ended while it waited. */
    const prepared = async (): Promise<Sandbox | null> => {
      const loading = (progress: number | null): void => {
        if (phase === 'waiting') events.onPhase?.({ name: 'loading', progress });
      };
      while (phase === 'waiting') {
        const box = request.language === 'python' ? await loadPython(loading) : open();
        await box.ready;
        // Another one when this was removed in the meantime.
        if (box === sandbox) return box;
      }
      return null;
    };

    const start = async (): Promise<void> => {
      try {
        const read = readRequest(request);
        if (typeof read === 'string') {
          settle({ status: 'error', routes, elapsedMs: 0, reports, error: { message: read } });
          return;
        }
        // One at a time: the run before has been told to stop, and says so within a second at the most.
        while (active !== null) await active.result;
        if (phase !== 'waiting') return;
        const box = await prepared();
        if (box === null || phase !== 'waiting') return;
        phase = 'sent';
        active = run;
        sentAt = heardAt = performance.now();
        box.send({ type: 'run', run: id, ...read.data, limits: { ...LIMITS, maxCells: cells } }, read.buffers);
        // The supervisor speaks at least once a second. Silence means that the frame is gone: a browser that runs out
        // of memory ends the frame's process and tells nobody.
        let lookedAt = heardAt;
        watch = setInterval(() => {
          const time = performance.now();
          // The page itself was asleep (a closed laptop, a frozen tab): the silence counts from now.
          if (time - lookedAt > LIMITS.silenceMs / 2) heardAt = time;
          lookedAt = time;
          if (time - heardAt < LIMITS.silenceMs) return;
          close('error', { message: 'the sandbox stopped answering', hint: HINTS.crashed });
        }, 1_000);
      } catch (error) {
        const what = request.language === 'python' ? 'Python' : 'the sandbox';
        const message = `${what} could not be loaded: ${(error as Error).message}`;
        settle({ status: 'error', routes, elapsedMs: 0, reports, error: { message, hint: HINTS['not-loaded'] } });
      }
    };
    void start();
    return run;
  }

  // -------------------------------------------------------------------------------------------------------

  return {
    async preload(language: CodeLanguage, onProgress) {
      try {
        if (language === 'python') await loadPython(onProgress);
        else await open().ready;
      } catch {
        // The run that needs it tries again and says why it failed.
      }
    },

    run(request, events = {}): CodeHandle {
      latest?.stop();
      const run = begin(request, events);
      latest = run;
      return { result: run.result, stop: () => run.stop() };
    },

    dispose() {
      latest?.abandon('stopped');
      close('stopped');
    },
  };
}
