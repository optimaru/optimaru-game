import { describe, expect, it } from 'vitest';
import { levelOf } from '@/lib/game';
import type { Rng } from '@/lib/rng';
import { createRng } from '@/lib/rng';
import { shortestEnd } from './generate';
import { model } from './model';
import type { Block, Plan, ShopFloorInstance } from './plan';
import {
  decidingPairs,
  firstIds,
  moveAhead,
  moveBehind,
  moveTo,
  planOf,
  slackOf,
  sortedOrder,
  stepCount,
} from './plan';

/** A shop written by hand: jobs as rows of [machine, length]. */
function shop(machines: number, ...jobs: [number, number][][]): ShopFloorInstance {
  return { machines, jobs: jobs.map((steps) => steps.map(([machine, length]) => ({ machine, length }))) };
}

/** Two jobs that cross: A goes to machine 0 and then 1, B to machine 1 and then 0. */
const crossing = shop(
  2,
  [
    [0, 3],
    [1, 2],
  ],
  [
    [1, 4],
    [0, 1],
  ]
);
const [A, B] = [0, 1];

/** A block in short: A1 0-3 is the first step of job A, from 0 to 3. */
const short = ({ job, step, start, end }: Block): string =>
  `${String.fromCharCode(65 + job)}${step + 1} ${start}-${end}`;
const lanesOf = (plan: Plan): string[] => plan.lanes.map((lane) => lane.map(short).join(', '));
const idsOf = (plan: Plan): number[][] => plan.lanes.map((lane) => lane.map((block) => block.id));

function anyOrder(instance: ShopFloorInstance, rng: Rng): number[] {
  return rng.shuffle(instance.jobs.flatMap((steps, job) => steps.map(() => job)));
}

/** Thirty boards of every size, made once for all tests. */
const boards = new Map(
  model.levels.map((level) => [
    level.id,
    Array.from({ length: 30 }, (_, k) => model.generate(`plans/${level.id}/${k}`, level)),
  ])
);

/** Every board with a random whole plan, a different one for every test. */
function* plans(name: string): Generator<{ instance: ShopFloorInstance; order: number[]; rng: Rng }> {
  for (const [id, instances] of boards) {
    const rng = createRng(`plans/${name}/${id}`);
    for (const instance of instances) yield { instance, order: anyOrder(instance, rng), rng };
  }
}

describe('a plan', () => {
  it('puts every step behind what is on its machine, when the step before it in its job has ended', () => {
    expect(planOf(crossing, { order: [] })).toEqual({ blocks: [], lanes: [[], []], end: 0 });
    expect(lanesOf(planOf(crossing, { order: [A] }))).toEqual(['A1 0-3', '']);
    expect(lanesOf(planOf(crossing, { order: [A, B, A, B] }))).toEqual(['A1 0-3, B2 4-5', 'B1 0-4, A2 4-6']);
    expect(planOf(crossing, { order: [A, B, A, B] }).end).toBe(6);
    // B1 would fit in front of A2, where the machine is idle until 3; it goes behind it all the same.
    const long = shop(2, [[0, 5], [1, 2]], [[1, 4], [0, 1]]); // prettier-ignore
    expect(lanesOf(planOf(long, { order: [A, A, B, B] }))).toEqual(['A1 0-5, B2 11-12', 'A2 5-7, B1 7-11']);
  });

  it('numbers the steps job by job', () => {
    expect(stepCount(crossing)).toBe(4);
    expect(firstIds(crossing)).toEqual([0, 2]);
    expect(planOf(crossing, { order: [B, A, A, B] }).blocks.map((block) => block.id)).toEqual([2, 0, 1, 3]);
  });

  it('keeps the waits of an answer that has them', () => {
    const plan = planOf(crossing, { order: [B, A, A, B], waits: [0, 1, 0, 2] });
    expect(lanesOf(plan)).toEqual(['A1 1-4, B2 6-7', 'B1 0-4, A2 4-6']);
    expect(plan.end).toBe(7);
  });

  it('is the same plan when it is written by its starts, and then written in one way only', () => {
    for (const { instance, order, rng } of plans('sorted')) {
      const plan = planOf(instance, { order });
      const written = sortedOrder(plan);
      const again = planOf(instance, { order: written });
      expect(lanesOf(again)).toEqual(lanesOf(plan));
      expect(sortedOrder(again)).toEqual(written);
      // The machines and the jobs do one thing at a time.
      for (const row of [...plan.lanes, ...instance.jobs.map((_, job) => plan.blocks.filter((b) => b.job === job))]) {
        row.forEach((block, i) => expect(block.start).toBeGreaterThanOrEqual(row[i - 1]?.end ?? 0));
      }
      // Two neighbours in the list that share neither job nor machine may be tapped in either order.
      const i = rng.int(1, order.length - 1);
      const [a, b] = [plan.blocks[i - 1]!, plan.blocks[i]!];
      if (a.job === b.job || a.machine === b.machine) continue;
      const other = [...order.slice(0, i - 1), b.job, a.job, ...order.slice(i + 1)];
      expect(sortedOrder(planOf(instance, { order: other }))).toEqual(written);
    }
  });
});

