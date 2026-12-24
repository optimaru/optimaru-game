// The contract between the Lab page and the way the Lab runs the optimaru engine (src/lab/drive/). One solve of the
// engine is not the best use of a minute on every benchmark set: where fewer routes come first, it pays to look for a
// plan with one route fewer until none turns up, and to shorten the plan afterwards. The page asks for an answer within
// a time and hears of every better one; how the time is spent is decided here and nowhere else.
import type { Problem } from '../problem.ts';

export type DrivePhase =
  /** The engine module is being loaded. */
  | 'loading'
  /** The first answers: the one that was given, or the baseline's and then a better first plan where there is one. */
  | 'start'
  /** Looking for a plan with fewer routes. */
  | 'routes'
  /** Shortening the plan at the number of routes it has. */
  | 'distance';

export interface DriveRequest {
  problem: Problem;
  /** Wall-clock budget in milliseconds. Loading the module is not counted. */
  timeLimitMs: number;
  /**
   * Ends the run after this many search steps of the engine, all its solves together; absent means no step limit. With a
   * time limit that does not bind, the same request then gives the same answers on every device: this is for tests.
   */
  stepLimit?: number;
  /** Seed of the engine's random stream (default 0). */
  seed?: number;
  /**
   * An answer to improve instead of starting from a first plan of our own: another run's, or a solution file the visitor
   * dropped (a published best-known one, say). It must be complete; one that breaks a rule is not used, and the outcome says so.
   */
  start?: readonly (readonly number[])[];
}

export interface DriveAnswer {
  /** Customers in visit order, one list per route, no empty route. */
  routes: number[][];
  /** The total distance, in the unit of the set's rules, as the Lab's checker counts it. */
  distance: number;
  /** Milliseconds since the run began, loading not counted. */
  elapsedMs: number;
  phase: DrivePhase;
}

export interface DriveProgress {
  phase: DrivePhase;
  /** Search steps of the engine so far, over the whole run. */
  steps: number;
  elapsedMs: number;
  /** In the phase 'routes': the number of routes the engine is trying to get down to. Otherwise null. */
  aim: number | null;
}

export interface DriveEvents {
  /**
   * Every better answer by the set's own rules, the first one included. The Lab's checker has accepted each of them:
   * a plan that breaks a rule never gets here.
   */
  onAnswer?(answer: DriveAnswer): void;
  /** About ten times a second, and at every change of phase. */
  onProgress?(progress: DriveProgress): void;
}

export interface DriveOutcome {
  /** 'finished': the time is used up, or there was nothing left to search for. 'stopped': by `stop()`. */
  status: 'finished' | 'stopped' | 'error';
  /** The best answer of the run; null when there was none. An error after a first answer keeps it. */
  answer: DriveAnswer | null;
  steps: number;
  elapsedMs: number;
  /** The start that was given broke a rule and was left aside. */
  startRefused?: true;
  /** What went wrong: a LabError (the instance's numbers are out of the engine's range) or an EngineError. */
  error?: Error;
}

export interface DriveHandle {
  /** Resolves when the run has ended, in every case; never rejects. */
  result: Promise<DriveOutcome>;
  /** Stops the run now. Safe to call twice and after the end. */
  stop(): void;
}

/** What './index.ts' exports as `driveEngine`. */
export type DriveEngine = (request: DriveRequest, events?: DriveEvents) => DriveHandle;
