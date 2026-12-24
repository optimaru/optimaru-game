// Shop Floor against the real engine module: the shared contract, and how good its par is.
import { describe, expect, it } from 'vitest';
import { createNodeEngine } from '@/lib/engine/node';
import { testGameContract } from '@/lib/testing/gameContract';
import { parUnderNode } from '@/lib/testing/par';
import type { Rng } from '@/lib/rng';
import { createRng } from '@/lib/rng';
import { shortestEnd } from './generate';
import { model } from './model';
import type { ShopFloorAnswer, ShopFloorInstance } from './plan';
import { planOf } from './plan';

const randomAnswer = (instance: ShopFloorInstance, rng: Rng): ShopFloorAnswer => ({
  order: rng.shuffle(instance.jobs.flatMap((steps, job) => steps.map(() => job))),
});

testGameContract(model, {
  randomAnswer,
  refused: (instance) => [
    { order: 'x' },
    { order: [instance.jobs.length] },
    { order: [-1] },
    { order: [0.5] },
    { order: ['0'] },
    { order: new Array(instance.machines + 1).fill(0) },
    { order: [0, 1], waits: [0, 1] },
  ],
  // Every machine begins with the steps that stay, each where it was.
  holds: (instance, answer, keep) => {
    const { lanes } = planOf(instance, answer);
    return planOf(instance, keep).lanes.every((lane, machine) =>
      lane.every(({ id, start }, i) => lanes[machine]![i]?.id === id && lanes[machine]![i]?.start === start)
    );
  },
  answers: 40,
});

describe('par', () => {
  const engine = createNodeEngine();

  for (const level of model.levels) {
    it(`is a plan that nothing beats: ${level.jobs} jobs on ${level.machines} machines`, async () => {
      for (let k = 0; k < 4; k++) {
        const instance = model.generate(`exact/${level.id}/${k}`, level);
        const { value } = await parUnderNode(model, instance, level, engine);
        expect(value).toBe(shortestEnd(instance));
      }
    });
  }

  it('from here on is what no other way to go on beats', async () => {
    /** The earliest end of all the ways to give out what is left. */
    const best = (instance: ShopFloorInstance, order: readonly number[], left: readonly number[]): number =>
      left.some((steps) => steps > 0)
        ? Math.min(
            ...left.flatMap((steps, job) =>
              steps > 0 ? [best(instance, [...order, job], left.with(job, steps - 1))] : []
            )
          )
        : planOf(instance, { order }).end;
    const rng = createRng('from here');
    for (const level of model.levels) {
      for (let k = 0; k < 6; k++) {
        const instance = model.generate(`here/${level.id}/${k}`, level);
        const answer = randomAnswer(instance, rng);
        const kept = answer.order.length - rng.int(4, 7);
        const keep = model.decisions!.first(instance, answer, kept);
        const left = instance.jobs.map((steps, job) => steps.length - keep.order.filter((one) => one === job).length);
        const { value } = await parUnderNode(model, instance, level, engine, keep);
        expect(value).toBe(best(instance, keep.order, left));
      }
    }
  });

  it('is the number the engine stated, for every answer on the way to it', async () => {
    let answers = 0;
    for (const level of model.levels) {
      for (let k = 0; k < 40; k++) {
        const instance = model.generate(`way/${level.id}/${k % 10}`, level);
        const options = { timeLimitMs: 60_000, stepLimit: 300, seed: k };
        const { bests } = await engine.solve('jobshop', model.toProblem(instance), options).result;
        for (const { score, solution } of bests) {
          const answer = model.fromSolution(instance, solution);
          expect(model.evaluate(instance, answer).value).toBe(model.valueOf(score, instance));
          expect(model.readAnswer(instance, JSON.parse(JSON.stringify(answer)))).toEqual(answer);
          answers += 1;
        }
      }
    }
    expect(answers).toBeGreaterThan(400);
  });
});
