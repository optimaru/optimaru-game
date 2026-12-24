// Whole Works against its engine module: the module's score is the game's number for every answer a player can make,
// and par is the exact optimum. module.test.ts tests the module by itself.
import { describe, expect, it } from 'vitest';
import type { Rng } from '@/lib/rng';
import { createRng } from '@/lib/rng';
import { ExactSolver } from './exact';
import { obviousWeek } from './generate';
import { model } from './model';
import { bookPlan } from './plan';
import { createWorksEngine } from './testEngine';
import type { WholeWorksAnswer, WholeWorksInstance } from './week';

/** An answer with every switch on by chance: wasteful, over the limits or short of ways, as it comes. */
function randomAnswer(instance: WholeWorksInstance, rng: Rng, chance: number): WholeWorksAnswer {
  const calendar = (rows: number): number[] =>
    Array.from({ length: rows * instance.days }, () => (rng.chance(chance) ? 1 : 0));
  return { runs: calendar(instance.colours), trips: calendar(instance.regions) };
}

/** An answer that keeps the limits and gives every order a way. */
function randomWeek(instance: WholeWorksInstance, rng: Rng): WholeWorksAnswer {
  const { days, colours, regions, runsPerDay, tripsPerDay } = instance;
  const calendar = (rows: number, limit: number): number[] => {
    const entries = new Array<number>(rows * days).fill(0);
    for (let day = 0; day < days; day++) {
      const busy = rng.shuffle(Array.from({ length: rows }, (_, row) => row)).slice(0, rng.int(0, limit));
      for (const row of busy) entries[row * days + day] = 1;
    }
    return entries;
  };
  for (;;) {
    const answer = { runs: calendar(colours, runsPerDay), trips: calendar(regions, tripsPerDay) };
    if (model.evaluate(instance, answer).complete) return answer;
  }
}

/** Whether every switch that is on in `keep` is on in `answer`. */
const holds = (answer: WholeWorksAnswer, keep: WholeWorksAnswer): boolean =>
  keep.runs.every((on, i) => on <= answer.runs[i]!) && keep.trips.every((on, i) => on <= answer.trips[i]!);

describe('the engine', () => {
  const engine = createWorksEngine();
  const decisions = model.decisions!;

  for (const level of model.levels) {
    it(`scores the answers of ${level.id} exactly as evaluate does`, async () => {
      const rng = createRng(`parity ${level.id}`);
      const seen = { whole: 0, broken: 0, unfinished: 0 };
      for (let k = 0; k < 4; k++) {
        const instance = model.generate(`parity/${level.id}/${k}`, level);
        const problem = model.toProblem(instance);
        for (let a = 0; a < 100; a++) {
          const answer = a % 4 === 0 ? randomWeek(instance, rng) : randomAnswer(instance, rng, 0.2 * (a % 4));
          const solution = model.toSolution(instance, answer);
          const evaluation = model.evaluate(instance, answer);
          const score = await engine.score(problem, solution);
          expect(model.valueOf(score, instance)).toBe(
            evaluation.complete && evaluation.valid ? evaluation.value : null
          );
          // More than the shell asks for: the running cost of an unfinished week, and how far it is from a whole one.
          expect(score).toEqual(bookPlan(problem, solution).score);
          expect(0 - score.medium).toBe(evaluation.progress!.total - evaluation.progress!.done);
          expect(score.hard === 0).toBe(evaluation.valid);
          if (evaluation.valid) expect(0 - score.soft).toBe(evaluation.value);
          seen[!evaluation.valid ? 'broken' : evaluation.complete ? 'whole' : 'unfinished'] += 1;
        }
      }
      expect(Math.min(...Object.values(seen)), JSON.stringify(seen)).toBeGreaterThan(20);
    });

    it(`finds the best week of ${level.id} within the steps of par`, async () => {
      for (let k = 0; k < 4; k++) {
        const instance = model.generate(`parity/${level.id}/${k}`, level);
        const options = { timeLimitMs: 60_000, stepLimit: level.parSteps, seed: 0 };
        const par = await engine.solve(model.toProblem(instance), options);
        const best = new ExactSolver(instance).best()!;
        expect(model.valueOf(par.score, instance)).toBe(best.total);
        expect(model.evaluate(instance, model.fromSolution(instance, par.solution)).value).toBe(best.total);
        expect(par.reproducible).toBe(true);
      }
    });

    it(`fills in ${level.id} around the switches that stay, as well as it can be done`, async () => {
      const rng = createRng(`keep ${level.id}`);
      for (let k = 0; k < 4; k++) {
        const instance = model.generate(`parity/${level.id}/${k}`, level);
        const solver = new ExactSolver(instance);
        for (const answer of [obviousWeek(instance), randomWeek(instance, rng)]) {
          const keep = decisions.first(instance, answer, rng.int(1, decisions.count(instance, answer)));
          const options = { timeLimitMs: 60_000, stepLimit: level.parSteps, seed: 0 };
          const { score, solution } = await engine.solve(model.toProblem(instance, keep), options);
          const filled = model.fromSolution(instance, solution);
          expect(holds(filled, keep)).toBe(true);
          expect(model.valueOf(score, instance)).toBe(solver.best(Infinity, keep)!.total);
          expect(model.evaluate(instance, filled)).toMatchObject({
            complete: true,
            valid: true,
            value: model.valueOf(score, instance),
          });
        }
      }
    });
  }
});
