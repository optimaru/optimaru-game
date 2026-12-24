// How the Lab runs the optimaru engine on a benchmark instance (types.ts is what the page sees of it;
// docs/lab-engine.md says why it is done this way and what was measured).
//
// "Fewest routes first, then distance" is two searches, one after the other:
//
//   routes    From a plan of R routes, take the routes with the fewest customers away and ask the engine for a plan
//             with that many vehicles less. While it searches, vehicles may be late (RoutingProblem.lateUnitsPerLeftOut),
//             and the solve ends at its first plan that keeps every rule. A plan of twenty routes or more gives up a
//             tenth of them at once; when that turns out to be too many, half of them come back, and so on down to
//             one route fewer. No try has more than a quarter of the time that is left: a search that is stuck is
//             better started again. It ends where the capacity allows no fewer routes, when nothing has turned up for
//             long, or with this phase's part of the budget.
//   distance  From the best plan, a shorter one with at most that many routes (RoutingProblem.search 'distance').
//
// Where distance alone counts, there is only the second search, with the vehicles the instance allows; the first one
// comes before it only when the plan to start from needs more vehicles than there are.
//
// There is an answer from the first moment on: the one that is given, or the baseline's, and right after it the plan of
// an insertion heuristic (insertion.ts), from which the searches start. Every plan goes through the Lab's own checker
// before anybody hears of it.
import type { BestEvent, Engine, RoutingProblem, RoutingSolution, SolveHandle } from '../../lib/engine/types.ts';
import type { SolveOptions, SolveResult } from '../../lib/engine/types.ts';
import { EngineError } from '../../lib/engine/types.ts';
import { baseline } from '../baseline.ts';
import type { CheckResult } from '../check.ts';
import { check } from '../check.ts';
import type { EngineInput } from '../engine.ts';
import { toEngineProblem, toEngineSolution } from '../engine.ts';
import type { Instance } from '../instance.ts';
import type { Problem } from '../problem.ts';
import { rulesById } from '../rules.ts';
import { insertion } from './insertion.ts';
import type { DriveAnswer, DriveEngine, DriveEvents, DriveOutcome, DrivePhase, DriveRequest } from './types.ts';

/** What a run needs from around it: the page's engine and clock (index.ts), or a test's. */
export interface DriveEnvironment {
  engine(): Engine;
  /** Milliseconds, only ever growing. */
  now(): number;
}

// The settings below were chosen by measurement; docs/lab-engine.md says what each rests on. None was tried on the
// control group, the instances whose results are published against one plain solve.

/** The part of the budget within which the number of routes may still come down. */
const ROUTES_SHARE = 0.6;
/** Nor does the search for fewer routes go on when it has found nothing for this part of the budget. */
const STUCK_SHARE = 0.4;
/** While looking for a plan with fewer routes: as many late time units weigh as much as one customer left out. */
const LATE_UNITS_PER_LEFT_OUT = 600;
/** The part of the routes that a step down takes away, at least one of them. Halved whenever it was too much. */
const LEAP = 0.1;
/** The most that one try at fewer routes may take, of the time left for them, and the least, of the whole budget. */
const PATIENCE = 0.25;
const LEAST_PATIENCE = 0.03;
/** The most tries at one number of routes: an engine that gives up by itself is not asked forever. */
const MOST_TRIES = 100;

/** How often the page hears of the progress, at least, while the engine is silent. */
const PROGRESS_EVERY_MS = 100;
/** How long the first plan may keep the page's thread busy at a time. */
const SLICE_MS = 8;
/** The engine takes a time limit of at most this. */
const MAX_TIME_LIMIT_MS = 2_147_483_647;

type Plan = readonly (readonly number[])[];
type Limits = Pick<SolveOptions<RoutingSolution>, 'timeLimitMs' | 'stepLimit'>;
type Solved = SolveResult<RoutingSolution>;

/** Nobody late, nobody left out, no vehicle overloaded: in both ways of counting lateness. */
const keepsTheRules = ({ score }: Pick<Solved, 'score'>): boolean => score.hard === 0 && score.medium === 0;

const visited = (routes: Plan): number[][] => routes.filter((route) => route.length > 0).map((route) => [...route]);

/** Lets the page do its own things for a moment. In a tab that nobody looks at, a timer would take a second for that. */
const pause = (): Promise<void> =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

/** The numbers of the instance file, as the checker reads them, taken back from a problem. */
function instanceOf(problem: Problem): Instance {
  const inFile = (units: number): number => units / problem.unit;
  const { name, n, x, y, demand, capacity, vehicles } = problem;
  const due = problem.due.map(inFile);
  return {
    name,
    set: null,
    format: 'vrplib',
    n,
    x,
    y,
    demand,
    ready: problem.ready.map(inFile),
    due,
    service: problem.service.map(inFile),
    capacity,
    vehicles,
    horizon: due[0],
    comment: '',
    fingerprint: '',
    warnings: [],
  };
}

