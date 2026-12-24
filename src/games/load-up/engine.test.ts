// Load Up against the real engine module: the shared contract, the same number on both sides for hundreds of loads,
// and how good its par is.
import { describe, expect, it } from 'vitest';
import { createNodeEngine } from '@/lib/engine/node';
import { createRng } from '@/lib/rng';
import type { Rng } from '@/lib/rng';
import { testGameContract } from '@/lib/testing/gameContract';
import { parUnderNode } from '@/lib/testing/par';
import type { LoadUpAnswer, LoadUpInstance } from './model';
import { model, putBox } from './model';

const engine = createNodeEngine();

/**
 * A load as the engine's rule makes it from a random order. The engine scores orders, not positions, so these are the
 * loads whose numbers can be compared (model.ts says more). A box that found no room at its turn may find some when
 * it is tried again at the end: that is repeated until the load is the one its own order leads to.
 */
async function ruledLoad(instance: LoadUpInstance, rng: Rng): Promise<LoadUpAnswer> {
  const problem = model.toProblem(instance);
  let order = rng.shuffle(instance.boxes.map((_, box) => box));
  for (;;) {
    const options = { timeLimitMs: 0, seed: 0, start: { order, placements: [] } };
    const { solution } = await engine.solve('loading', problem, options).result;
    const answer = model.fromSolution(instance, solution);
    const next = model.toSolution(instance, answer).order;
    if (next.join() === order.join()) return answer;
    order = next;
  }
}

// The contract asks for a random answer at once, and the engine answers in its own time: a store of them for its boards.
const store = new Map<string, LoadUpAnswer[]>();
for (const level of model.levels) {
  for (let k = 0; k < 3; k++) {
    const instance = model.generate(`contract/${level.id}/${k}`, level);
    const rng = createRng(`loads ${level.id} ${k}`);
    const loads: LoadUpAnswer[] = [];
    for (let a = 0; a < 30; a++) loads.push(await ruledLoad(instance, rng));
    store.set(JSON.stringify(instance), loads);
  }
}

testGameContract(model, {
  randomAnswer: (instance, rng) => rng.pick(store.get(JSON.stringify(instance))!),
  refused: (instance) => {
    const [long, short] = instance.boxes[0]!;
    const square = instance.boxes.findIndex((box) => box[0] === box[1]);
    const flat = instance.boxes.findIndex((box) => box[0] !== box[1]);
    return [
      { loaded: [] },
      { closed: true },
      { loaded: 'x', closed: false },
      { loaded: [[0, 0, 0]], closed: false },
      { loaded: [['0', 0, 0, 0]], closed: false },
      { loaded: [[0, 0.5, 0, 0]], closed: false },
      { loaded: [[instance.boxes.length, 0, 0, 0]], closed: false },
      { loaded: [[-1, 0, 0, 0]], closed: false },
      { loaded: [[flat, 0, 0, 2]], closed: false },
      { loaded: [[square < 0 ? -1 : square, 0, 0, 1]], closed: false },
      // Out of the truck, twice, and into another box.
      { loaded: [[0, instance.cols - long + 1, 0, 0]], closed: false },
      { loaded: [[0, 0, instance.rows - short + 1, 0]], closed: false },
      { loaded: [[0, -1, 0, 0]], closed: false },
      {
        loaded: [
          [0, 0, 0, 0],
          [0, 0, 0, 0],
        ],
        closed: true,
      },
      {
        loaded: [
          [0, 0, 0, 0],
          [1, 0, 0, 0],
        ],
        closed: true,
      },
      { loaded: [[0, 0, 0, 0]], closed: 1 },
    ];
  },
  holds: (_instance, answer, keep) => keep.loaded.every((load, i) => answer.loaded[i]?.join() === load.join()),
});

describe('the rest of a load', () => {
  it('goes around the boxes that stand, wherever the player put them, and leaves no box out that has room', async () => {
    const rng = createRng('the rest of a load');
    let better = 0;
    for (const level of model.levels) {
      for (let k = 0; k < 8; k++) {
        const instance = model.generate(`rest/${level.id}/${k}`, level);
        // A player who takes any box that fits anywhere, until none does.
        let answer = model.emptyAnswer(instance);
        while (!answer.closed) {
          const box = rng.int(0, instance.boxes.length - 1);
          const [long, short] = instance.boxes[box]!;
          const turned = long !== short && rng.chance(0.5) ? 1 : 0;
          const [dx, dy] = turned ? [short, long] : [long, short];
          if (dx > instance.cols || dy > instance.rows || answer.loaded.some(([other]) => other === box)) continue;
          const place = { x: rng.int(0, instance.cols - dx), y: rng.int(0, instance.rows - dy), turned } as const;
          const next = putBox(instance, answer, box, place);
          if (next.loaded.length > answer.loaded.length) answer = next;
        }
        const count = answer.loaded.length;
        const own = model.evaluate(instance, answer).value!;
        let before = own;
        for (let keep = count; keep >= 1; keep--) {
          const kept = model.decisions!.first(instance, answer, keep);
          const par = await parUnderNode(model, instance, level, engine, kept);
          expect(model.evaluate(instance, par.answer)).toMatchObject({ complete: true, valid: true, value: par.value });
          expect(model.decisions!.isOpen!(instance, par.answer)).toBe(false);
          expect(par.answer.loaded.slice(0, keep)).toEqual(kept.loaded);
          expect(par.value).toBeGreaterThanOrEqual(own);
          if (par.value > before) better++;
          before = par.value;
        }
      }
    }
    expect(better).toBeGreaterThan(30);
  });
});

describe('the engine and the game', () => {
  it('count the same cells, on 600 loads of 30 boards', async () => {
    let compared = 0;
    const numbers = new Set<number>();
    for (const level of model.levels) {
      for (let k = 0; k < 10; k++) {
        const instance = model.generate(`parity/${level.id}/${k}`, level);
        const problem = model.toProblem(instance);
        const rng = createRng(`parity ${level.id} ${k}`);
        for (let a = 0; a < 20; a++) {
          const answer = await ruledLoad(instance, rng);
          const score = await engine.score('loading', problem, model.toSolution(instance, answer));
          const { value, valid } = model.evaluate(instance, answer);
          expect({ valid, value }).toEqual({ valid: true, value: model.valueOf(score, instance) });
          numbers.add(value!);
          compared++;
        }
      }
    }
    expect(compared).toBe(600);
    expect(numbers.size).toBeGreaterThan(20);
  });

  it('gives no number to a score that breaks a rule', () => {
    const instance = model.generate('broken', model.levels[0]!);
    expect(model.valueOf({ hard: -1, medium: 0, soft: 0 }, instance)).toBeNull();
    expect(model.valueOf({ hard: 0, medium: -1, soft: 0 }, instance)).toBeNull();
  });
});

describe('par', () => {
  // More cannot be loaded than there are cells, so here par is proven to be the best answer.
  for (const level of model.levels) {
    it(`is a full floor: ${level.id}`, async () => {
      for (let k = 0; k < 12; k++) {
        const instance = model.generate(`exact/${level.id}/${k}`, level);
        const par = await parUnderNode(model, instance, level, engine);
        expect(par.value).toBe(level.cols * level.rows);
      }
    });
  }
});
