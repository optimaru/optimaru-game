// The jobshop module itself (public/engine/jobshop.*), run under Node and held against a recomputation and an
// exhaustive search that share nothing with it.
import { describe, expect, it } from 'vitest';
import type { Rng } from '../rng.ts';
import { createRng } from '../rng.ts';
import { fingerprint } from './check.ts';
import { createNodeEngine } from './node.ts';
import sample from './samples/jobshop.ts';
import type {
  BestEvent,
  EngineScore,
  JobShopOperation,
  JobShopProblem,
  JobShopSolution,
  SolveHandle,
  SolveResult,
} from './types.ts';
import { EngineError } from './types.ts';

const engine = createNodeEngine();

/** Far above what any solve here takes, also on a busy machine: only the step limit ends a search. */
const timeLimitMs = 60_000;

/** Jobs as rows of [machine, duration, machine, duration, ...]. */
function shop(machines: number, rows: readonly (readonly number[])[]): JobShopProblem {
  const operations: JobShopOperation[] = [];
  for (const [job, row] of rows.entries()) {
    for (let k = 0; k < row.length; k += 2) operations.push({ job, machine: row[k]!, duration: row[k + 1]! });
  }
  return { machines, operations };
}

/** The shop of the game: every job visits every machine once, in an order of its own. */
function classicShop(rng: Rng, jobs: number, machines: number): JobShopProblem {
  const visits = () => rng.shuffle(Array.from({ length: machines }, (_, machine) => machine));
  return shop(
    machines,
    Array.from({ length: jobs }, () => visits().flatMap((machine) => [machine, rng.int(1, 9)]))
  );
}

/** All the contract allows: jobs of any length, back at a machine they had, idle machines, any job numbers. */
function anyShop(rng: Rng): JobShopProblem {
  const machines = rng.int(1, 5);
  const visit = () => [rng.int(0, machines - 1), rng.int(1, 20)];
  const rows = Array.from({ length: rng.int(1, 6) }, () => Array.from({ length: rng.int(1, 6) }, visit).flat());
  const numbers = rng.shuffle(Array.from({ length: 10 }, (_, number) => number));
  const { operations } = shop(machines, rows);
  return { machines, operations: operations.map((operation) => ({ ...operation, job: numbers[operation.job]! })) };
}

/** When the operation before `k` in its job ends; 0 for the first of a job. */
function readyAt({ operations }: JobShopProblem, start: readonly number[], k: number): number {
  const previous = operations[k - 1];
  return previous?.job === operations[k]!.job ? start[k - 1]! + previous.duration : 0;
}

/** A plan that keeps every job's order and knows nothing of the machines. */
function anyPlan(rng: Rng, problem: JobShopProblem, longestWait: number): JobShopSolution {
  const start: number[] = [];
  for (const k of problem.operations.keys()) start.push(readyAt(problem, start, k) + rng.int(0, longestWait));
  return { start };
}

/**
 * The score of a plan, from intervals (the engine counts time unit by time unit). On each machine, by start:
 * what an operation shares with those before it lies between its own start and the latest of their ends.
 */
function scoreByHand({ machines, operations }: JobShopProblem, { start }: JobShopSolution): EngineScore {
  let doubleBooked = 0;
  let end = 0;
  for (let machine = 0; machine < machines; machine++) {
    const work = operations
      .map((operation, k) => ({ machine: operation.machine, from: start[k]!, to: start[k]! + operation.duration }))
      .filter((interval) => interval.machine === machine)
      .sort((a, b) => a.from - b.from);
    let busyUntil = 0;
    for (const { from, to } of work) {
      doubleBooked += Math.max(0, Math.min(to, busyUntil) - from);
      busyUntil = Math.max(busyUntil, to);
    }
    end = Math.max(end, busyUntil);
  }
  return { hard: 0 - doubleBooked, medium: 0, soft: 0 - end };
}

/**
 * The shortest plan there is, by going through every order in which the operations can be begun, each one as
 * soon as its job and its machine are free. One of these plans is a shortest one: push the operations of a
 * shortest plan as far to the left as they go, and take them by their starts. Two orders that have begun the same
 * operations and leave every job and machine free at the same times go on alike: the first is followed. An order
 * is given up when the work left in a job or on a machine cannot end before the best plan found so far does. What
 * is fixed has been begun already.
 */
