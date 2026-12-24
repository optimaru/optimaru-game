// A board in play: the session's state machine (src/lib/session.ts) driven by the real world. This is where
// the engine is started on the same board in the background, where its answer is checked against the game's
// own scorer and cached, where the board in play is stored after every move, and where a finished attempt
// is filed. It also puts the questions of "Optimize from here" (src/lib/fill.ts) to the engine. Everything it needs
// from outside comes in as `PlayDeps`, so the tests run it with a fake engine, a store in memory and a clock they hold.
import engineInfo from '../../engine/engine.json';
import type { BoardRef } from '@/lib/board';
import { boardKey } from '@/lib/board';
import type { DateKey } from '@/lib/daily';
import type {
  BestEvent,
  Engine,
  EngineModuleId,
  ProblemOf,
  SolveHandle,
  SolveResult,
  SolutionOf,
} from '@/lib/engine/types';
import type { Fill, Scored } from '@/lib/fill';
import { bestKeeping, isSettled, nextQuestion } from '@/lib/fill';
import type { GameModel, Level } from '@/lib/game';
import { levelOf, parSeedsOf } from '@/lib/game';
import { thin } from '@/lib/replay';
import { isEngineFacts } from '@/lib/result';
import { bestIndex, strictlyBetter } from '@/lib/scoring';
import type { Par, ParFailure, ParFrame, SessionAction, SessionState } from '@/lib/session';
import { REMATCH_FACTOR, createSession, currentAnswer } from '@/lib/session';
import type { Store } from '@/lib/storage';
import { getStamped, parKey, progressKey, putStamped, recordBest, recordDay } from '@/lib/storage';

/** The optimaru release the site's engine modules are built from (engine/engine.json). */
export const ENGINE_VERSION: string = engineInfo.optimaru.version;

/**
 * The time cap of a par solve. Generous: a par solve is bound by its step limit, and the cap only catches
 * a device so slow that the limit would take longer than a visitor waits. A par the cap stopped is marked
 * as limited by time and is this device's own.
 */
export const PAR_TIME_LIMIT_MS = 20_000;
/** The time cap of a solve of a rematch (ten times the steps). */
export const REMATCH_TIME_LIMIT_MS = 60_000;
/** How long past the time cap of a solve the engine may stay silent before it is given up. */
const SILENCE_MS = 15_000;
/** How many of a solve's new-best answers are kept for the replay. */
const KEEP_FRAMES = 24;

export interface PlayDeps {
  /** The engine. Called when a solve is needed; may throw when there is no engine on this device. */
  engine: () => Engine;
  store: Store;
  /** Milliseconds since 1970 (Date.now). */
  now: () => number;
  /** The visitor's date. */
  today: () => DateKey;
  /** The engine release that pars are cached under. Default: ENGINE_VERSION. */
  engineVersion?: string;
  parTimeLimitMs?: number;
  rematchTimeLimitMs?: number;
  /** Runs `run` a moment later and returns a way to call it off. Default: a 400 ms timer. */
  later?: (run: () => void) => () => void;
  /** Told about engine failures (the page logs them). */
  report?: (problem: unknown) => void;
}

export interface Play<Instance, Answer> {
  readonly board: BoardRef;
  readonly level: Level;
  readonly instance: Instance;
  getState(): SessionState<Answer>;
  /** Calls `listener` after every change of the state. Returns the way to stop. */
  subscribe(listener: () => void): () => void;
  /** The board committed a new answer: one undo step. */
  edit(answer: Answer): void;
  undo(): void;
  redo(): void;
  reset(): void;
  /** "Show optimaru's answer", or "Finish" when there is no par. */
  reveal(): void;
  /** A practice attempt at the same board. */
  again(): void;
  /** After a win: the engine solves again, from the same seeds, with ten times the steps. */
  rematch(): void;
  /** "Optimize from here", for as long as it is open: what is known about the answer on the board. Null: closed. */
  getFill(): Fill<Answer> | null;
  /**
   * Opens it: the engine solves the board again with the player's decisions settled, from the seeds of par and with its
   * step limit. Nothing happens for an answer that breaks a rule or holds no decision, or where there is no engine.
   */
  ask(): void;
  /** Of a finished answer: only its first k decisions stay. */
  keepOnly(k: number): void;
  /** Closes it: the player's board is as it was. */
  back(): void;
  /** Takes the filled answer that is shown, and closes it. */
  take(): void;
  /** The page was hidden: the player's clock stops and the board in play is stored. */
  pause(): void;
  /** The page is shown again. */
  resume(): void;
  /** The board leaves the page: running solves are cancelled and the board in play is stored. */
  dispose(): void;
}