describe('what decides the end', () => {
  it('is told by the slack of every step', () => {
    const plan = planOf(crossing, { order: [A, B, A, B] });
    const slack = slackOf(plan);
    // A1 could begin at 1, B2 at 5; B1 and A2 hold everything up.
    expect([...slack].sort((a, b) => a[0] - b[0])).toEqual([[0, 1], [1, 0], [2, 0], [3, 1]]); // prettier-ignore
    const [pair, ...more] = decidingPairs(plan, slack);
    expect([short(pair!.before), short(pair!.after)]).toEqual(['B1 0-4', 'A2 4-6']);
    expect(more).toEqual([]);
  });

  it('a step can wait for as long as its slack, and not a moment longer', () => {
    for (const { instance, order, rng } of plans('slack')) {
      const plan = planOf(instance, { order });
      const slack = slackOf(plan);
      expect(slack.size).toBe(order.length);
      expect(Math.min(...slack.values())).toBe(0);
      const i = rng.int(0, order.length - 1);
      const room = slack.get(plan.blocks[i]!.id)!;
      const endWith = (wait: number): number =>
        planOf(instance, { order, waits: order.map((_, k) => (k === i ? wait : 0)) }).end;
      expect(endWith(room)).toBe(plan.end);
      expect(endWith(room + 1)).toBe(plan.end + 1);
    }
  });

  it('has a chain without a gap from the start to the end', () => {
    for (const { instance, order } of plans('chain')) {
      const plan = planOf(instance, { order });
      const slack = slackOf(plan);
      const deciding = plan.blocks.filter((block) => slack.get(block.id) === 0);
      for (const block of deciding) {
        if (block.start === 0) continue;
        const starts = deciding.some(
          (b) => b.end === block.start && (b.job === block.job || b.machine === block.machine)
        );
        expect(starts).toBe(true);
      }
      expect(deciding.some((block) => block.end === plan.end)).toBe(true);
    }
  });

  it('proves a plan without two deciding neighbours to be the shortest', () => {
    // One job decides alone, from the start to the end: nothing can be done about that. The boards of the game are
    // chosen so that this does not happen, so these shops are made for it: one long job and two short ones.
    const rng = createRng('no marks');
    let found = 0;
    for (let k = 0; k < 60; k++) {
      const job = (lo: number, hi: number): [number, number][] =>
        rng.shuffle([0, 1, 2]).map((machine) => [machine, rng.int(lo, hi)]);
      const instance = shop(3, job(5, 8), job(1, 4), job(1, 4));
      let order = anyOrder(instance, rng);
      for (let swaps = 0; swaps < 30; swaps++) {
        const plan = planOf(instance, { order });
        const pairs = decidingPairs(plan, slackOf(plan));
        if (pairs.length === 0) {
          expect(plan.end).toBe(shortestEnd(instance));
          found += 1;
          break;
        }
        order = moveAhead(instance, order, rng.pick(pairs).after.id)!.order;
      }
    }
    expect(found).toBeGreaterThan(20);
  });
});