function shortest({ machines, operations, fixed }: JobShopProblem): number {
  const jobs = [...new Set(operations.map((operation) => operation.job))].map((job) =>
    operations.filter((operation) => operation.job === job)
  );
  const work = (list: JobShopOperation[]) => list.reduce((sum, operation) => sum + operation.duration, 0);
  const next = jobs.map(() => 0);
  const jobFree = jobs.map(() => 0);
  const jobLeft = jobs.map(work);
  const machineFree = Array.from({ length: machines }, () => 0);
  const machineLeft = machineFree.map((_, m) => work(operations.filter((operation) => operation.machine === m)));
  const seen = new Set<string>();
  let best = Infinity;
  const begun = Array.from(fixed ?? []).flatMap((start, k) => (start === -1 ? [] : [{ start, ...operations[k]! }]));
  for (const { start, job, machine, duration } of begun) {
    const j = jobs.findIndex((list) => list[0]!.job === job);
    next[j]! += 1;
    jobFree[j] = start + duration;
    machineFree[machine] = Math.max(machineFree[machine]!, start + duration);
    jobLeft[j]! -= duration;
    machineLeft[machine]! -= duration;
  }
  const goOn = (left: number): void => {
    if (left === 0) best = Math.min(best, Math.max(...jobFree));
    if (jobFree.some((free, j) => free + jobLeft[j]! >= best)) return;
    if (machineFree.some((free, m) => machineLeft[m]! > 0 && free + machineLeft[m]! >= best)) return;
    const state = [next, jobFree, machineFree].join('|');
    if (seen.has(state)) return;
    seen.add(state);
    for (const [j, job] of jobs.entries()) {
      const operation = job[next[j]!];
      if (!operation) continue;
      const { machine, duration } = operation;
      const [jobWas, machineWas] = [jobFree[j]!, machineFree[machine]!];
      next[j]! += 1;
      jobFree[j] = machineFree[machine] = Math.max(jobWas, machineWas) + duration;
      jobLeft[j]! -= duration;
      machineLeft[machine]! -= duration;
      goOn(left - 1);
      next[j]! -= 1;
      jobFree[j] = jobWas;
      machineFree[machine] = machineWas;
      jobLeft[j]! += duration;
      machineLeft[machine]! += duration;
    }
  };
  goOn(operations.length - begun.length);
  return best;
}

/**
 * An unfinished plan: the first `count` turns of a random list, each as soon as its job and its machine are free, or up to
 * `longestWait` later. Per operation its start, -1 for those that have had no turn.
 */
function unfinished(rng: Rng, problem: JobShopProblem, count: number, longestWait: number): number[] {
  const { machines, operations } = problem;
  const start = operations.map(() => -1);
  const machineFree = Array.from({ length: machines }, () => 0);
  for (let turn = 0; turn < count; turn++) {
    const next = operations.flatMap(({ job }, k) => {
      const isFirst = operations[k - 1]?.job !== job;
      return start[k] === -1 && (isFirst || start[k - 1] !== -1) ? [k] : [];
    });
    const k = rng.pick(next);
    const { machine, duration } = operations[k]!;
    start[k] = Math.max(readyAt(problem, start, k), machineFree[machine]!) + rng.int(0, longestWait);
    machineFree[machine] = start[k]! + duration;
  }
  return start;
}

/** What must be the same on every run: everything but the times. */
function answerOf(result: SolveResult<JobShopSolution>) {
  const { solution, score, steps, cancelled, reproducible, engineVersion } = result;
  const bests = result.bests.map((best) => ({ step: best.step, score: best.score, solution: best.solution }));
  return { solution, score, steps, cancelled, reproducible, engineVersion, bests };
}

/** When the last fixed operation on a machine has ended. */
function freeFrom({ operations }: JobShopProblem, fixed: readonly number[], machine: number): number {
  return Math.max(
    0,
    ...operations.map((o, k) => (o.machine === machine && fixed[k] !== -1 ? fixed[k]! + o.duration : 0))
  );
}

/** One start per operation, whole numbers, and no operation before the previous one of its job has ended. */
function expectPlan(problem: JobShopProblem, { start }: JobShopSolution): void {
  expect(start).toHaveLength(problem.operations.length);
  for (const [k, time] of start.entries()) {
    expect(Number.isInteger(time)).toBe(true);
    expect(time).toBeGreaterThanOrEqual(readyAt(problem, start, k));
  }
}

