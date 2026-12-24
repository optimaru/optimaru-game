// A board in play: the session's state machine (src/lib/session.ts) driven by the real world. This is where
// the engine is started on the same board in the background, where its answer is checked against the game's
// own scorer and cached, where the board in play is stored after every move, and where a finished attempt
// is filed. Everything it needs from outside comes in as `PlayDeps`, so the tests run it with a fake engine,
// a store in memory and a clock they hold.
import engineInfo from '../../engine/engine.json';
import type { BoardRef } from '@/lib/board';
import { boardKey } from '@/lib/board';
import type { DateKey } from '@/lib/daily';
import type { Engine, EngineModuleId, SolveHandle, SolveResult, SolutionOf } from '@/lib/engine/types';
import type { GameModel, Level } from '@/lib/game';
import { levelOf } from '@/lib/game';
import { thin } from '@/lib/replay';
import type { Par, ParFailure, ParFrame, SessionAction, SessionState } from '@/lib/session';
import { REMATCH_FACTOR, createSession } from '@/lib/session';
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
/** The time cap of a rematch (ten times the steps). */
export const REMATCH_TIME_LIMIT_MS = 60_000;
/** How long past its time cap a solve may stay silent before it is given up. */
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
  /** After a win: the engine solves again with ten times the steps. */
  rematch(): void;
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

