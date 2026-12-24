// Round Trip against the real engine module: the shared contract, and how good its par is.
import { describe, expect, it } from 'vitest';
import { createNodeEngine } from '@/lib/engine/node';
import { testGameContract } from '@/lib/testing/gameContract';
import type { RoundTripInstance } from './model';
import { model } from './model';

testGameContract(model, {
  randomAnswer: (instance, rng) => ({
    order: rng.shuffle(Array.from({ length: instance.stops }, (_, i) => i + 1)),
  }),
  refused: (instance) => [
    { order: 'x' },
    { order: [0] },
    { order: [1, 1] },
    { order: [1.5] },
    { order: ['1'] },
    { order: [instance.stops + 1] },
  ],
});

/** The length of the shortest loop there is, by dynamic programming over the sets of stops visited. */
function shortest(instance: RoundTripInstance): number {
  const n = instance.stops;
  const leg = (a: number, b: number): number => instance.matrix[a * (n + 1) + b]!;
  const best = new Int32Array((1 << n) * n).fill(0x3fffffff);
  for (let i = 0; i < n; i++) best[(1 << i) * n + i] = leg(0, i + 1);
  for (let seen = 1; seen < 1 << n; seen++) {
    for (let last = 0; last < n; last++) {
      if (!(seen & (1 << last))) continue;
      const soFar = best[seen * n + last]!;
      for (let next = 0; next < n; next++) {
        if (seen & (1 << next)) continue;
        const to = (seen | (1 << next)) * n + next;
        best[to] = Math.min(best[to]!, soFar + leg(last + 1, next + 1));
      }
    }
  }
  let loop = Infinity;
  for (let last = 0; last < n; last++) loop = Math.min(loop, best[((1 << n) - 1) * n + last]! + leg(last + 1, 0));
  return loop;
}

describe('par', () => {
  it('is the shortest loop on small boards, by a method that shares nothing with the engine', async () => {
    const engine = createNodeEngine();
    const level = model.levels[0]!;
    for (let k = 0; k < 6; k++) {
      const instance = model.generate(`exact/${k}`, level);
      const options = { timeLimitMs: 60_000, stepLimit: level.parSteps, seed: 0 };
      const { score } = await engine.solve('routing', model.toProblem(instance), options).result;
      expect(model.valueOf(score)).toBe(shortest(instance));
    }
  });
});