function expectBestsToClimb(bests: readonly BestEvent<JobShopSolution>[], problem: JobShopProblem): void {
  expect(bests[0]?.step).toBe(0);
  for (const [k, best] of bests.entries()) {
    expectPlan(problem, best.solution);
    expect(best.score).toEqual(scoreByHand(problem, best.solution));
    if (k === 0) continue;
    const before = bests[k - 1]!;
    expect(best.step).toBeGreaterThan(before.step);
    expect(best.elapsedMs).toBeGreaterThanOrEqual(before.elapsedMs);
    const climbs = best.score.hard - before.score.hard || best.score.soft - before.score.soft;
    expect(climbs).toBeGreaterThan(0);
  }
}

// The 6 x 6 instance of Fisher and Thompson (1963), known as ft06. Its shortest plan takes 55.
const ft06 = shop(6, [
  [2, 1, 0, 3, 1, 6, 3, 7, 5, 3, 4, 6],
  [1, 8, 2, 5, 4, 10, 5, 10, 0, 10, 3, 4],
  [2, 5, 3, 4, 5, 8, 0, 9, 1, 1, 4, 7],
  [1, 5, 0, 5, 2, 5, 3, 3, 4, 8, 5, 9],
  [2, 9, 1, 3, 4, 5, 5, 4, 0, 3, 3, 1],
  [1, 3, 3, 3, 5, 9, 0, 10, 4, 4, 2, 1],
]);

