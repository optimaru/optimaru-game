// The tests of a game whose answer is a loop (src/lib/loop.ts), against the real engine module: the shared contract, and
// how good its par is.
import { describe, expect, it } from 'vitest';
import type { BoardRef } from '@/lib/board';
import { dailyBoard, freeBoard } from '@/lib/board';
import { createNodeEngine } from '@/lib/engine/node';
import type { GameModel, Level } from '@/lib/game';
import { levelOf } from '@/lib/game';
import type { Loop, LoopAnswer } from '@/lib/loop';
import { testGameContract } from '@/lib/testing/gameContract';
import { parUnderNode } from '@/lib/testing/par';

/** The length of the shortest loop there is, by dynamic programming over the sets of stops visited. */
function shortest(instance: Loop): number {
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

/** `smallLevel` is the id of a level whose boards `shortest` can solve: ten stops or so. */
export function testLoopGame<L extends Level>(
  model: GameModel<Loop, LoopAnswer, 'routing', L>,
  smallLevel: string
): void {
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
    // The loop begins with the stops that were kept, in their order.
    holds: (_instance, answer, keep) => keep.order.every((stop, i) => answer.order[i] === stop),
  });

  describe('par', () => {
    // By a method that shares nothing with the engine.
    it('is the shortest loop there is, on small boards and on the first daily ones', async () => {
      const engine = createNodeEngine();
      const small = Array.from({ length: 6 }, (_, k): BoardRef => freeBoard(model, smallLevel, `exact${k}`));
      const daily = ['2026-12-24', '2026-12-25', '2026-12-26'].map((day) => dailyBoard(model, day));
      for (const board of [...small, ...daily]) {
        const level = levelOf(model, board.level);
        const instance = model.generate(board.seed, level);
        expect((await parUnderNode(model, instance, level, engine)).value, board.seed).toBe(shortest(instance));
      }
    }, 120_000);
  });
}