function defaultLater(run: () => void): () => void {
  const id = setTimeout(run, 400);
  return () => clearTimeout(id);
}

class ParError extends Error {
  constructor(
    readonly reason: ParFailure,
    message: string
  ) {
    super(message);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Several solves of one problem, side by side. */
interface Solves<Solution> {
  /** Their results in the order of the seeds, or null when they were cancelled. Rejects with a ParError. */
  results: Promise<SolveResult<Solution>[] | null>;
  cancel(): void;
}

function messageOf(problem: unknown): string {
  return problem instanceof Error ? problem.message : String(problem);
}

export function startPlay<Instance, Answer, M extends EngineModuleId, L extends Level>(
  model: GameModel<Instance, Answer, M, L>,
  board: BoardRef,
  deps: PlayDeps
): Play<Instance, Answer> {
  const level = levelOf(model, board.level);
  const seeds = parSeedsOf(level);
  const instance = model.generate(board.seed, level);
  const session = createSession(model, instance);
  const key = boardKey(board);
  const savedAs = progressKey(model.id, key);
  const engineVersion = deps.engineVersion ?? ENGINE_VERSION;
  const later = deps.later ?? defaultLater;
  const listeners = new Set<() => void>();

  let state: SessionState<Answer> =
    session.restore(getStamped(deps.store.read().progress, savedAs)) ?? session.initial(deps.today());
  let disposed = false;
  let callOffSave: (() => void) | null = null;
  let dirty = false;
  const solves = new Set<SolveHandle<SolutionOf<M>>>();
  let fill: Fill<Answer> | null = null;
  /** The question of the fill that the engine is at. */
  let asking: Solves<SolutionOf<M>> | null = null;
  /** What came out of the questions so far, by the decisions that were kept. */
  const filled = new Map<string, Scored<Answer> | null>();

  // ---- storage ----

  function save(): void {
    callOffSave?.();
    callOffSave = null;
    if (!dirty) return;
    dirty = false;
    const at = deps.now();
    deps.store.update((data) => putStamped(data.progress, savedAs, session.snapshot(state, at), at));
  }

  function saveSoon(): void {
    dirty = true;
    if (callOffSave === null) callOffSave = later(save);
  }

  function file(): void {
    const { result, practice, startedOn } = state;
    if (result === null || practice) return;
    deps.store.update((data) => {
      if (board.daily) {
        const counted = startedOn === board.daily.date;
        recordDay(data, model.id, board.daily.date, { level: level.id, playedOn: startedOn, counted, result });
      }
      recordBest(data, model.id, level.id, result.rank);
    });
  }

  function tell(): void {
    for (const listener of [...listeners]) listener();
  }

  function dispatch(action: SessionAction<Answer>): void {
    const before = state;
    state = session.reduce(state, action);
    if (state === before) return;
    if (before.phase !== 'done' && state.phase === 'done') {
      file();
      dirty = true;
      save();
    } else if (
      state.answers !== before.answers ||
      state.cursor !== before.cursor ||
      state.phase !== before.phase ||
      state.asked !== before.asked
    ) {
      saveSoon();
    }
    // The question was about a board that is gone.
    if (fill && (currentAnswer(state) !== fill.base || state.phase !== before.phase)) closeFill();
    tell();
  }

  // ---- the engine ----

  /**
   * The best of the solves' answers, each of them checked against the game's own scorer. A solve that found no complete
   * and valid answer, and says so, takes no part; null when none of them has one. `keep`: the decisions they had to keep.
   */
  function bestOf(
    results: readonly SolveResult<SolutionOf<M>>[],
    keep?: Answer
  ): (Scored<Answer> & { seed: number; result: SolveResult<SolutionOf<M>> }) | null {
    const found: { seed: number; value: number; answer: Answer; result: SolveResult<SolutionOf<M>> }[] = [];
    results.forEach((result, i) => {
      const answer = model.fromSolution(instance, result.solution, keep);
      const own = numberOf(answer);
      const stated = model.valueOf(result.score, instance);
      if (stated !== own) {
        throw new ParError(
          'mismatch',
          `The engine states ${String(stated)} for its answer and the game scores it ${String(own)}.`
        );
      }
      if (own !== null) found.push({ seed: seeds[i] as number, value: own, answer, result });
    });
    // They are in the order of their seeds: of equal answers it is the lowest seed's, whichever ended first.
    const values = found.map((one) => one.value);
    return found[bestIndex(values, model.better)] ?? null;
  }

  function toPar(results: readonly SolveResult<SolutionOf<M>>[], stepLimit: number): Par<Answer> {
    const best = bestOf(results);
    if (!best) throw new ParError('mismatch', 'The engine found no answer that is complete and breaks no rule.');
    const frames = thin(best.result.bests, KEEP_FRAMES).map((event): ParFrame<Answer> => {
      const answer = model.fromSolution(instance, event.solution);
      return { step: event.step, elapsedMs: event.elapsedMs, value: numberOf(answer), answer };
    });
    const sum = (of: (result: SolveResult<SolutionOf<M>>) => number): number =>
      results.reduce((total, result) => total + of(result), 0);
    return {
      value: best.value,
      answer: best.answer,
      frames,
      engine: {
        steps: sum((result) => result.steps),
        stepLimit: stepLimit * results.length,
        elapsedMs: sum((result) => result.elapsedMs),
        // Not reproducible means the cap ended the solve and not the step limit (a cancelled one never gets here).
        limitedByTime: results.some((result) => result.reproducible === false),
        version: best.result.engineVersion,
        ...(results.length > 1 && { solves: results.length, seed: best.seed }),
      },
    };
  }

  /** The number of an answer that is complete and valid; null for any other. */
  function numberOf(answer: Answer): number | null {
    const { complete, valid, value } = model.evaluate(instance, answer);
    return complete && valid ? value : null;
  }

  /** A par read back from storage, scored again: nothing stored is trusted for a number. */
  function readPar(raw: unknown): Par<Answer> | null {
    if (!isRecord(raw) || !isEngineFacts(raw.engine) || !Array.isArray(raw.frames)) return null;
    const answer = model.readAnswer(instance, raw.answer);
    if (answer === null) return null;
    const value = numberOf(answer);
    if (value === null || value !== raw.value) return null;
    const frames: ParFrame<Answer>[] = [];
    for (const item of raw.frames) {
      if (!isRecord(item) || typeof item.step !== 'number' || typeof item.elapsedMs !== 'number') return null;
      const frameAnswer = model.readAnswer(instance, item.answer);
      if (frameAnswer === null) return null;
      frames.push({ step: item.step, elapsedMs: item.elapsedMs, value: numberOf(frameAnswer), answer: frameAnswer });
    }
    return { value, answer, frames, engine: raw.engine };
  }

  function storedAs(stepLimit: number): string {
    return parKey(model.id, key, engineVersion, stepLimit, seeds.length);
  }

  function cachedPar(stepLimit: number): Par<Answer> | null {
    return readPar(getStamped(deps.store.read().pars, storedAs(stepLimit)));
  }

  /**
   * Solves a problem from each of the level's seeds with a step limit, side by side. It is all of the solves or none:
   * the best of fewer could be another answer than everybody else's.
   */
  function solveAll(
    problemOf: () => ProblemOf<M>,
    stepLimit: number,
    timeLimitMs: number,
    hear?: (event: BestEvent<SolutionOf<M>>) => void
  ): Solves<SolutionOf<M>> {
    const handles: SolveHandle<SolutionOf<M>>[] = [];
    const stop = (): void => {
      for (const handle of handles) if (solves.delete(handle)) handle.cancel();
    };
    try {
      const engine = deps.engine();
      const problem = problemOf();
      for (const seed of seeds) {
        const handle = engine.solve(model.module, problem, { timeLimitMs, stepLimit, seed }, hear);
        handles.push(handle);
        solves.add(handle);
      }
    } catch (problem) {
      stop();
      return { results: Promise.reject(new ParError('unavailable', messageOf(problem))), cancel: stop };
    }
    const results = new Promise<SolveResult<SolutionOf<M>>[] | null>((resolve, reject) => {
      // An engine that never answers (a download that hangs) must not leave the page waiting for ever. A solve may
      // have to wait for a free worker, so the wait begins anew whenever one of them ends.
      let silence: ReturnType<typeof setTimeout> | undefined;
      const listen = (): void => {
        clearTimeout(silence);
        silence = setTimeout(() => {
          reject(new ParError('unavailable', 'The engine did not answer in time.'));
          stop();
        }, timeLimitMs + SILENCE_MS);
      };
      const ended = handles.map(async (handle) => {
        const result = await handle.result;
        solves.delete(handle);
        listen();
        return result;
      });
      listen();
      Promise.all(ended)
        .then(
          (all) => resolve(disposed || all.some((result) => result.cancelled) ? null : all),
          (problem: unknown) => {
            stop();
            reject(new ParError('unavailable', messageOf(problem)));
          }
        )
        .finally(() => clearTimeout(silence));
    });
    return { results, cancel: stop };
  }

  /** Solves the board as it is. Resolves with the par, or with null when the play was disposed meanwhile. */
  async function solve(
    stepLimit: number,
    timeLimitMs: number,
    onBest?: (value: number | null, step: number, elapsedMs: number) => void
  ): Promise<Par<Answer> | null> {
    // What is told while the solves run is the best that any of them has.
    let leader: number | null = null;
    const hear =
      onBest &&
      ((event: BestEvent<SolutionOf<M>>): void => {
        if (disposed) return;
        const value = numberOf(model.fromSolution(instance, event.solution));
        if (leader !== null && (value === null || !strictlyBetter(value, leader, model.better))) return;
        leader = value;
        onBest(value, event.step, event.elapsedMs);
      });
    const results = await solveAll(() => model.toProblem(instance), stepLimit, timeLimitMs, hear).results;
    if (results === null) return null;
    const par = toPar(results, stepLimit);
    if (par.engine.version === engineVersion) {
      const at = deps.now();
      deps.store.update((data) => putStamped(data.pars, storedAs(stepLimit), par, at));
    }
    return par;
  }

  function failure(problem: unknown): ParFailure {
    deps.report?.(problem);
    return problem instanceof ParError ? problem.reason : 'unavailable';
  }

  // ---- "Optimize from here" ----

  /** The fill has changed: tells the page, counts the help once there is an answer, and asks the next question. */
  function fillChanged(): void {
    if (fill === null) return;
    const { base, keep } = fill;
    if (isSettled(fill, keep, model.better)) dispatch({ type: 'asked', answer: base });
    askNext();
    tell();
  }

  function learn(kept: number, found: Scored<Answer> | null): void {
    if (fill === null) return;
    fill = { ...fill, known: new Map(fill.known).set(kept, found) };
    fillChanged();
  }

  function askNext(): void {
    const { decisions } = model;
    if (fill === null || asking !== null || !decisions) return;
    const { base } = fill;
    const kept = nextQuestion(fill, model.better);
    if (kept === null) return;
    const keep = decisions.first(instance, base, kept);
    const key = JSON.stringify(keep);
    const known = filled.get(key);
    if (known !== undefined) return learn(kept, known);
    const run = solveAll(
      () => model.toProblem(instance, keep),
      level.parSteps,
      deps.parTimeLimitMs ?? PAR_TIME_LIMIT_MS
    );
    asking = run;
    run.results
      .then((results) => {
        // Null: it was closed, or the board left the page.
        if (results === null) return;
        const best = bestOf(results, keep);
        const found = best && { value: best.value, answer: best.answer };
        filled.set(key, found);
        if (asking !== run) return;
        asking = null;
        learn(kept, found);
      })
      .catch((problem: unknown) => {
        if (asking !== run || disposed) return;
        asking = null;
        failure(problem);
        if (fill) fill = { ...fill, failed: true };
        tell();
      });
  }

  function closeFill(): void {
    fill = null;
    const run = asking;
    asking = null;
    run?.cancel();
  }

  /** Par is the answer to "and if nothing stays?". */
  function gotPar(par: Par<Answer>): void {
    dispatch({ type: 'par', par, at: deps.now() });
    if (fill?.finished) learn(0, { value: par.value, answer: par.answer });
  }

  // The engine starts on the board at once; the player never waits for it.
  const known = cachedPar(level.parSteps);
  if (known) {
    // Through dispatch: a stored attempt that already ties this par is finished here, and filed.
    gotPar(known);
  } else {
    solve(level.parSteps, deps.parTimeLimitMs ?? PAR_TIME_LIMIT_MS).then(
      (par) => {
        if (par && !disposed) gotPar(par);
      },
      (problem: unknown) => {
        if (!disposed) dispatch({ type: 'parFailed', reason: failure(problem) });
      }
    );
  }

  return {
    board,
    level,
    instance,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    edit: (answer) => dispatch({ type: 'edit', answer, at: deps.now() }),
    undo: () => dispatch({ type: 'undo', at: deps.now() }),
    redo: () => dispatch({ type: 'redo', at: deps.now() }),
    reset: () => dispatch({ type: 'reset', at: deps.now() }),
    reveal: () => dispatch({ type: 'reveal', at: deps.now() }),
    again: () => dispatch({ type: 'again' }),
    rematch() {
      if (state.phase !== 'done' || state.rematch.status === 'running' || state.par.status !== 'ready') return;
      const stepLimit = level.parSteps * REMATCH_FACTOR;
      dispatch({ type: 'rematchStart', stepLimit: stepLimit * seeds.length });
      const cached = cachedPar(stepLimit);
      if (cached) {
        dispatch({ type: 'rematchDone', par: cached });
        return;
      }
      solve(stepLimit, deps.rematchTimeLimitMs ?? REMATCH_TIME_LIMIT_MS, (value, step, elapsed) =>
        dispatch({ type: 'rematchBest', value, step, elapsedMs: elapsed })
      ).then(
        (par) => {
          if (par && !disposed) dispatch({ type: 'rematchDone', par });
        },
        (problem: unknown) => {
          if (disposed) return;
          failure(problem);
          dispatch({ type: 'rematchFailed' });
        }
      );
    },
    getFill: () => fill,
    ask() {
      const { decisions } = model;
      if (fill !== null || !decisions || state.par.status === 'failed' || !state.evaluation.valid) return;
      const base = currentAnswer(state);
      const count = decisions.count(instance, base);
      if (count === 0) return;
      const { complete, value } = state.evaluation;
      const open = decisions.isOpen?.(instance, base) ?? false;
      // After the end every answer is looked back at as a finished one.
      const finished = complete && (!open || state.phase === 'done');
      const known = new Map<number, Scored<Answer> | null>();
      if (finished) {
        if (!open && value !== null) known.set(count, { value, answer: base });
        if (state.par.status === 'ready') known.set(0, { value: state.par.par.value, answer: state.par.par.answer });
      }
      fill = { base, count, finished, keep: finished ? count >> 1 : count, known, failed: false };
      fillChanged();
    },
    keepOnly(k) {
      if (fill === null || !fill.finished) return;
      const keep = Math.max(0, Math.min(fill.count, Math.round(k)));
      if (keep === fill.keep) return;
      fill = { ...fill, keep };
      fillChanged();
    },
    back() {
      if (fill === null) return;
      closeFill();
      tell();
    },
    take() {
      if (fill === null || state.phase === 'done' || !isSettled(fill, fill.keep, model.better)) return;
      const found = bestKeeping(fill, fill.keep, model.better);
      if (found === null) return;
      closeFill();
      dispatch({ type: 'take', answer: found.answer, at: deps.now() });
      tell();
    },
    pause() {
      dispatch({ type: 'pause', at: deps.now() });
      // A hidden page may never come back: store the board now.
      if (state.clock.started && state.phase !== 'done') dirty = true;
      save();
    },
    resume: () => dispatch({ type: 'resume', at: deps.now() }),
    dispose() {
      if (disposed) return;
      disposed = true;
      closeFill();
      for (const handle of solves) handle.cancel();
      solves.clear();
      if (state.clock.started && state.phase !== 'done') dirty = true;
      save();
      listeners.clear();
    },
  };
}
