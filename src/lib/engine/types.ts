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
  /** An answer to start the search from (the player's, usually). It holds what the problem has `fixed`, or it is refused. */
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
 * `soft` is minus the total distance, the fixed cost of the vehicles used and the price of lateness. Two fields
 * move the lateness to another level: `latePenaltyPerMinute` to soft, `lateUnitsPerLeftOut` to medium.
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
  /**
   * For finding a plan that keeps every rule with few vehicles: a search that may be late on its way gets there
   * sooner. Absent or 0: a customer left out counts 1 on the medium level, and lateness is as above. Positive (at
   * most 1,000,000): lateness is counted on the medium level too, 1 per time unit that a service starts after `due`
   * or a vehicle returns after the depot closed, and a customer left out counts there as this many late time units.
   * The solve ends at its first plan with nobody late and nobody left out, whatever its distance. An answer keeps
   * every rule exactly when `hard` and `medium` are both 0; any other is work in progress and no answer to show.
   * Not together with `latePenaltyPerMinute`.
   */
  lateUnitsPerLeftOut?: number;
  /**
   * How the engine spends its steps; what a plan scores is the same. 'default': the engine's own settings.
   * 'distance': for shortening a plan whose number of vehicles is settled: three times the iterated local search,
   * neighbours by travel time and window, and none of the moves that empty a route or break a rule to repair it.
   */
  search?: 'default' | 'distance';
  /**
   * What is decided already and stays: per vehicle (exactly `vehicles` entries) the customers it has been given, in visit
   * order. Its route begins with exactly these, and the engine decides what comes after them, on this vehicle and on the
   * others. Answers and scores are still those of the whole board: the legs, the load and the fixed cost of the fixed part
   * count, and so does the way home of a vehicle that is given nothing more. A customer who can no longer be served in time
   * is left out, as ever (`medium`). A fixed part has to keep the rules by itself, straight home from its last customer
   * included; one that is overloaded or, unless `latePenaltyPerMinute` prices it, late is refused. Empty lists fix nothing:
   * the solve is then the one without this field, step by step.
   */
  fixed?: readonly ArrayLike<number>[];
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
  /**
   * What is decided already and stays, per item: 1 = it is in the bag, 0 = it is left, -1 = open: the engine decides.
   * Answers and scores are those of the whole board. Items that are in the bag and weigh more than `capacity` together
   * are refused. -1 everywhere fixes nothing: the solve is then the one without this field, step by step.
   */
  fixed?: ArrayLike<number>;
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
  /**
   * What is decided already and stays, per node: the side it is on, 0 or 1, or -1 = open: the engine decides. Answers and
   * scores are those of the whole graph. Every node may be anywhere, so there is nothing to refuse but numbers that are
   * none of the three. -1 everywhere fixes nothing: the solve is then the one without this field, step by step.
   */
  fixed?: ArrayLike<number>;
}

export interface MaxCutSolution {
  /**
   * Per node: 0 or 1. The mirror image is the same cut. Of the two, an engine answer is the one with node 0 on side 0
   * or, when nodes are `fixed`, the one with those where they are.
   */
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
  /**
   * What is decided already and stays, per item: its placement, one that is not `placed` (all zeros) for an item that stays
   * out for good, or null = open: the engine decides. The floor is then filled around them, by a model of the wrapper's own,
   * and an answer is a floor plan: `score()` and `start` read the placements as well as the order. Fixed items that overlap,
   * stick out or have another size are refused. All null is the same as no `fixed`.
   */
  fixed?: readonly (LoadingPlacement | null)[];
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
  /**
   * What is decided already and stays, per operation: its start, or -1 = open: the engine decides. The fixed operations of a
   * job are its first ones. A machine does its fixed operations first: an open one begins after the last fixed one there has
   * ended, also where it would fit into a gap before it. Answers and scores are those of the whole shop. A fixed part that
   * no plan can hold is refused: an operation that begins before the previous one of its job has ended, or two at a time
   * on one machine. -1 everywhere fixes nothing: the solve is then the one without this field, step by step.
   */
  fixed?: ArrayLike<number>;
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
  /**
   * What is decided already and stays, per facility: its location, or -1 = open: the engine decides, among the locations
   * that are left. Answers and scores are those of the whole board. Two facilities at one location are refused. -1
   * everywhere fixes nothing: the solve is then the one without this field, step by step.
   */
  fixed?: ArrayLike<number>;
}

export interface QapSolution {
  /** Per facility: its location; a permutation of 0..size-1. */
  location: number[];
}

// ---------------------------------------------------------------------------------------------------------
// Module: works (the engine's generic solver with the constraints and moves of engine/src/works.cpp)

/** An order: so much of one colour for one region. */
export interface WorksOrder {
  /** 0..colours-1. */
  colour: number;
  /** 0..regions-1. */
  region: number;
  /**
   * The order's own price list, row-major days x days: cost[make * days + ship] is what it costs when it is made on
   * day `make` and driven out on day `ship`, an integer in 0..1,000,000, or -1 where that cannot be. Whoever states
   * the problem works the list out: nights in store, days late, a customer who is closed on a day, a day that is
   * settled already, a cost the plan is not to count are all numbers in it. At least one entry is not -1.
   */
  cost: ArrayLike<number>;
  /**
   * Kind 'orders' only. What it costs to leave the order out, an integer in 0..1,000,000. Absent: it has to be
   * served, and leaving it out counts on the medium level.
   */
  leftOutCost?: number;
  /** Kind 'orders' with `time` only, default 0: minutes on the line, and minutes at the customer's door. */
  makeMinutes?: number;
  dropMinutes?: number;
}

