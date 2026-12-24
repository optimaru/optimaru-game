// The contract between the site and the optimaru engine compiled to WebAssembly (public/engine/, built by
// engine/build.mjs from the wrappers in engine/src/).
//
// One engine module per optimaru use case. A module solves one problem at a time, synchronously, so the site
// always calls it from a Web Worker (src/lib/engine/client.ts); the tests call the same module in-process
// under Node (src/lib/engine/node.ts). Both implement `Engine` below.
//
// Every number that crosses this boundary is an integer that a double holds exactly. A problem carries its own
// cost data (distance matrices, weights, values) as the game computed them, so the engine optimizes exactly
// the number the game shows, and a game's own `evaluate` and the engine's score of the same answer agree.
// That agreement is tested per game.

/** The engine's score levels. Higher is better; 0 is the best a penalty level can be. */
export interface EngineScore {
  /** Broken rules, as a penalty (0 = feasible). */
  hard: number;
  /** Used by routing and the job shop only (visits left out; project delay). 0 elsewhere. */
  medium: number;
  /** The objective: a cost counts negative, a reward positive. */
  soft: number;
}

export interface SolveOptions<Solution> {
  /**
   * Wall-clock budget in milliseconds. 0 runs the construction only (or returns `start` unchanged).
   * Without a step limit the budget covers the construction too, and may cut it short on a large problem (routing
   * then leaves out the customers it did not get to). With a step limit the construction is always finished,
   * however long it takes, and the budget is looked at between the steps.
   */
  timeLimitMs: number;
  /**
   * Stop after this many search steps; 0 or absent means no step limit. With a step limit and a time limit
   * that does not bind, the same problem and seed give the same answer in every browser and under Node.
   * Either way a solve ends by itself when there is nothing left to search for.
   */
  stepLimit?: number;
  /** Seed of the engine's random stream (default 0). */
  seed?: number;
  /** An answer to start the search from (the player's, usually). */
  start?: Solution;
}

/** How far a running solve is. */
export interface SolveProgress {
  /** Search steps done so far. */
  steps: number;
  /** Milliseconds since the solve began, measured inside the engine. */
  elapsedMs: number;
}

/** A new best answer found during a solve. The first one (step 0) is the construction's. */
export interface BestEvent<Solution> {
  step: number;
  /** Milliseconds since the solve began, measured inside the engine. */
  elapsedMs: number;
  score: EngineScore;
  solution: Solution;
}

export interface SolveResult<Solution> {
  solution: Solution;
  score: EngineScore;
  /** Every new best in order; the last entry is the result. */
  bests: BestEvent<Solution>[];
  /** Search steps done. For a cancelled solve: as last reported, at most about a tenth of a second old. */
  steps: number;
  /** Milliseconds spent inside the engine's solve call. For a cancelled solve: as last reported, like `steps`. */
  elapsedMs: number;
  /** True when the solve was cancelled; `solution` is then the best found until that moment. */
  cancelled: boolean;
  /**
   * True when the answer does not depend on how fast the device is: the solve had a step limit and was not
   * ended by the time limit or by `cancel()`, or it was asked for the construction only (time limit 0).
   * The engine always says; only a stand-in for it in a test may leave it out.
   */
  reproducible?: boolean;
  /** The optimaru release the module was built from, e.g. "0.20.0". */
  engineVersion: string;
}

export interface SolveHandle<Solution> {
  /**
   * Resolves when the solve ends, also after `cancel()` (with `cancelled: true` and the best so far). Rejects
   * with an `EngineError` when the engine refuses the problem, when the module cannot be loaded, and when
   * `cancel()` came before the engine had any answer (`EngineErrorReason`). An exception thrown by `onBest` or
   * `onProgress` ends the solve too, and the promise rejects with it.
   */
  result: Promise<SolveResult<Solution>>;
  /** Stops the solve now. Safe to call more than once and after the solve has ended. */
  cancel(): void;
}

/**
 * Why the engine gave no answer:
 * - `refused`: it cannot work with what it was given; the message names the field and says what it must be;
 * - `unavailable`: there is no engine to ask (the module could not be loaded, this browser cannot run it, or
 *   its worker died). The next call starts afresh, so trying again may help;
 * - `cancelled`: `cancel()` was called before there was a first answer.
 */
