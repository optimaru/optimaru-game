// Pick Sides against the real engine module: the shared contract, and its answers against the exact best ones.
import { describe, expect, it } from 'vitest';
import { createNodeEngine } from '@/lib/engine/node';
import type { Rng } from '@/lib/rng';
import { testGameContract } from '@/lib/testing/gameContract';
import { bestSolve, parSolves } from '@/lib/testing/par';
import type { PickSidesAnswer, PickSidesInstance, Side } from './model';
import { LEFT, RIGHT, WAITING, bestSplits, inOrder, model, pointsApart, pointsOf } from './model';

const randomAnswer = (instance: PickSidesInstance, rng: Rng): PickSidesAnswer => ({
  side: instance.people.map((): Side => (rng.int(0, 1) === 0 ? LEFT : RIGHT)),
});

testGameContract(model, {
  randomAnswer,
  refused: (instance) => [
    { side: 'LR' },
    { side: [] },
    { side: instance.people.map(() => 2) },
    { side: instance.people.map(() => '0') },
    { side: [...instance.people.map(() => LEFT), LEFT] },
    { side: instance.people.map((_, person) => (person === 0 ? null : LEFT)) },
  ],
  holds: (_instance, answer, keep) =>
    keep.side.every((team, person) => team === WAITING || answer.side[person] === team),
  boards: 5,
  answers: 50,
});

describe('par', () => {
  // By a method that shares nothing with the engine (and that model.test.ts holds against counting every split).
  it.each(model.levels)('is the best split there is, on boards of $people people', async (level) => {
    const engine = createNodeEngine();
    for (let i = 0; i < 40; i++) {
      const instance = model.generate(`exact/${i}`, level);
      const par = bestSolve(await parSolves(model, instance, level, engine), model.better);
      const best = bestSplits(instance);
      expect(par.value).toBe(best.points);
      // As the engine gives it, or as its mirror image.
      const found = par.answer.side[0] === LEFT ? par.answer.side : par.answer.side.map((team) => 1 - team);
      expect(best.splits).toContainEqual(found);
    }
  });
});

/** The most points with everybody in `side` where they are, by trying both teams for each of the others. */
function bestFrom(instance: PickSidesInstance, side: readonly Side[]): number {
  const person = side.indexOf(WAITING);
  if (person < 0) return pointsApart(instance, side);
  const go = (team: Side): number => bestFrom(instance, side.with(person, team));
  return Math.max(go(LEFT), go(RIGHT));
}

describe('optimizing from here', () => {
  it.each(model.levels)('gives the best that is left, on boards of $people people', async (level) => {
    const engine = createNodeEngine();
    for (let i = 0; i < 5; i++) {
      const instance = model.generate(`from here/${i}`, level);
      const mine: PickSidesAnswer = { side: inOrder(instance) };
      for (let kept = Math.max(1, level.people - 12); kept <= level.people; kept += 3) {
        const keep = model.decisions!.first(instance, mine, kept);
        const { value, answer } = bestSolve(await parSolves(model, instance, level, engine, keep), model.better);
        expect(value, `board ${i}, ${kept} kept`).toBe(bestFrom(instance, keep.side));
        expect(answer.side.slice(0, kept)).toEqual(mine.side.slice(0, kept));
      }
    }
  });
});

describe("the engine's numbers for the people", () => {
  it('are each used once, and begin the search at a split with few points', () => {
    for (const level of model.levels) {
      for (let i = 0; i < 100; i++) {
        const instance = model.generate(`numbers/${i}`, level);
        // The engine's beginning: the even numbers on one side, the odd ones on the other.
        const start = model.fromSolution(instance, { side: instance.people.map((_, node) => node % 2) });
        const { nodeCount, edges } = model.toProblem(instance);
        expect(nodeCount).toBe(level.people);
        expect(edges).toHaveLength(3 * level.rivalries);
        let between = 0;
        for (let k = 0; k < edges.length; k += 3)
          if ((edges[k] as number) % 2 !== (edges[k + 1] as number) % 2) between += edges[k + 2] as number;
        expect(between).toBe(pointsApart(instance, start.side));
        expect(between).toBeLessThan(pointsOf(instance) / 2);
        // Numbering is one to one, so an answer comes back as it went.
        const marked = instance.people.map((_, person): Side => (person % 3 === 0 ? RIGHT : LEFT));
        expect(model.fromSolution(instance, model.toSolution(instance, { side: marked }))).toEqual({ side: marked });
      }
    }
  });

  it('are the same person by person for an answer with somebody undecided', () => {
    const instance = model.generate('numbers', model.levels[0]!);
    const side = instance.people.map((_, person): Side => (person === 5 ? WAITING : LEFT));
    const { side: nodes } = model.toSolution(instance, { side });
    expect(nodes.filter((team) => team === WAITING)).toHaveLength(1);
  });
});
