// One open instance: every answer of this visit, and the runs that make them. No React in here: the page reads the state
// with useSyncExternalStore, and the tests drive the same code with a stand-in for the engine and the runner.
//
// Three rules hold for every answer, wherever it comes from:
//   - its numbers are the Lab's checker's. The engine's driver hands over only answers the checker accepted; whatever a
//     visitor's program or file says is checked here;
//   - a run is worth its best valid answer. Only a run without any shows an answer that breaks a rule, and says so;
//   - a run that streams hundreds of answers changes the state at once and tells the page at most once a frame.
import { check, costAgreement, parseSolution } from '@/lab';
import type { CheckResult, CostAgreement, Instance, Outcome, Problem, Rules } from '@/lab';
import type { DriveEngine, DrivePhase } from '../drive/types.ts';
import type { CodeLanguage, CodeLogLine, CodeProblemReport, CodeRunner } from '../run/types.ts';
import type { RacePoint } from './race';
import type { Slots } from './scene';
import { assignSlots, fieldOf } from './scene';

export type Routes = readonly (readonly number[])[];

/** Where an answer comes from. */
export type AnswerSource =
  /** The Lab's own simple solver, computed when the instance opens. */
  | { kind: 'baseline' }
  | { kind: 'engine'; limitMs: number; seed: number }
  /** `program`: the title of the program, as the page writes it. */
  | { kind: 'code'; language: CodeLanguage; program: string; limitMs: number; seed: number }
  /** `name`: the file's name; empty for pasted text. */
  | { kind: 'file'; name: string };

export type AnswerState = 'loading' | 'running' | 'done' | 'time-limit' | 'stopped' | 'error';

export interface Answer {
  /** Unique in this visit. */
  readonly id: string;
  /** "#3": in the order of this instance's visit. The baseline is 0 and is never called by its number. */
  readonly number: number;
  readonly source: AnswerSource;
  /** The number of the answer this run was asked to improve, or null. */
  readonly startedFrom: number | null;
  readonly state: AnswerState;
  /** Null as long as a run has no answer at all. */
  readonly routes: Routes | null;
  /** The colours of the routes: a route keeps its colour from one answer to the next (scene.ts). */
  readonly slots: Slots | null;
  /** What the checker says the routes are worth. */
  readonly outcome: Outcome | null;
  /** Whether the checker found nothing wrong. */
  readonly valid: boolean;
  /** Runs: when the answer was found, in milliseconds since the run began. */
  readonly foundMs: number | null;
  /** Runs: how long it has been running, or ran. */
  readonly elapsedMs: number;
  /** Runs: every better valid answer, for the chart. The same array grows while the run goes on. */
  readonly points: readonly RacePoint[];
  readonly engine: EngineDetails | null;
  readonly code: CodeDetails | null;
  readonly file: FileDetails | null;
}

export interface EngineDetails {
  readonly phase: DrivePhase;
  readonly steps: number;
  /** The number of routes it is trying to get down to, or null. */
  readonly aim: number | null;
  /** The answer it was asked to start from broke a rule and was left aside. */
  readonly startRefused: boolean;
  readonly error: Error | null;
}

export interface CodeDetails {
  /** While the language is loading: how much of it has arrived (0 to 1), or null when that cannot be told. */
  readonly loading: number | null;
  readonly log: readonly CodeLogLine[];
  readonly error: CodeProblemReport | null;
  /** Answers the program handed over, and how many of them broke a rule. */
  readonly checked: number;
  readonly broken: number;
  /** The last answer broke a rule, and an earlier one that did not is shown instead. */
  readonly fellBack: boolean;
  /** The last answer that broke a rule: its author wants to know which. */
  readonly flawed: Routes | null;
  /** The page could not run it at all, which is no fault of the program. */
  readonly failed: Error | null;
}

export interface FileDetails {
  /** The number each route line of the file carries. */
  readonly labels: readonly number[];
  readonly cost: string | null;
  readonly agreement: CostAgreement;
}