export type EngineErrorReason = 'refused' | 'unavailable' | 'cancelled';

export class EngineError extends Error {
  readonly reason: EngineErrorReason;

  constructor(message: string, reason: EngineErrorReason = 'refused') {
    super(message);
    this.name = 'EngineError';
    this.reason = reason;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Module: routing (optimaru use case: vehicle routing, CVRPTW)

/**
 * Node 0 is the depot, nodes 1..n are customers. Time and distance share one integer unit of the caller's
 * choice, and travel time equals travel distance. A vehicle that arrives before `ready` waits.
 *
 * The score: `hard` is minus the units loaded above the capacity, the late minutes of services that start after
 * `due` and the time units vehicles return after the depot closed; `medium` is minus the customers left out;
 * `soft` is minus the total distance, the fixed cost of the vehicles used and the price of lateness.
 */
export interface RoutingProblem {
  /** n + 1. */
  nodeCount: number;
  /** Row-major nodeCount x nodeCount non-negative integers: matrix[i * nodeCount + j] is the leg i -> j. */
  matrix: ArrayLike<number>;
  /** Per node; demand[0] is 0. */
  demand: ArrayLike<number>;
  /** Per node: earliest start of service. ready[0] is when vehicles leave the depot. */
  ready: ArrayLike<number>;
  /** Per node: latest start of service. due[0] is when the depot closes (0 = it never does). */
  due: ArrayLike<number>;
  /** Per node: service duration; service[0] is 0. */
  service: ArrayLike<number>;
  /** How many vehicles there are; a route per vehicle at most. */
  vehicles: number;
  /** The capacity of every vehicle. */
  capacity: number;
  /**
   * Soft cost of each vehicle that is used (default 0). A value above any possible total distance makes the
   * objective "fewest vehicles first, then distance".
   */
  vehicleFixedCost?: number;
  /**
   * Absent or 0: starting a service after `due`, or returning after the depot closes, is forbidden (hard).
   * Positive: both are allowed at a soft cost. A service that starts late costs this much per late minute,
   * where a minute is 60 time units and every started minute counts (the engine's rule). A late return costs
   * latePenaltyPerMinute / 60 per late time unit, so it must be a multiple of 60 when the depot closes
   * (due[0] > 0).
   */
  latePenaltyPerMinute?: number;
}

export interface RoutingSolution {
  /** One entry per vehicle (exactly `vehicles` entries; an unused vehicle has an empty route): customers in visit order. */
  routes: number[][];
  /** Customers in no route. */
  unassigned: number[];
}

// ---------------------------------------------------------------------------------------------------------
// Module: knapsack (optimaru use case: knapsack)

export interface KnapsackProblem {
  /** Positive integers. */
  weight: ArrayLike<number>;
  /** Non-negative integers. */
  value: ArrayLike<number>;
  capacity: number;
}

export interface KnapsackSolution {
  /** Per item: 1 = taken, 0 = left. */
  selected: number[];
}

// ---------------------------------------------------------------------------------------------------------
// Module: maxcut (optimaru use case: max-cut)

export interface MaxCutProblem {
  nodeCount: number;
  /** Flat triples (a, b, weight): undirected edges between nodes 0..nodeCount-1, weight a non-negative integer. */
  edges: ArrayLike<number>;
}

export interface MaxCutSolution {
  /** Per node: 0 or 1. Node 0 is always on side 0 in an engine answer (the mirror image is the same cut). */
  side: number[];
}

// ---------------------------------------------------------------------------------------------------------
// Module: loading (optimaru use case: container loading, used as a top-view floor)

export interface LoadingItem {
  /** Size along x and along y, in cells. */
  length: number;
  width: number;
  /** What the item is worth when loaded: an integer in 1..1,000,000. */
  value: number;
  /** Whether the item may be turned by 90 degrees. */
  rotatable: boolean;
}

export interface LoadingProblem {
  /** The floor: x runs 0..length, y runs 0..width. */
  length: number;
  width: number;
  items: LoadingItem[];
}

export interface LoadingPlacement {
  placed: boolean;
  /** The corner nearest the origin, and the size along x and y as placed (after a turn). 0 when not placed. */
  x: number;
  y: number;
  dx: number;
  dy: number;
}

export interface LoadingSolution {
  /** The loading order the engine decided (item indices): its only decision, from which positions follow. */
  order: number[];
  /** Per item, in item order. */
  placements: LoadingPlacement[];
}

// ---------------------------------------------------------------------------------------------------------
// Module: jobshop (optimaru use case: project job scheduling, used as a job shop)

export interface JobShopOperation {
  job: number;
  machine: number;
  /** Positive integer. */
  duration: number;
}

export interface JobShopProblem {
  machines: number;
  /** Job by job, each job's operations in the order they must run. */
  operations: JobShopOperation[];
}

export interface JobShopSolution {
  /** Per operation: its start time. */
  start: number[];
}

// ---------------------------------------------------------------------------------------------------------
// Module: qap (optimaru use case: quadratic assignment)

export interface QapProblem {
  /** Number of facilities, which is also the number of locations. */
  size: number;
  /** Row-major size x size non-negative integers: flow[i * size + j] between facilities i and j. */
  flow: ArrayLike<number>;
  /** Row-major size x size non-negative integers: distance[a * size + b] between locations a and b. */
  distance: ArrayLike<number>;
}

export interface QapSolution {
  /** Per facility: its location; a permutation of 0..size-1. */
  location: number[];
}

// ---------------------------------------------------------------------------------------------------------

export interface EngineModules {
  routing: { problem: RoutingProblem; solution: RoutingSolution };
  knapsack: { problem: KnapsackProblem; solution: KnapsackSolution };
  maxcut: { problem: MaxCutProblem; solution: MaxCutSolution };
  loading: { problem: LoadingProblem; solution: LoadingSolution };
  jobshop: { problem: JobShopProblem; solution: JobShopSolution };
  qap: { problem: QapProblem; solution: QapSolution };
}

export type EngineModuleId = keyof EngineModules;
export type ProblemOf<M extends EngineModuleId> = EngineModules[M]['problem'];
export type SolutionOf<M extends EngineModuleId> = EngineModules[M]['solution'];

/** The optimaru use case behind each module, as its docs slug. */
export const moduleUseCase: Record<EngineModuleId, string> = {
  routing: 'vehicle-routing',
  knapsack: 'knapsack',
  maxcut: 'max-cut',
  loading: 'container-loading',
  jobshop: 'project-job-scheduling',
  qap: 'quadratic-assignment',
};

/**
 * A module's sample: the default export of src/lib/engine/samples/<module>.ts. The page /engine-check/ solves
 * every sample in the browser and the end-to-end test compares each answer with the one Node gives, so the
 * options carry a step limit, and a time limit far above what the solve takes.
 */
export interface EngineSample<M extends EngineModuleId> {
  problem: ProblemOf<M>;
  options: SolveOptions<SolutionOf<M>> & { stepLimit: number };
}

export interface Engine {
  /** Downloads and compiles a module ahead of the first solve. Resolves when it is ready to solve. */
  preload(module: EngineModuleId): Promise<void>;

  /**
   * Starts a solve. While it runs, `onBest` is called for every new best, and `onProgress` about ten times a
   * second, so that a page can show a long solve at work. Neither is called again once `result` has settled or
   * `cancel()` was called. The construction, which comes before the first step, reports nothing until it is
   * done: on a problem of a thousand customers that takes seconds.
   */
  solve<M extends EngineModuleId>(
    module: M,
    problem: ProblemOf<M>,
    options: SolveOptions<SolutionOf<M>>,
    onBest?: (event: BestEvent<SolutionOf<M>>) => void,
    onProgress?: (progress: SolveProgress) => void
  ): SolveHandle<SolutionOf<M>>;

  /**
   * The engine's own score of a given answer, without a search. Rejects with an `EngineError` for an answer
   * the engine cannot represent (a customer visited twice, a start before a predecessor ends, ...).
   * The loading module scores a loading order, not free positions: it reads `solution.order` only.
   */
  score<M extends EngineModuleId>(module: M, problem: ProblemOf<M>, solution: SolutionOf<M>): Promise<EngineScore>;
}