describe('the jobshop module', () => {
  it('gives the same answer for the same seed and step limit, on a used and on a new instance', async () => {
    const problem = classicShop(createRng('jobshop/repeat'), 6, 5);
    const options = { timeLimitMs, stepLimit: 10_000, seed: 7 };
    const first = await engine.solve('jobshop', problem, options).result;
    const second = await engine.solve('jobshop', problem, options).result;
    const third = await createNodeEngine().solve('jobshop', problem, options).result;
    expect(first.steps).toBe(10_000);
    expect(first.reproducible).toBe(true);
    expect(answerOf(second)).toEqual(answerOf(first));
    expect(answerOf(third)).toEqual(answerOf(first));
    // The seed is what makes the difference.
    const other = await engine.solve('jobshop', problem, { ...options, seed: 8 }).result;
    expect(answerOf(other).bests).not.toEqual(answerOf(first).bests);
  });

  it('counts the time a machine is booked beyond once, and the latest end', async () => {
    const problem = shop(2, [[0, 3, 1, 2], [0, 4], [0, 1]]); // prettier-ignore
    const score = (...start: number[]) => engine.score('jobshop', problem, { start });
    // One operation after the other on machine 0.
    expect(await score(0, 3, 3, 7)).toEqual({ hard: 0, medium: 0, soft: -8 });
    // All three at once: 3 in the first unit of time (2 too many), 2 in the second and in the third.
    expect(await score(0, 3, 0, 0)).toEqual({ hard: -4, medium: 0, soft: -5 });
    // An end and a start at the same time do not collide, one unit less does.
    expect((await score(4, 7, 0, 7)).hard).toBe(0);
    expect((await score(3, 6, 0, 7)).hard).toBe(-1);
    // Waiting costs nothing but a later end, and the medium level stays 0 however late that is.
    expect(await score(0, 3, 500, 90_000)).toEqual({ hard: 0, medium: 0, soft: -90_001 });
  });

  it('scores any plan as this file does, whatever its machines are booked for', async () => {
    const rng = createRng('jobshop/score');
    const seen = { clean: 0, doubleBooked: 0 };
    for (let round = 0; round < 600; round++) {
      const problem = round % 2 === 0 ? anyShop(rng) : classicShop(rng, rng.int(3, 6), rng.int(3, 5));
      const plan = anyPlan(rng, problem, rng.pick([0, 3, 30, 300]));
      const score = await engine.score('jobshop', problem, plan);
      expect(score).toEqual(scoreByHand(problem, plan));
      seen[score.hard < 0 ? 'doubleBooked' : 'clean'] += 1;
    }
    expect(seen.clean).toBeGreaterThan(50);
    expect(seen.doubleBooked).toBeGreaterThan(300);
  });

  const sizes = [[2, 3, 8], [3, 3, 12], [4, 3, 12], [3, 4, 12], [3, 5, 8], [4, 4, 8]] as const; // prettier-ignore
  it.each(sizes)('finds the shortest plan of shops with %i jobs on %i machines', async (jobs, machines, shops) => {
    const rng = createRng(`jobshop/optimum/${jobs}x${machines}`);
    for (let round = 0; round < shops; round++) {
      const problem = classicShop(rng, jobs, machines);
      const result = await engine.solve('jobshop', problem, { timeLimitMs, stepLimit: 5_000 }).result;
      expectPlan(problem, result.solution);
      expect(result.score).toEqual({ hard: 0, medium: 0, soft: -shortest(problem) });
      expect(result.score).toEqual(scoreByHand(problem, result.solution));
      expect(result.score).toEqual(await engine.score('jobshop', problem, result.solution));
    }
  });

  it('finds the shortest plan when jobs differ in length and come back to a machine', async () => {
    const rng = createRng('jobshop/any');
    let rounds = 0;
    while (rounds < 25) {
      const problem = anyShop(rng);
      if (problem.operations.length > 12) continue;
      rounds += 1;
      const result = await engine.solve('jobshop', problem, { timeLimitMs, stepLimit: 5_000 }).result;
      expectPlan(problem, result.solution);
      expect(result.score).toEqual({ hard: 0, medium: 0, soft: -shortest(problem) });
      expect(result.score).toEqual(scoreByHand(problem, result.solution));
    }
  });

  it('solves the classic 6 x 6 instance', async () => {
    for (const seed of [0, 1, 2]) {
      const result = await engine.solve('jobshop', ft06, { timeLimitMs, stepLimit: 10_000, seed }).result;
      expectPlan(ft06, result.solution);
      expect(scoreByHand(ft06, result.solution)).toEqual({ hard: 0, medium: 0, soft: -55 });
      expect(result.score.soft).toBe(-55);
    }
  });

  it('reports bests that climb to the result', async () => {
    const rng = createRng('jobshop/bests');
    let longest = 0;
    for (let round = 0; round < 10; round++) {
      const problem = classicShop(rng, 6, 5);
      const heard: BestEvent<JobShopSolution>[] = [];
      const start = round % 2 === 0 ? {} : { start: anyPlan(rng, problem, 5) };
      const options = { timeLimitMs, stepLimit: 5_000, seed: round, ...start };
      const result = await engine.solve('jobshop', problem, options, (best) => heard.push(best)).result;
      expect(heard).toEqual(result.bests);
      expectBestsToClimb(result.bests, problem);
      expect(result.bests.at(-1)).toMatchObject({ score: result.score, solution: result.solution });
      longest = Math.max(longest, result.bests.length);
    }
    expect(longest).toBeGreaterThan(8);
  });

  it('returns a start unchanged when it has no time, also one that breaks the machines or waits for ages', async () => {
    const rng = createRng('jobshop/start');
    for (let round = 0; round < 60; round++) {
      const problem = anyShop(rng);
      const start = anyPlan(rng, problem, rng.pick([0, 10, 1000]));
      const result = await engine.solve('jobshop', problem, { timeLimitMs: 0, start }).result;
      expect(result.solution).toEqual(start);
      expect(result.score).toEqual(scoreByHand(problem, start));
      expect(result).toMatchObject({ steps: 0, reproducible: true, cancelled: false });
      expect(result.bests).toHaveLength(1);
    }
  });

  it('builds a plan that works when it has neither a start nor time', async () => {
    const rng = createRng('jobshop/construction');
    for (let round = 0; round < 30; round++) {
      const problem = round % 2 === 0 ? anyShop(rng) : classicShop(rng, 6, 5);
      const result = await engine.solve('jobshop', problem, { timeLimitMs: 0 }).result;
      expectPlan(problem, result.solution);
      expect(result.score).toEqual(scoreByHand(problem, result.solution));
      expect(result.score.hard).toBe(0);
      expect(result).toMatchObject({ steps: 0, reproducible: true });
    }
  });

  it('searches on from a start: it clears double bookings and closes the gaps', async () => {
    const rng = createRng('jobshop/warm');
    const problem = classicShop(rng, 4, 3);
    const best = -shortest(problem);
    // Every job as early as it can go, whatever the machines say; and a plan that begins long after the
    // whole shop could be done.
    const crowded = anyPlan(rng, problem, 0);
    const late = { start: anyPlan(rng, problem, 0).start.map((time) => time + 1000) };
    expect(scoreByHand(problem, crowded).hard).toBeLessThan(0);
    for (const start of [crowded, late]) {
      const result = await engine.solve('jobshop', problem, { timeLimitMs, stepLimit: 10_000, start }).result;
      expect(result.bests[0]).toMatchObject({ step: 0, solution: start, score: scoreByHand(problem, start) });
      expect(result.score).toEqual({ hard: 0, medium: 0, soft: best });
    }
  });

  describe('with operations that are fixed', () => {
    it('finds the shortest way to go on from an unfinished plan', async () => {
      const rng = createRng('jobshop/fixed');
      let rounds = 0;
      while (rounds < 60) {
        const board = rounds % 3 === 0 ? anyShop(rng) : classicShop(rng, rng.int(3, 4), rng.int(3, 4));
        const operations = board.operations.length;
        if (operations > 16) continue;
        rounds += 1;
        // All of them, all but one, and any number; half of the plans have gaps that must stay as they are.
        const count = rounds <= 12 ? operations - (rounds % 2) : rng.int(0, operations);
        const fixed = unfinished(rng, board, count, rounds % 4 < 2 ? 0 : 4);
        const problem = { ...board, fixed };
        const result = await engine.solve('jobshop', problem, { timeLimitMs, stepLimit: 5_000 }).result;
        expect(result.score).toEqual({ hard: 0, medium: 0, soft: -shortest(problem) });
        expectBestsToClimb(result.bests, board);
        for (const { start } of result.bests.map((best) => best.solution)) {
          for (const [k, { machine }] of board.operations.entries()) {
            if (fixed[k] !== -1) expect(start[k]).toBe(fixed[k]);
            else expect(start[k]).toBeGreaterThanOrEqual(freeFrom(board, fixed, machine));
          }
        }
        expect(await engine.score('jobshop', problem, result.solution)).toEqual(result.score);
      }
    });

    // Job 0 has begun on machine 0, and job 1 on machine 1 after a wait of 5.
    const row = shop(2, [[0, 3, 1, 2], [1, 4, 0, 1], [1, 1]]); // prettier-ignore

    it('puts nothing into a gap before a fixed operation', async () => {
      // The last job would fit in before job 1, which begins at 5.
      const problem = { ...row, fixed: [0, -1, 5, -1, -1] };
      const result = await engine.solve('jobshop', problem, { timeLimitMs, stepLimit: 200 }).result;
      expect(result.score).toEqual({ hard: 0, medium: 0, soft: -12 });
      expect(Math.min(result.solution.start[1]!, result.solution.start[4]!)).toBe(9);
    });

    it('takes no step when everything is fixed, and the usual ones when nothing is', async () => {
      const whole = { ...row, fixed: [0, 9, 5, 9, 11] };
      const settled = await engine.solve('jobshop', whole, { timeLimitMs, stepLimit: 200 }).result;
      expect(settled).toMatchObject({ solution: { start: [0, 9, 5, 9, 11] }, steps: 0, reproducible: true });
      expect(settled.score).toEqual({ hard: 0, medium: 0, soft: -12 });
      expect(settled.bests).toHaveLength(1);

      const nothing = sample.problem.operations.map(() => -1);
      const open = await engine.solve('jobshop', { ...sample.problem, fixed: nothing }, sample.options).result;
      const usual = await engine.solve('jobshop', sample.problem, sample.options).result;
      expect(fingerprint(open)).toBe(fingerprint(usual));
    });

    it('takes a start and scores an answer only when they keep what is fixed', async () => {
      const problem = { ...row, fixed: [0, -1, 5, -1, -1] };
      const start = { start: [0, 10, 5, 9, 9] };
      const result = await engine.solve('jobshop', problem, { timeLimitMs: 0, start }).result;
      expect(result.solution).toEqual(start);
      expect(result.score).toEqual({ hard: 0, medium: 0, soft: -12 });
      const others: [number[], string][] = [
        [[1, 10, 5, 9, 9], 'start[0] is 1: it must be 0, as problem.fixed[0] says'],
        [[0, 9, 4, 9, 11], 'start[2] is 4: it must be 5, as problem.fixed[2] says'],
        [[0, 9, 5, 9, 0], 'start[4] is 0, but machine 1 does what problem.fixed gives it until 9'],
      ];
      for (const [starts, message] of others) {
        const other = { start: starts };
        await expect(engine.score('jobshop', problem, other)).rejects.toThrow(message);
        await expect(engine.solve('jobshop', problem, { timeLimitMs, start: other }).result).rejects.toThrow(message);
      }
    });
  });

  it('stops at once when it is cancelled from inside, and solves on afterwards', async () => {
    const options = { timeLimitMs, stepLimit: 10_000 };
    const whole = await engine.solve('jobshop', ft06, options).result;
    expect(whole.bests.length).toBeGreaterThan(3);
    const handle: SolveHandle<JobShopSolution> = engine.solve('jobshop', ft06, options, (best) => {
      if (best.step > 0) handle.cancel();
    });
    const cut = await handle.result;
    expect(cut).toMatchObject({ cancelled: true, reproducible: false });
    expect(cut.bests).toHaveLength(2);
    expect(cut.solution).toEqual(whole.bests[1]!.solution);
    expect(cut.score).toEqual(whole.bests[1]!.score);
    expect(answerOf(await engine.solve('jobshop', ft06, options).result)).toEqual(answerOf(whole));
  });

  it('ends at its time limit when it has no step limit, also before every operation has had its turn', async () => {
    const searched = await engine.solve('jobshop', ft06, { timeLimitMs: 30 }).result;
    expect(searched.elapsedMs).toBeGreaterThanOrEqual(30);
    // The construction of a large shop takes longer than this. What it has not placed when the time is up starts
    // as soon as its job allows, whatever its machine is doing.
    const large = classicShop(createRng('jobshop/large'), 20, 10);
    const cut = await engine.solve('jobshop', large, { timeLimitMs: 1 }).result;
    expect(cut.steps).toBe(0);
    expect(cut.score.hard).toBeLessThan(0);
    const answers = [[ft06, searched], [large, cut]] as const; // prettier-ignore
    for (const [problem, result] of answers) {
      expectPlan(problem, result.solution);
      expect(result.score).toEqual(scoreByHand(problem, result.solution));
      expect(result).toMatchObject({ cancelled: false, reproducible: false });
    }
    // With a step limit the construction is always finished.
    const whole = await engine.solve('jobshop', large, { timeLimitMs: 1, stepLimit: 10 }).result;
    expect(whole.score.hard).toBe(0);
  });

  it('copes with the smallest and the oddest shops', async () => {
    const solve = async (problem: JobShopProblem) => {
      const result = await engine.solve('jobshop', problem, { timeLimitMs, stepLimit: 300 }).result;
      expect(result.score).toEqual(scoreByHand(problem, result.solution));
      // It cannot tell that an answer is the best there is, so it goes on to its limit.
      expect(result.steps).toBe(300);
      return result;
    };
    // One operation; one job; one machine; machines that nothing visits.
    expect((await solve(shop(1, [[0, 3]]))).solution).toEqual({ start: [0] });
    expect((await solve(shop(3, [[2, 3, 0, 4, 2, 5]]))).solution).toEqual({ start: [0, 3, 7] });
    expect((await solve(shop(1, [[0, 3], [0, 4], [0, 5]]))).score.soft).toBe(-12); // prettier-ignore
    expect((await solve(shop(1000, [[999, 2], [999, 2]]))).score.soft).toBe(-4); // prettier-ignore
    // The longest shop it takes: all durations together are 100,000.
    expect((await solve(shop(2, [[0, 60_000], [1, 40_000]]))).score.soft).toBe(-60_000); // prettier-ignore
  });

  it('refuses what it cannot work with, says why, and works on', async () => {
    const problem = shop(2, [[0, 3, 1, 2], [1, 4, 0, 1]]); // prettier-ignore
    const options = { timeLimitMs: 1000, stepLimit: 100 };
    const [first, second, third, fourth] = problem.operations as [
      JobShopOperation,
      JobShopOperation,
      JobShopOperation,
      JobShopOperation,
    ];
    const badProblems: [unknown, string][] = [
      ['a shop', 'problem is the string "a shop"'],
      [{ operations: problem.operations }, 'problem.machines is missing'],
      [{ ...problem, machines: 0 }, 'problem.machines is 0'],
      [{ machines: 2 }, 'problem.operations is missing'],
      [{ ...problem, operations: [] }, 'problem.operations is empty'],
      [{ ...problem, operations: [0, 0, 3] }, 'problem.operations[0] is 0: it must be an object'],
      [{ ...problem, machines: 1 }, 'problem.operations[1].machine is 1'],
      [{ ...problem, operations: [{ ...first, machine: -1 }] }, 'problem.operations[0].machine is -1'],
      [{ ...problem, operations: [{ ...first, job: -1 }] }, 'problem.operations[0].job is -1'],
      [{ ...problem, operations: [{ ...first, duration: 0 }] }, 'problem.operations[0].duration is 0'],
      [{ ...problem, operations: [{ ...first, duration: 1.5 }] }, 'problem.operations[0].duration is 1.5'],
      [{ ...problem, operations: [{ job: 0, machine: 0 }] }, 'problem.operations[0].duration is missing'],
      [{ ...problem, operations: [{ ...first, name: 'saw' }] }, 'problem.operations[0] has a field "name"'],
      [
        { ...problem, operations: [first, third, second, fourth] },
        'problem.operations[2].job is 0, but the operations of that job ended at problem.operations[0]',
      ],
      [shop(2, [[0, 60_000, 1, 40_001]]), 'the durations add up to 100001'],
      [{ ...problem, due: 10 }, 'problem has a field "due"'],
      [{ ...problem, fixed: [0, 3] }, 'problem.fixed has 2 entries: it must have 4 (one per operation)'],
      [{ ...problem, fixed: [0, -2, -1, -1] }, 'problem.fixed[1] is -2: it must be a whole number from -1 to 100000'],
      [{ ...problem, fixed: [0, null, -1, -1] }, 'problem.fixed[1] is null'],
      [{ ...problem, fixed: 0 }, 'problem.fixed is 0: it must be an array'],
      [
        { ...problem, fixed: [-1, 3, -1, -1] },
        'problem.fixed[1] is 3, but operation 0, the one before it in its job, is open',
      ],
      [
        { ...problem, fixed: [0, 2, -1, -1] },
        'problem.fixed[1] is 2, but operation 0, the one before it in its job, ends at 3',
      ],
      [
        { ...problem, fixed: [0, 3, 1, -1] },
        'problem.fixed[1] is 3, but machine 1 is busy with operation 2 from 1 to 5',
      ],
      [
        { ...problem, fixed: [99_995, -1, -1, -1] },
        'problem.fixed ends at 99998 and the open operations last 7 together',
      ],
    ];
    for (const [bad, message] of badProblems) {
      const solving = engine.solve('jobshop', bad as JobShopProblem, options).result;
      await expect(solving, message).rejects.toThrow(message);
      await expect(solving, message).rejects.toBeInstanceOf(EngineError);
      await expect(solving, message).rejects.toMatchObject({ reason: 'refused' });
    }
    const badPlans: [unknown, string][] = [
      [null, 'is null: it must be an object'],
      [{}, 'start is missing'],
      [{ start: [0, 3, 0] }, 'start has 3 entries: it must have 4 (one per operation)'],
      [{ start: [0, 3, -1, 5] }, 'start[2] is -1'],
      [{ start: [0, 3.5, 0, 5] }, 'start[1] is 3.5'],
      [{ start: [0, 3, 0, 100_001] }, 'start[3] is 100001'],
      [{ start: [0, 3, 0, null] }, 'start[3] is null'],
      // The engine has no plan in which a job is on two machines at once.
      [{ start: [0, 2, 0, 5] }, 'start[1] is 2, but operation 0, the one before it in its job, ends at 3'],
      [{ start: [0, 3, 5, 0] }, 'start[3] is 0, but operation 2, the one before it in its job, ends at 9'],
      [{ start: [0, 3, 0, 5], end: 6 }, 'has a field "end"'],
    ];
    for (const [bad, message] of badPlans) {
      const plan = bad as JobShopSolution;
      await expect(engine.score('jobshop', problem, plan), message).rejects.toThrow(message);
      const solving = engine.solve('jobshop', problem, { ...options, start: plan }).result;
      await expect(solving, message).rejects.toThrow(message);
      await expect(solving, message).rejects.toBeInstanceOf(EngineError);
    }
    expect((await engine.solve('jobshop', problem, options).result).score.soft).toBe(-shortest(problem));
  });

  it('solves its sample', async () => {
    const result = await engine.solve('jobshop', sample.problem, sample.options).result;
    expect(result.reproducible).toBe(true);
    expect(result.score).toEqual({ hard: 0, medium: 0, soft: -39 });
    expect(shortest(sample.problem)).toBe(39);
  });
});