describe('two neighbours on a machine', () => {
  it('change places', () => {
    const order = sortedOrder(planOf(crossing, { order: [A, B, A, B] }));
    // A2 goes before B1: B has to wait until A is through.
    const move = moveAhead(crossing, order, 1)!;
    expect(lanesOf(planOf(crossing, move))).toEqual(['A1 0-3, B2 9-10', 'A2 3-5, B1 5-9']);
    expect(move.along).toEqual([]);
    expect(moveBehind(crossing, order, 2)).toEqual(move);
    // And back.
    expect(moveAhead(crossing, move.order, 2)!.order).toEqual(order);
  });

  it('take along what would stand in the way', () => {
    // A is through both machines before B comes. For B2 to go before A1 on machine 0, B1 must go before A2 on machine 1.
    const order = [A, A, B, B];
    expect(lanesOf(planOf(crossing, { order }))).toEqual(['A1 0-3, B2 9-10', 'A2 3-5, B1 5-9']);
    const ahead = moveAhead(crossing, order, 3)!;
    expect(lanesOf(planOf(crossing, ahead))).toEqual(['B2 4-5, A1 5-8', 'B1 0-4, A2 8-10']);
    expect(ahead.along.map(short)).toEqual(['B1 5-9']);
    // The other way round: for A1 to go behind B2, A2 must go behind B1.
    const behind = moveBehind(crossing, order, 0)!;
    expect(behind.order).toEqual(ahead.order);
    expect(behind.along.map(short)).toEqual(['A2 3-5']);
  });

  it('need a neighbour', () => {
    const order = [A, B, A, B];
    expect(moveAhead(crossing, order, 0)).toBeNull();
    expect(moveBehind(crossing, order, 3)).toBeNull();
    // A step that is not on the plan yet.
    expect(moveAhead(crossing, [A], 1)).toBeNull();
    expect(moveBehind(crossing, [A], 1)).toBeNull();
  });

  it('swap on any plan of any board, and nothing else moves without need', () => {
    let alone = 0;
    let along = 0;
    for (const { instance, order } of plans('swaps')) {
      const plan = planOf(instance, { order });
      const before = idsOf(plan);
      const deciding = new Set(decidingPairs(plan, slackOf(plan)).map((pair) => pair.after.id));
      before.forEach((lane, machine) => {
        for (let place = 1; place < lane.length; place++) {
          const [left, right] = [lane[place - 1]!, lane[place]!];
          for (const move of [moveAhead(instance, order, right)!, moveBehind(instance, order, left)!]) {
            // Still a whole plan.
            expect([...move.order].sort()).toEqual([...order].sort());
            const after = idsOf(planOf(instance, move));
            const at = after[machine]!.indexOf(right);
            expect(after[machine]![at + 1]).toBe(left);
            // Whatever did not have to move keeps its order everywhere.
            const moved = new Set([...move.along.map((block) => block.id), left, right]);
            const rest = (lanes: number[][]): number[][] => lanes.map((row) => row.filter((id) => !moved.has(id)));
            expect(rest(after)).toEqual(rest(before));
            if (move.along.length === 0) {
              const swapped = [...lane];
              [swapped[place - 1], swapped[place]] = [right, left];
              expect(after).toEqual(before.map((row, m) => (m === machine ? swapped : row)));
              alone += 1;
            } else {
              along += 1;
            }
            // Two that decide the end can always change places by themselves.
            if (deciding.has(right)) expect(move.along).toEqual([]);
          }
        }
      });
    }
    expect(alone).toBeGreaterThan(500);
    expect(along).toBeGreaterThan(50);
  });

  it('take a step to any place in its row', () => {
    for (const { instance, order, rng } of plans('places')) {
      const { lanes } = planOf(instance, { order });
      const lane = rng.pick(lanes);
      const { id, machine } = rng.pick(lane);
      const place = rng.int(0, lane.length - 1);
      const move = moveTo(instance, order, id, place);
      expect([...move.order].sort()).toEqual([...order].sort());
      expect(
        planOf(instance, move)
          .lanes[machine]!.map((block) => block.id)
          .indexOf(id)
      ).toBe(place);
    }
    // Where it stands already.
    expect(moveTo(crossing, [A, B, A, B], 1, 1)).toEqual({ order: [A, B, A, B], along: [] });
  });
});

describe('swapping deciding neighbours', () => {
  it('leads from any plan to a best one', () => {
    for (let k = 0; k < 40; k++) {
      const instance = model.generate(`reach/${k}`, levelOf(model, '3x3'));
      const best = shortestEnd(instance);
      let layer = [sortedOrder(planOf(instance, { order: anyOrder(instance, createRng(`reach/${k}`)) }))];
      const seen = new Set(layer.map(String));
      let reached = false;
      while (layer.length > 0 && !reached) {
        const next: number[][] = [];
        for (const order of layer) {
          const plan = planOf(instance, { order });
          if (plan.end === best) reached = true;
          for (const { after } of decidingPairs(plan, slackOf(plan))) {
            const swapped = moveAhead(instance, order, after.id)!.order;
            if (seen.has(String(swapped))) continue;
            seen.add(String(swapped));
            next.push(swapped);
          }
        }
        layer = next;
      }
      expect(reached).toBe(true);
    }
  });
});