/** The plan without `count` of its routes: those with the fewest customers, after the first `spared` of these. */
function withoutSmallest(routes: Plan, count: number, spared = 0): Plan {
  const bySize = [...routes.keys()].sort((a, b) => routes[a].length - routes[b].length || a - b);
  const gone = new Set(bySize.slice(spared, spared + count));
  return routes.filter((_, k) => !gone.has(k));
}

/** The number of routes that ends the search for fewer. */
function goalOf(problem: Problem): number {
  if (problem.objective === 'distance') return problem.vehicles ?? Infinity;
  let demand = 0;
  for (let customer = 1; customer <= problem.n; customer++) demand += problem.demand[customer];
  return Math.max(1, demand === 0 ? 1 : Math.ceil(demand / problem.capacity));
}

/** The engine's problem for a fleet of this size: no cost but the distance. */
function withFleet(problem: Problem, vehicles: number): EngineInput {
  return toEngineProblem({ ...problem, objective: 'distance', vehicles });
}

export function createDrive(environment: DriveEnvironment): DriveEngine {
  return (request, events = {}) => {
    const run = new Run(environment, request, events);
    return { result: run.result, stop: () => run.stop() };
  };
}

class Run {
  readonly result: Promise<DriveOutcome>;
  readonly #resolve: (outcome: DriveOutcome) => void;
  readonly #environment: DriveEnvironment;
  readonly #request: DriveRequest;
  readonly #events: DriveEvents;
  readonly #check: (routes: Plan) => CheckResult;

  #over = false;
  #phase: DrivePhase = 'loading';
  #aim: number | null = null;
  #best: DriveAnswer | null = null;
  #startRefused = false;
  /** When loading ended. */
  #began: number | null = null;
  /** The solve that is running; there is never more than one. */
  #solve: SolveHandle<RoutingSolution> | null = null;
  /** The steps of the solves that are over, and of the one that is running. */
  #stepsBefore = 0;
  #stepsNow = 0;
  /** When the last plan with fewer routes was found. */
  #foundAt = { ms: 0, steps: 0 };
  /** Each solve takes the next seed. */
  #seed: number;
  /** Whether the engine can count lateness on this instance: its numbers may be too large for that. */
  #countsLateness = true;
  #toldAt = 0;
  #heartbeat: ReturnType<typeof setInterval> | undefined;