export interface SessionState {
  /** In the order they were made, the baseline first. */
  readonly answers: readonly Answer[];
  /** The answer the visitor chose to look at, or null: then `recent` is on the map. */
  readonly shown: string | null;
  /** What happened last: a run, a file, or the two runs of a race. */
  readonly recent: readonly string[];
  /** The last run of each kind, going on or over. */
  readonly engineRun: string | null;
  readonly codeRun: string | null;
}

export interface EngineRun {
  limitMs: number;
  seed: number;
  /** The id of the answer to improve; null starts from nothing. */
  start: string | null;
}

export interface CodeRun extends EngineRun {
  language: CodeLanguage;
  source: string;
  program: string;
}

export interface SessionOptions {
  instance: Instance;
  rules: Rules;
  /** Null for an instance too large for a distance matrix: its solutions can be checked, nothing can run on it. */
  problem: Problem | null;
  baseline: Routes | null;
  /** The answers of an earlier look at the same instance during this visit. */
  kept?: readonly Answer[];
  drive(): Promise<DriveEngine>;
  runner(): Promise<CodeRunner>;
  /** Calls back before the next frame; returns the way to call it off. */
  later(call: () => void): () => void;
  /** Calls back about ten times a second with the milliseconds since; returns the way to call it off. */
  ticks(call: (sinceMs: number) => void): () => void;
}

export interface Session {
  getState(): SessionState;
  subscribe(listener: () => void): () => void;
  runEngine(run: EngineRun): void;
  runCode(run: CodeRun): void;
  /** Both at once, from the same start, with the same time. */
  race(engine: EngineRun, code: CodeRun): void;
  stop(kind?: 'engine' | 'code'): void;
  /** Reads and checks a solution file. Throws the parser's LabError when the text is none. */
  addSolution(text: string, name: string): Answer;
  /** The checker's whole report on an answer: its routes, stops and violations. */
  report(answer: Pick<Answer, 'routes'>): CheckResult | null;
  show(id: string | null): void;
  /** Takes an answer off the board; a run that is still going is stopped. The baseline stays. */
  remove(id: string): void;
  /** Stops everything. The state stays readable. */
  close(): void;
}

type Draft = { -readonly [K in keyof Answer]: Answer[K] };

let made = 0;

export function isRunning(answer: Pick<Answer, 'state'> | null | undefined): boolean {
  return answer?.state === 'loading' || answer?.state === 'running';
}

