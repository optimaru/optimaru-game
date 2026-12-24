// Carry-On against the real engine module: the shared contract, any bag at all, how good par is, and what optimaru makes
// of a bag that somebody has begun.
import { describe, expect, it } from 'vitest';
import { createNodeEngine } from '@/lib/engine/node';
import type { Rng } from '@/lib/rng';
import { createRng } from '@/lib/rng';
import { testGameContract } from '@/lib/testing/gameContract';
import { parUnderNode } from '@/lib/testing/par';
import type { CarryOnInstance } from './model';
import { bestBag, model, roomLeft, valueOfBag } from './model';

const shuffled = (instance: CarryOnInstance, rng: Rng): number[] => rng.shuffle(instance.things.map((_, i) => i));

testGameContract(model, {
  // Things in a random order, each one if it still fits and as often as not: full bags, and half empty ones.
  randomAnswer: (instance, rng) => {
    const eager = rng.next();
    let room = instance.limit;
    const taken = shuffled(instance, rng).filter((thing) => {
      const { weight } = instance.things[thing]!;
      if (weight > room || rng.next() < eager / 2) return false;
      room -= weight;
      return true;
    });
    return { taken, closed: true };
  },
  refused: (instance) => [
    { taken: 'x', closed: true },
    { taken: [0] },
    { taken: [0], closed: 1 },
    { taken: [0, 0], closed: true },
    { taken: [0.5], closed: true },
    { taken: ['0'], closed: true },
    { taken: [-1], closed: true },
    { taken: [instance.things.length], closed: true },
  ],
  holds: (_instance, answer, keep) => keep.taken.every((thing) => answer.taken.includes(thing)),
  answers: 60,
});

describe('any bag, half empty or too heavy', () => {
  it('is worth to the engine what it is worth to the game', async () => {
    const engine = createNodeEngine();
    const rng = createRng('any bag');
    let over = 0;
    for (let k = 0; k < 300; k++) {
      const instance = model.generate(`any bag/${k % 24}`, model.levels[k % 3]!);
      const answer = { taken: shuffled(instance, rng).slice(0, rng.int(0, instance.things.length)), closed: true };
      const score = await engine.score('knapsack', model.toProblem(instance), model.toSolution(instance, answer));
      const { valid, value } = model.evaluate(instance, answer);
      const room = roomLeft(instance, answer.taken);
      expect(valid).toBe(room >= 0);
      expect(score).toEqual({ hard: Math.min(0, room), medium: 0, soft: valueOfBag(instance, answer.taken) });
      expect(model.valueOf(score, instance)).toBe(valid ? value : null);
      if (!valid) over += 1;
    }
    expect(over).toBeGreaterThan(100);
    expect(over).toBeLessThan(200);
  });
});

describe('par', () => {
  for (const level of model.levels) {
    it(`is the best bag there is, by a method that shares nothing with the engine: ${level.id} things`, async () => {
      const engine = createNodeEngine();
      for (let k = 0; k < 25; k++) {
        const instance = model.generate(`exact/${k}`, level);
        const options = { timeLimitMs: 60_000, stepLimit: level.parSteps, seed: 0 };
        const { score } = await engine.solve('knapsack', model.toProblem(instance), options).result;
        expect(model.valueOf(score, instance)).toBe(bestBag(instance).value);
      }
    });
  }
});

describe('a bag that is filled up', () => {
  for (const level of model.levels) {
    it(`gets the best rest there is, by the same method: ${level.id} things`, async () => {
      const engine = createNodeEngine();
      const rng = createRng(`filled/${level.id}`);
      let open = 0;
      for (let k = 0; k < 25; k++) {
        const instance = model.generate(`exact/${k}`, level);
        // Whatever comes to hand, as far as it goes in: often a bad beginning.
        const packed = shuffled(instance, rng)
          .slice(0, rng.int(1, 6))
          .reduce<number[]>((bag, thing) => (roomLeft(instance, [...bag, thing]) < 0 ? bag : [...bag, thing]), []);
        const rest = {
          limit: roomLeft(instance, packed),
          things: instance.things.filter((_, i) => !packed.includes(i)),
        };
        const best = valueOfBag(instance, packed) + bestBag(rest).value;
        const keep = { taken: packed, closed: false };
        const { value, answer } = await parUnderNode(model, instance, level, engine, keep);
        expect(value).toBe(best);
        expect(answer.taken).toEqual(expect.arrayContaining(packed));
        if (rest.limit > 0) open += 1;
      }
      expect(open).toBeGreaterThan(20);
    });
  }
});