/** Working time. All minutes are integers in 0..100,000. */
export interface WorksTime {
  /** Per colour: what a run takes on top of its orders (the cleaning before it). */
  runMinutes: ArrayLike<number>;
  /** Per region: what a trip takes on top of its orders (the drive there and back). */
  tripMinutes: ArrayLike<number>;
  /** Per day: the line's regular minutes, for all its runs together. */
  lineMinutes: ArrayLike<number>;
  /** Per day: a truck's regular minutes, for each trip by itself. */
  truckMinutes: ArrayLike<number>;
  /** What a minute above the regular ones costs, 0..1,000,000. */
  lineOvertimeCost: number;
  truckOvertimeCost: number;
  /** The longest overtime there may be, a day on the line and a trip: every minute beyond it breaks a rule. */
  lineOvertimeMax: number;
  truckOvertimeMax: number;
}

/**
 * One week of a works that makes its goods on a line, a colour at a time, and drives them out by truck, a region at
 * a time. A run is one colour on one day, a trip is one region on one day, and an order needs a run of its colour and
 * a trip to its region.
 *
 * Kind 'calendars': the runs and the trips are what the engine decides, and each order takes the cheapest pair of a
 * run and a trip that are switched on. A run or a trip that no order takes costs all the same.
 *
 * Kind 'orders': what the engine decides is the two days of each order, or that it is left out; there is a run or a
 * trip wherever an order needs one. It knows working time (`time`), which makes orders compete for a day, so the
 * cheapest pair is no longer every order's own affair.
 *
 * The score: `hard` is minus the runs and trips above `runsPerDay` and `tripsPerDay`, and minus the minutes beyond
 * the longest overtime; `medium` is minus the orders without a way (calendars) or left out though they have no
 * `leftOutCost` (orders); `soft` is minus the whole cost: runs, trips, the orders' own prices, the price of those
 * left out and the overtime. Two plans with the same runs, trips and days have the same score.
 */
export interface WorksProblem {
  kind: 'calendars' | 'orders';
  /** 1..7. */
  days: number;
  /** 1..8 each. */
  colours: number;
  regions: number;
  /** Per colour: what a run costs. Per region: what a trip costs. Integers in 0..1,000,000. */
  runCost: ArrayLike<number>;
  tripCost: ArrayLike<number>;
  /** Per day: how many runs and how many trips there can be. 0 closes the day. */
  runsPerDay: ArrayLike<number>;
  tripsPerDay: ArrayLike<number>;
  /** 1..200 orders. */
  orders: readonly WorksOrder[];
  /** Kind 'orders' only. Absent: nothing takes time. */
  time?: WorksTime;
  /**
   * Kind 'calendars' only: a calendar that is settled as a whole, in the layout of WorksSolution. The engine then plans
   * the other one around it. At most one of the two.
   */
  fixedRuns?: ArrayLike<number>;
  fixedTrips?: ArrayLike<number>;
  /**
   * Kind 'calendars' only: decisions that stay, in the layout of WorksSolution. 1 means this switch is on and stays on, 0
   * that the engine decides. A switch that is kept costs its price whether an order uses it or not. One of the two or
   * both; not together with the fixed calendar of the same side. Nothing kept is the problem without the field, step by
   * step of the search.
   *
   * Refused: a fixed or a kept calendar with more switches on a day than there is room for, and a `start` or an answer to
   * score() that differs from the fixed calendar or lacks a switch that is kept. When the kept switches leave no week in
   * which every order has a way, the answer says so: its `medium` is below 0.
   */
  keptRuns?: ArrayLike<number>;
  keptTrips?: ArrayLike<number>;
}

export interface WorksSolution {
  /** Row-major colours x days: 1 where the colour is made on that day, else 0. */
  runs: number[];
  /** Row-major regions x days: 1 where a truck goes to the region on that day, else 0. */
  trips: number[];
  /**
   * Kind 'orders': per order the day it is made and the day it is driven out, -1 and -1 when it is left out. They
   * alone are the decisions: `runs` and `trips` follow from them, and an answer that is given to the engine (a
   * start, or one to score) need not have them right. Kind 'calendars': both lists are empty.
   */
  make: number[];
  ship: number[];
}

// ---------------------------------------------------------------------------------------------------------

export interface EngineModules {
  routing: { problem: RoutingProblem; solution: RoutingSolution };
  knapsack: { problem: KnapsackProblem; solution: KnapsackSolution };
  maxcut: { problem: MaxCutProblem; solution: MaxCutSolution };
  loading: { problem: LoadingProblem; solution: LoadingSolution };
  jobshop: { problem: JobShopProblem; solution: JobShopSolution };
  qap: { problem: QapProblem; solution: QapSolution };
  works: { problem: WorksProblem; solution: WorksSolution };
}

export type EngineModuleId = keyof EngineModules;
export type ProblemOf<M extends EngineModuleId> = EngineModules[M]['problem'];
export type SolutionOf<M extends EngineModuleId> = EngineModules[M]['solution'];

/** The optimaru use case behind each module, as its docs slug; null for a model of this site's own on the generic solver. */
export const moduleUseCase: Record<EngineModuleId, string | null> = {
  routing: 'vehicle-routing',
  knapsack: 'knapsack',
  maxcut: 'max-cut',
  loading: 'container-loading',
  jobshop: 'project-job-scheduling',
  qap: 'quadratic-assignment',
  works: null,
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
   * the engine cannot represent (a customer visited twice, a start before a predecessor ends, ...) and for one that does
   * not hold what the problem has `fixed`.
   * The loading module scores a loading order, not free positions: it reads `solution.order` only, unless items are `fixed`.
   */
  score<M extends EngineModuleId>(module: M, problem: ProblemOf<M>, solution: SolutionOf<M>): Promise<EngineScore>;
}