export function openSession(options: SessionOptions): Session {
  const { instance, rules, problem, later } = options;
  const listeners = new Set<() => void>();
  const drafts = new Map<string, Draft>();
  /** The way to stop each run that is going on. */
  const stops = new Map<string, () => void>();
  const reports = new WeakMap<Routes, CheckResult>();
  const changed = new Set<string>();
  const field = fieldOf(instance);
  /** The routes each answer's colours were made for. */
  const coloured = new Map<string, Routes>();
  let calledOff: (() => void) | null = null;
  let closed = false;
  let last = 0;
  let state: SessionState = { answers: [], shown: null, recent: [], engineRun: null, codeRun: null };

  const reportOn = (routes: Routes): CheckResult => {
    let report = reports.get(routes);
    if (report === undefined) {
      report = check(instance, rules, routes, problem ? { matrix: problem.matrix } : {});
      reports.set(routes, report);
    }
    return report;
  };

  // ---- telling the page ----

  const publish = (more: Partial<SessionState> = {}): void => {
    calledOff?.();
    calledOff = null;
    if (changed.size > 0) {
      const known = new Map(state.answers.map((answer) => [answer.id, answer]));
      // Only for what the page is about to draw: most answers of a quick run are never seen.
      for (const draft of drafts.values()) {
        if (draft.routes === null || coloured.get(draft.id) === draft.routes) continue;
        draft.slots = assignSlots(field, draft.routes, draft.slots);
        coloured.set(draft.id, draft.routes);
      }
      const answers = [...drafts.values()].map((draft) =>
        changed.has(draft.id) || !known.has(draft.id) ? { ...draft } : (known.get(draft.id) as Answer)
      );
      changed.clear();
      state = { ...state, answers, ...more };
    } else {
      state = { ...state, ...more };
    }
    for (const listener of [...listeners]) listener();
  };

  /** Notes a change; the page hears of it before its next frame. */
  const touch = (draft: Draft): void => {
    changed.add(draft.id);
    calledOff ??= later(() => {
      calledOff = null;
      publish();
    });
  };

  const add = (source: AnswerSource, start: Answer | null): Draft => {
    made += 1;
    if (source.kind !== 'baseline') last += 1;
    const draft: Draft = {
      id: `a${made}`,
      number: source.kind === 'baseline' ? 0 : last,
      source,
      startedFrom: start?.number ?? null,
      state: 'done',
      routes: null,
      // What is made from another answer begins with its colours.
      slots: start?.slots ?? null,
      outcome: null,
      valid: false,
      foundMs: null,
      elapsedMs: 0,
      points: [],
      engine: null,
      code: null,
      file: null,
    };
    drafts.set(draft.id, draft);
    changed.add(draft.id);
    return draft;
  };

  const setAnswer = (draft: Draft, routes: Routes, outcome: Outcome, valid: boolean, foundMs: number | null): void => {
    draft.routes = routes;
    draft.outcome = { routes: outcome.routes, distance: outcome.distance };
    draft.valid = valid;
    draft.foundMs = foundMs;
    if (valid && foundMs !== null) {
      (draft.points as RacePoint[]).push({ ms: foundMs, routes: outcome.routes, distance: outcome.distance });
    }
  };

  /** The answer a run was asked to improve. One that breaks a rule is passed on: whoever runs it decides. */
  const startOf = (id: string | null): Answer | null => {
    const start = id === null ? undefined : drafts.get(id);
    return start?.routes ? start : null;
  };

  /** A run has begun: it is what the map shows, beside a run of the other kind that is still going. */
  const begin = (draft: Draft): Partial<SessionState> => {
    const other = state.recent.filter((id) => {
      const beside = drafts.get(id);
      // The one before of the same kind was told to stop just now and may not have said so yet.
      return beside !== undefined && isRunning(beside) && beside.source.kind !== draft.source.kind;
    });
    const recent = draft.engine ? [draft.id, ...other] : [...other, draft.id];
    return { shown: null, recent, ...(draft.engine ? { engineRun: draft.id } : { codeRun: draft.id }) };
  };

  const end = (draft: Draft, how: AnswerState): void => {
    stops.delete(draft.id);
    draft.state = how;
    // Stopped before it had anything to show: nothing happened.
    if (how === 'stopped' && draft.routes === null && drafts.has(draft.id)) forget(draft.id);
    else if (drafts.has(draft.id)) {
      changed.add(draft.id);
      publish();
    }
  };

  const forget = (id: string): void => {
    drafts.delete(id);
    changed.add(id);
    publish({
      shown: state.shown === id ? null : state.shown,
      recent: state.recent.filter((each) => each !== id),
      engineRun: state.engineRun === id ? null : state.engineRun,
      codeRun: state.codeRun === id ? null : state.codeRun,
    });
  };

  // ---- the engine ----

  const startEngine = ({ limitMs, seed, start }: EngineRun): Partial<SessionState> => {
    if (problem === null || closed) return {};
    halt('engine');
    const from = startOf(start);
    const draft = add({ kind: 'engine', limitMs, seed }, from);
    draft.state = 'loading';
    let details: EngineDetails = { phase: 'loading', steps: 0, aim: null, startRefused: false, error: null };
    const say = (news: Partial<EngineDetails>): void => {
      details = { ...details, ...news };
      draft.engine = details;
    };
    say({});
    let over = false;
    stops.set(draft.id, () => {
      over = true;
      end(draft, 'stopped');
    });

    const fail = (error: unknown): void => {
      if (over) return;
      over = true;
      say({ error: error instanceof Error ? error : new Error(String(error)) });
      end(draft, 'error');
    };

    const run = (driveEngine: DriveEngine): void => {
      if (over) return;
      const handle = driveEngine(
        { problem, timeLimitMs: limitMs, seed, ...(from?.routes ? { start: from.routes } : {}) },
        {
          onAnswer(answer) {
            if (over) return;
            const outcome = { routes: answer.routes.length, distance: answer.distance };
            setAnswer(draft, answer.routes, outcome, true, answer.elapsedMs);
            draft.elapsedMs = Math.max(draft.elapsedMs, answer.elapsedMs);
            touch(draft);
          },
          onProgress({ phase, steps, elapsedMs, aim }) {
            if (over) return;
            draft.state = phase === 'loading' ? 'loading' : 'running';
            draft.elapsedMs = elapsedMs;
            say({ phase, steps, aim });
            touch(draft);
          },
        }
      );
      // From here on the driver ends the run: its outcome says what it did until then.
      stops.set(draft.id, () => handle.stop());
      void handle.result.then((outcome) => {
        if (over) return;
        over = true;
        const { answer, status, steps, elapsedMs, error, startRefused } = outcome;
        if (answer !== null && answer.routes.length > 0) {
          const better = draft.outcome === null || rules.compare(outcomeOf(answer), draft.outcome) < 0;
          if (better) setAnswer(draft, answer.routes, outcomeOf(answer), true, answer.elapsedMs);
        }
        draft.elapsedMs = elapsedMs;
        say({ steps, aim: null, startRefused: startRefused === true, error: error ?? null });
        end(draft, status === 'finished' ? 'done' : status);
      }, fail);
    };
    options.drive().then(run).catch(fail);
    return begin(draft);
  };

  // ---- a visitor's program ----

  const startCode = ({ limitMs, seed, start, language, source, program }: CodeRun): Partial<SessionState> => {
    if (problem === null || closed) return {};
    halt('code');
    const from = startOf(start);
    const draft = add({ kind: 'code', language, program, limitMs, seed }, from);
    draft.state = 'loading';
    let details: CodeDetails = {
      loading: null,
      log: [],
      error: null,
      checked: 0,
      broken: 0,
      fellBack: false,
      flawed: null,
      failed: null,
    };
    const say = (news: Partial<CodeDetails>): void => {
      details = { ...details, ...news };
      draft.code = details;
    };
    say({});
    let over = false;
    // The runner says when a program begins and what it reports. In between the clock is the page's own.
    let quiet: (() => void) | null = null;
    const finish = (how: AnswerState): void => {
      over = true;
      quiet?.();
      end(draft, how);
    };
    stops.set(draft.id, () => finish('stopped'));

    /** Checks what the program handed over and keeps it when it is the best so far. */
    const take = (routes: Routes, ms: number): void => {
      const result = reportOn(routes);
      say({
        checked: details.checked + 1,
        broken: details.broken + (result.feasible ? 0 : 1),
        fellBack: !result.feasible && draft.valid,
        flawed: result.feasible ? details.flawed : routes,
      });
      if (result.feasible) {
        if (!draft.valid || rules.compare(result, draft.outcome as Outcome) < 0) {
          setAnswer(draft, routes, result, true, ms);
        }
      } else if (!draft.valid) {
        setAnswer(draft, routes, result, false, ms);
      }
    };

    const fail = (error: unknown): void => {
      if (over) return;
      say({ failed: error instanceof Error ? error : new Error(String(error)) });
      finish('error');
    };

    const run = (runner: CodeRunner): void => {
      if (over) return;
      const handle = runner.run(
        { language, source, problem, timeLimitMs: limitMs, seed, ...(from?.routes ? { start: from.routes } : {}) },
        {
          onPhase(phase) {
            if (over) return;
            draft.state = phase.name;
            say({ loading: phase.name === 'loading' ? phase.progress : null });
            touch(draft);
            if (phase.name === 'running') {
              quiet ??= options.ticks((sinceMs) => {
                draft.elapsedMs = Math.max(draft.elapsedMs, sinceMs);
                touch(draft);
              });
            }
          },
          onReport({ routes, elapsedMs }) {
            if (over) return;
            draft.elapsedMs = Math.max(draft.elapsedMs, elapsedMs);
            take(routes, elapsedMs);
            touch(draft);
          },
          onLog(line) {
            if (over) return;
            say({ log: [...details.log, line] });
            touch(draft);
          },
        }
      );
      stops.set(draft.id, () => handle.stop());
      void handle.result.then((outcome) => {
        if (over) return;
        draft.elapsedMs = outcome.elapsedMs;
        // The last word of a program is checked like every other one. A program that failed after its last report
        // hands that report over once more.
        const seen = draft.routes;
        if (outcome.routes !== null && !(seen !== null && sameRoutes(outcome.routes, seen))) {
          take(outcome.routes, outcome.elapsedMs);
        }
        say({ error: outcome.error ?? null, loading: null });
        finish(outcome.status === 'finished' ? 'done' : outcome.status);
      }, fail);
    };
    options.runner().then(run).catch(fail);
    return begin(draft);
  };

  const halt = (kind?: 'engine' | 'code'): void => {
    for (const [id, stop] of [...stops]) {
      const draft = drafts.get(id);
      if (kind === undefined || draft?.source.kind === kind) stop();
    }
  };

  // ---- the beginning: what is known of this instance ----

  if (options.kept && options.kept.length > 0) {
    for (const answer of options.kept) {
      drafts.set(answer.id, { ...answer });
      if (answer.routes !== null) coloured.set(answer.id, answer.routes);
    }
    last = Math.max(...options.kept.map((answer) => answer.number));
    // The best answer so far is where the visitor left off.
    const [best] = options.kept
      .filter((answer) => answer.valid && answer.source.kind !== 'baseline')
      .sort((a, b) => rules.compare(a.outcome as Outcome, b.outcome as Outcome));
    state = { ...state, answers: options.kept, recent: best ? [best.id] : [] };
  } else if (options.baseline !== null) {
    const draft = add({ kind: 'baseline' }, null);
    const result = reportOn(options.baseline);
    setAnswer(draft, options.baseline, result, result.feasible, null);
    publish();
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    runEngine: (run) => publish(startEngine(run)),
    runCode: (run) => publish(startCode(run)),
    race(engine, code) {
      halt();
      publish(startEngine(engine));
      publish(startCode(code));
    },
    stop: halt,
    addSolution(text, name) {
      const { routes, labels, cost } = parseSolution(text);
      const result = reportOn(routes);
      const draft = add({ kind: 'file', name }, null);
      setAnswer(draft, routes, result, result.feasible, null);
      draft.file = { labels, cost, agreement: costAgreement(rules, cost, result.distance) };
      const running = state.recent.filter((id) => isRunning(drafts.get(id)));
      publish({ shown: running.length > 0 ? draft.id : null, recent: running.length > 0 ? state.recent : [draft.id] });
      return state.answers.find((answer) => answer.id === draft.id) as Answer;
    },
    report: (answer) => (answer.routes === null ? null : reportOn(answer.routes)),
    show: (id) => publish({ shown: id !== null && drafts.has(id) ? id : null }),
    remove(id) {
      const draft = drafts.get(id);
      if (draft === undefined || draft.source.kind === 'baseline') return;
      stops.get(id)?.();
      if (drafts.has(id)) forget(id);
    },
    close() {
      if (closed) return;
      closed = true;
      listeners.clear();
      halt();
      // A run is told to stop and says so a moment later; what is kept of this visit must not wait for that.
      for (const draft of [...drafts.values()]) {
        if (!isRunning(draft)) continue;
        if (draft.routes === null) drafts.delete(draft.id);
        else draft.state = 'stopped';
        changed.add(draft.id);
      }
      publish();
    },
  };
}

function outcomeOf(answer: { routes: Routes; distance: number }): Outcome {
  return { routes: answer.routes.length, distance: answer.distance };
}

function sameRoutes(a: Routes, b: Routes): boolean {
  return (
    a.length === b.length &&
    a.every((route, r) => {
      const other = b[r] as readonly number[];
      return route.length === other.length && route.every((customer, i) => customer === other[i]);
    })
  );
}