export function startPlay<Instance, Answer, M extends EngineModuleId, L extends Level>(
  model: GameModel<Instance, Answer, M, L>,
  board: BoardRef,
  deps: PlayDeps
): Play<Instance, Answer> {
  const level = levelOf(model, board.level);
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

  function dispatch(action: SessionAction<Answer>): void {
    const before = state;
    state = session.reduce(state, action);
    if (state === before) return;
    if (before.phase !== 'done' && state.phase === 'done') {
      file();
      dirty = true;
      save();
    } else if (state.answers !== before.answers || state.cursor !== before.cursor || state.phase !== before.phase) {
      saveSoon();
    }
    for (const listener of [...listeners]) listener();
  }

  // ---- the engine ----

  /** A solve's result as a par, checked against the game's own scorer. */
  function toPar(result: SolveResult<SolutionOf<M>>, stepLimit: number): Par<Answer> {
    const answer = model.fromSolution(instance, result.solution);
    const evaluation = model.evaluate(instance, answer);
    const stated = model.valueOf(result.score);
    if (!evaluation.complete || !evaluation.valid || evaluation.value === null || stated !== evaluation.value) {
      throw new ParError(
        'mismatch',
        `The engine states ${String(stated)} for its answer and the game scores it ${String(evaluation.value)}.`
      );
    }
    const frames = thin(result.bests, KEEP_FRAMES).map((best): ParFrame<Answer> => {
      const frameAnswer = model.fromSolution(instance, best.solution);
      const frame = model.evaluate(instance, frameAnswer);
      const value = frame.complete && frame.valid ? frame.value : null;
      return { step: best.step, elapsedMs: best.elapsedMs, value, answer: frameAnswer };
    });
    return {
      value: evaluation.value,
      answer,
      frames,
      engine: {
        steps: result.steps,
        stepLimit,
        elapsedMs: result.elapsedMs,
        // Not reproducible means the cap ended the solve and not the step limit (a cancelled one never gets here).
        limitedByTime: result.reproducible === false,
        version: result.engineVersion,
      },
    };
  }

  /** A par read back from storage, scored again: nothing stored is trusted for a number. */
  function readPar(raw: unknown): Par<Answer> | null {
    if (!isRecord(raw) || !isRecord(raw.engine) || !Array.isArray(raw.frames)) return null;
    const answer = model.readAnswer(instance, raw.answer);
    if (answer === null) return null;
    const evaluation = model.evaluate(instance, answer);
    if (!evaluation.complete || !evaluation.valid || evaluation.value === null || evaluation.value !== raw.value) {
      return null;
    }
    const { steps, stepLimit, elapsedMs, limitedByTime, version } = raw.engine;
    if (
      typeof steps !== 'number' ||
      typeof stepLimit !== 'number' ||
      typeof elapsedMs !== 'number' ||
      typeof limitedByTime !== 'boolean' ||
      typeof version !== 'string'
    ) {
      return null;
    }
    const frames: ParFrame<Answer>[] = [];
    for (const item of raw.frames) {
      if (!isRecord(item) || typeof item.step !== 'number' || typeof item.elapsedMs !== 'number') return null;
      const frameAnswer = model.readAnswer(instance, item.answer);
      if (frameAnswer === null) return null;
      const frame = model.evaluate(instance, frameAnswer);
      const value = frame.complete && frame.valid ? frame.value : null;
      frames.push({ step: item.step, elapsedMs: item.elapsedMs, value, answer: frameAnswer });
    }
    return { value: evaluation.value, answer, frames, engine: { steps, stepLimit, elapsedMs, limitedByTime, version } };
  }

  function cachedPar(stepLimit: number): Par<Answer> | null {
    return readPar(getStamped(deps.store.read().pars, parKey(model.id, key, engineVersion, stepLimit)));
  }

  /**
   * Solves the board from seed 0 with a step limit. Resolves with the par, or with null when the play was
   * disposed meanwhile; rejects with a ParError.
   */
  function solve(
    stepLimit: number,
    timeLimitMs: number,
    onBest?: (value: number | null, step: number, elapsedMs: number) => void
  ): Promise<Par<Answer> | null> {
    let handle: SolveHandle<SolutionOf<M>>;
    try {
      handle = deps.engine().solve(
        model.module,
        model.toProblem(instance),
        { timeLimitMs, stepLimit, seed: 0 },
        onBest &&
          ((event) => {
            if (disposed) return;
            const frame = model.evaluate(instance, model.fromSolution(instance, event.solution));
            onBest(frame.complete && frame.valid ? frame.value : null, event.step, event.elapsedMs);
          })
      );
    } catch (problem) {
      return Promise.reject(new ParError('unavailable', problem instanceof Error ? problem.message : String(problem)));
    }
    solves.add(handle);
    return new Promise<Par<Answer> | null>((resolve, reject) => {
      // A worker that never answers (a download that hangs) must not leave the page waiting for ever.
      const silence = setTimeout(() => {
        handle.cancel();
        reject(new ParError('unavailable', 'The engine did not answer in time.'));
      }, timeLimitMs + SILENCE_MS);
      handle.result.then(
        (result) => {
          clearTimeout(silence);
          solves.delete(handle);
          if (disposed || result.cancelled) return resolve(null);
          try {
            const par = toPar(result, stepLimit);
            if (par.engine.version === engineVersion) {
              const at = deps.now();
              deps.store.update((data) =>
                putStamped(data.pars, parKey(model.id, key, engineVersion, stepLimit), par, at)
              );
            }
            resolve(par);
          } catch (problem) {
            reject(problem);
          }
        },
        (problem: unknown) => {
          clearTimeout(silence);
          solves.delete(handle);
          reject(new ParError('unavailable', problem instanceof Error ? problem.message : String(problem)));
        }
      );
    });
  }

  function failure(problem: unknown): ParFailure {
    deps.report?.(problem);
    return problem instanceof ParError ? problem.reason : 'unavailable';
  }

  // The engine starts on the board at once; the player never waits for it.
  const known = cachedPar(level.parSteps);
  if (known) {
    // Through dispatch: a stored attempt that already ties this par is finished here, and filed.
    dispatch({ type: 'par', par: known, at: deps.now() });
  } else {
    solve(level.parSteps, deps.parTimeLimitMs ?? PAR_TIME_LIMIT_MS).then(
      (par) => {
        if (par && !disposed) dispatch({ type: 'par', par, at: deps.now() });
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
      dispatch({ type: 'rematchStart', stepLimit });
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
      for (const handle of solves) handle.cancel();
      solves.clear();
      if (state.clock.started && state.phase !== 'done') dirty = true;
      save();
      listeners.clear();
    },
  };
}