  constructor(environment: DriveEnvironment, request: DriveRequest, events: DriveEvents) {
    this.#environment = environment;
    this.#request = request;
    this.#events = events;
    this.#seed = request.seed ?? 0;
    const { problem } = request;
    const instance = instanceOf(problem);
    const rules = rulesById(problem.rules);
    this.#check = (routes) => check(instance, rules, routes, { matrix: problem.matrix });
    let resolve: (outcome: DriveOutcome) => void;
    this.result = new Promise((done) => (resolve = done));
    this.#resolve = resolve!;
    this.#go().then(
      () => this.#end('finished'),
      (error: unknown) => this.#end('error', error)
    );
  }

  stop(): void {
    this.#end('stopped');
  }

  /** Ends the run, once. Whatever still runs is stopped, and whatever it says is not passed on. */
  #end(status: DriveOutcome['status'], error?: unknown): void {
    if (this.#over) return;
    this.#over = true;
    clearInterval(this.#heartbeat);
    this.#solve?.cancel();
    this.#resolve({
      status,
      answer: this.#best,
      steps: this.#stepsBefore + this.#stepsNow,
      elapsedMs: this.#elapsed(),
      ...(this.#startRefused ? { startRefused: true } : {}),
      ...(status === 'error' ? { error: error instanceof Error ? error : new Error(String(error)) } : {}),
    });
  }

  async #go(): Promise<void> {
    await null; // the caller has the handle before it hears anything
    if (this.#over) return;
    const { problem, start } = this.#request;
    this.#enter('loading');
    toEngineProblem({ ...problem, objective: 'distance' }); // refuses an instance beyond the engine's range
    await this.#environment.engine().preload('routing');
    if (this.#over) return;

    this.#began = this.#environment.now();
    this.#heartbeat = setInterval(() => this.#beat(), PROGRESS_EVERY_MS);
    this.#enter('start');
    const given = start === undefined ? null : visited(start);
    this.#startRefused = given !== null && !this.#check(given).feasible;
    if (given !== null && !this.#startRefused) this.#offer(given);
    const plan = this.#best?.routes ?? (await this.#firstPlan());
    if (plan === null) return;

    await this.#findFewerRoutes(plan);
    await this.#findShorter();
  }

  /**
   * The plan to start from when none is given: the better one of the baseline's, which is there at once, and the
   * insertion heuristic's. With too few vehicles for both it is no answer yet. Null when there is nothing to search for.
   */
  async #firstPlan(): Promise<Plan | null> {
    const { problem } = this.#request;
    const simple = baseline(problem);
    // The baseline breaks a rule only for a customer whom not even a vehicle of their own can serve, and no plan does
    // better there. Too many routes for the fleet are no such case.
    if (this.#check(simple).violations.some(({ code }) => code !== 'fleet-exceeded')) return null;
    this.#offerWithinFleet(simple);
    const pull = problem.objective === 'distance' ? 1 : 2;
    const inserted = await this.#inSlices(insertion(problem, pull));
    if (this.#over) return null;
    if (inserted !== null) this.#offerWithinFleet(inserted);
    return this.#best?.routes ?? (inserted !== null && inserted.length < simple.length ? inserted : simple);
  }

  /**
   * Does a job of the page's own a slice at a time, so that the page stays alive. Null when it is not done after half
   * of the budget (thousands of customers and a second), or when the run ended before it.
   */
  async #inSlices<T>(job: Generator<undefined, T>): Promise<T | null> {
    let since = this.#environment.now();
    for (;;) {
      const { done, value } = job.next();
      if (done) return value;
      if (this.#environment.now() - since < SLICE_MS) continue;
      await pause();
      if (this.#over || this.#elapsed() > this.#request.timeLimitMs / 2) return null;
      since = this.#environment.now();
    }
  }

  // -------------------------------------------------------------------------------------------------------
  // The two searches

  /** From a plan that keeps every rule (but may need too many vehicles) to one with fewer routes, and on from there. */
  async #findFewerRoutes(first: Plan): Promise<void> {
    const { problem } = this.#request;
    const goal = goalOf(problem);
    let plan = first;
    let leap = LEAP;
    while (plan.length > goal) {
      let fewer = Math.min(plan.length - goal, Math.max(1, Math.floor(plan.length * leap)));
      let start = withoutSmallest(plan, fewer);
      for (let tries = 1; ; tries++) {
        const limits = this.#limitsOfTry();
        if (this.#over || limits === null || tries > MOST_TRIES) return;
        this.#enter('routes', plan.length - fewer);
        const result = await this.#askForPlan(plan.length - fewer, start, limits);
        if (result === null) return;
        if (keepsTheRules(result)) {
          const found = visited(result.solution.routes);
          this.#offerWithinFleet(found);
          plan = found;
          this.#foundAt = { ms: this.#elapsed(), steps: this.#stepsBefore };
          break;
        }
        if (fewer > 1) {
          // Too few vehicles for now. Half of them come back, and the search goes on from where it stood.
          fewer = Math.floor(fewer / 2);
          leap /= 2;
          start = result.solution.routes;
          tries = 0;
        } else {
          // Again, in turn from where the search stood and from the best plan without another one of its routes.
          const other = Math.floor(tries / 2) % plan.length;
          start = tries % 2 === 1 ? result.solution.routes : withoutSmallest(plan, 1, other);
        }
      }
    }
  }

  /** One try at a plan for so many vehicles. It ends at the first one that keeps every rule. */
  async #askForPlan(vehicles: number, routes: Plan, limits: Limits): Promise<Solved | null> {
    const input = withFleet(this.#request.problem, vehicles);
    const start = toEngineSolution(input, routes);
    if (this.#countsLateness) {
      try {
        return await this.#ask({ ...input.problem, lateUnitsPerLeftOut: LATE_UNITS_PER_LEFT_OUT }, start, limits);
      } catch (error) {
        if (!(error instanceof EngineError && error.reason === 'refused')) throw error;
        this.#countsLateness = false;
      }
    }
    // Distances of hundreds of thousands: every plan on the way is on time, and customers wait until they fit in.
    return this.#ask(input.problem, start, limits, (event) => {
      if (keepsTheRules(event)) this.#solve?.cancel();
    });
  }

  /** From the best plan to a shorter one that needs no more vehicles. */
  async #findShorter(): Promise<void> {
    const limits = this.#limits((budget, used) => budget - used);
    if (this.#over || limits === null) return;
    this.#enter('distance');
    const { problem } = this.#request;
    const routes = this.#best?.routes ?? null;
    const input =
      problem.objective === 'routes-then-distance' && routes !== null
        ? withFleet(problem, routes.length)
        : this.#wholeFleet(routes?.length ?? 0);
    const start = routes === null ? undefined : toEngineSolution(input, routes);
    await this.#ask({ ...input.problem, search: 'distance' }, start, limits, (event) => {
      if (keepsTheRules(event)) this.#offer(visited(event.solution.routes));
    });
  }

  /** Every vehicle the instance has; where it states no number, more than enough, and `atLeast` this many. */
  #wholeFleet(atLeast: number): EngineInput {
    const problem: Problem = { ...this.#request.problem, objective: 'distance' };
    const input = toEngineProblem(problem);
    return input.vehicles >= atLeast ? input : toEngineProblem(problem, { vehicles: atLeast });
  }

  /** One solve, from its start to its end. Null when the run ended before it. */
  async #ask(
    problem: RoutingProblem,
    start: RoutingSolution | undefined,
    limits: Limits,
    onBest?: (event: BestEvent<RoutingSolution>) => void
  ): Promise<Solved | null> {
    if (this.#over) return null;
    const options = { ...limits, seed: this.#seed, ...(start === undefined ? {} : { start }) };
    this.#seed += 1;
    this.#solve = this.#environment.engine().solve(
      'routing',
      problem,
      options,
      (event) => {
        if (this.#over) return;
        this.#stepsNow = event.step;
        onBest?.(event);
      },
      ({ steps }) => {
        if (this.#over) return;
        this.#stepsNow = steps;
        this.#tell();
      }
    );
    const result = await this.#solve.result;
    if (this.#over) return null;
    this.#solve = null;
    this.#stepsBefore += result.steps;
    this.#stepsNow = 0;
    return result;
  }

  /** What the next try at fewer routes may take. Null when it is time to go on to the distance. */
  #limitsOfTry(): Limits | null {
    return this.#limits((budget, used, foundAt) => {
      // Without any answer yet, nothing is worth more time than this.
      const end = this.#best === null ? budget : Math.min(ROUTES_SHARE * budget, foundAt + STUCK_SHARE * budget);
      return Math.min(end - used, Math.max(PATIENCE * (end - used), LEAST_PATIENCE * budget));
    });
  }

  /** The limits of the next solve: `cut` says what it may take of the time, and of the steps where they are limited. */
  #limits(cut: (budget: number, used: number, foundAt: number) => number): Limits | null {
    const { timeLimitMs, stepLimit } = this.#request;
    const time = Math.floor(cut(timeLimitMs, this.#elapsed(), this.#foundAt.ms));
    if (time <= 0) return null;
    const limits: Limits = { timeLimitMs: Math.min(time, MAX_TIME_LIMIT_MS) };
    if (stepLimit === undefined) return limits;
    const steps = Math.floor(cut(stepLimit, this.#stepsBefore, this.#foundAt.steps));
    return steps <= 0 ? null : { ...limits, stepLimit: steps };
  }

  // -------------------------------------------------------------------------------------------------------
  // What the page hears

  /** On the way down to a limited fleet, a plan with too many routes is no answer yet. */
  #offerWithinFleet(routes: number[][]): void {
    if (routes.length <= (this.#request.problem.vehicles ?? Infinity)) this.#offer(routes);
  }

  /** Hands a plan over when it is better than the best so far. The checker has the last word on what a plan is worth. */
  #offer(routes: number[][]): void {
    const checked = this.#check(routes);
    if (!checked.feasible) throw new Error('The checker refuses a plan that should keep every rule.');
    const { distance } = checked;
    const best = this.#best;
    const { compare } = rulesById(this.#request.problem.rules);
    if (best !== null && compare(checked, { routes: best.routes.length, distance: best.distance }) >= 0) return;
    this.#best = { routes, distance, elapsedMs: this.#elapsed(), phase: this.#phase };
    // A copy: the run goes on from this plan, whatever the page does with it.
    this.#events.onAnswer?.({ ...this.#best, routes: visited(routes) });
  }

  #enter(phase: DrivePhase, aim: number | null = null): void {
    this.#phase = phase;
    this.#aim = aim;
    this.#tell();
  }

  #tell(): void {
    this.#toldAt = this.#environment.now();
    this.#events.onProgress?.({
      phase: this.#phase,
      steps: this.#stepsBefore + this.#stepsNow,
      elapsedMs: this.#elapsed(),
      aim: this.#aim,
    });
  }

  /** The engine is silent while a solve gets ready, which takes a tenth of a second for a thousand customers. */
  #beat(): void {
    if (this.#environment.now() - this.#toldAt < PROGRESS_EVERY_MS) return;
    try {
      this.#tell();
    } catch (error) {
      this.#end('error', error);
    }
  }

  #elapsed(): number {
    return this.#began === null ? 0 : this.#environment.now() - this.#began;
  }
}
