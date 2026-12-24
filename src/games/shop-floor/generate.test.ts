import { describe, expect, it } from 'vitest';
import { dailyBoard } from '@/lib/board';
import { levelOf } from '@/lib/game';
import { createRng, hash32 } from '@/lib/rng';
import { obviousPlans, shortestEnd } from './generate';
import { model } from './model';
import type { ShopFloorInstance } from './plan';
import { decidingPairs, moveAhead, planOf, slackOf, sortedOrder } from './plan';

/** Jobs as rows of [machine, length]. */
const rowsOf = ({ jobs }: ShopFloorInstance) => jobs.map((steps) => steps.map((step) => [step.machine, step.length]));

/**
 * The shortest end by going through every order of taps: shares nothing with `shortestEnd` but the rules. Two orders
 * that have placed the same steps and leave every job and machine free at the same times go on alike.
 */
function shortestByTaps({ machines, jobs }: ShopFloorInstance): number {
  const seen = new Set<string>();
  let best = Infinity;
  const goOn = (next: number[], jobFree: number[], machineFree: number[]): void => {
    const state = [next, jobFree, machineFree].join('|');
    if (seen.has(state) || Math.max(...jobFree) >= best) return;
    seen.add(state);
    let whole = true;
    jobs.forEach((steps, job) => {
      const step = steps[next[job]!];
      if (!step) return;
      whole = false;
      const end = Math.max(jobFree[job]!, machineFree[step.machine]!) + step.length;
      const at = <T>(list: T[], i: number, value: T): T[] => list.map((old, k) => (k === i ? value : old));
      goOn(at(next, job, next[job]! + 1), at(jobFree, job, end), at(machineFree, step.machine, end));
    });
    if (whole) best = Math.max(...jobFree);
  };
  const zeros = (count: number): number[] => new Array<number>(count).fill(0);
  goOn(zeros(jobs.length), zeros(jobs.length), zeros(machines));
  return best;
}

describe('the generator', () => {
  // Written out, not snapshots: a snapshot update must never be able to change a puzzle that people have played.
  it('is pinned: daily board #1', () => {
    const board = dailyBoard(model, '2026-12-24');
    const instance = model.generate(board.seed, levelOf(model, board.level));
    expect(rowsOf(instance)).toEqual([
      [[3, 4], [2, 3], [1, 6], [0, 2]],
      [[2, 5], [0, 5], [1, 4], [3, 2]],
      [[3, 6], [2, 5], [1, 3], [0, 4]],
      [[0, 4], [1, 6], [3, 6], [2, 3]],
    ]); // prettier-ignore
    expect(hash32(JSON.stringify(instance))).toBe(1600792467);
    expect(shortestEnd(instance)).toBe(25);
    expect(obviousPlans(instance).map((plan) => plan.end)).toEqual([27, 27, 27, 29, 27]);
  });

  const pins: Record<string, { rows: number[][][]; hash: number; best: number }> = {
    '3x3': {
      rows: [
        [[2, 5], [0, 2], [1, 7]],
        [[2, 5], [0, 8], [1, 4]],
        [[1, 8], [0, 8], [2, 2]],
      ],
      hash: 1228551105,
      best: 25,
    },
    '4x4': {
      rows: [
        [[0, 4], [2, 7], [3, 4], [1, 2]],
        [[1, 2], [3, 4], [2, 7], [0, 7]],
        [[3, 8], [1, 3], [2, 6], [0, 6]],
        [[3, 8], [1, 3], [2, 7], [0, 6]],
      ],
      hash: 4131488418,
      best: 37,
    },
    '5x4': {
      rows: [
        [[2, 3], [1, 4], [3, 6], [0, 7]],
        [[2, 5], [0, 8], [3, 2], [1, 2]],
        [[2, 2], [0, 8], [1, 8], [3, 4]],
        [[1, 8], [3, 7], [0, 4], [2, 8]],
        [[2, 7], [1, 2], [3, 6], [0, 3]],
      ],
      hash: 3651168415,
      best: 33,
    },
    '6x5': {
      rows: [
        [[4, 8], [2, 8], [1, 7], [0, 4], [3, 2]],
        [[0, 3], [2, 8], [3, 2], [1, 6], [4, 2]],
        [[0, 7], [1, 3], [4, 3], [3, 6], [2, 3]],
        [[4, 2], [0, 4], [1, 4], [3, 4], [2, 5]],
        [[1, 8], [2, 3], [0, 4], [3, 7], [4, 2]],
        [[0, 2], [2, 7], [3, 4], [1, 2], [4, 8]],
      ],
      hash: 1541798238,
      best: 39,
    },
  }; // prettier-ignore

  it('is pinned: one board of every size', () => {
    expect(model.levels.map((level) => level.id)).toEqual(Object.keys(pins));
    for (const level of model.levels) {
      const instance = model.generate(`pin/${level.id}`, level);
      const { rows, hash, best } = pins[level.id]!;
      expect(rowsOf(instance)).toEqual(rows);
      expect(hash32(JSON.stringify(instance))).toBe(hash);
      expect(shortestEnd(instance)).toBe(best);
    }
  });

  for (const level of model.levels) {
    it(`makes boards worth playing: ${level.jobs} jobs on ${level.machines} machines`, () => {
      const lengths = new Set<number>();
      const machines = Array.from({ length: level.machines }, (_, machine) => machine);
      const ends = { early: Infinity, late: 0 };
      for (let k = 0; k < 120; k++) {
        const instance = model.generate(`many/${level.id}/${k}`, level);
        expect(instance.machines).toBe(level.machines);
        expect(instance.jobs).toHaveLength(level.jobs);
        for (const steps of instance.jobs) {
          expect(steps.map((step) => step.machine).sort()).toEqual(machines);
          for (const { length } of steps) lengths.add(length);
        }
        const best = shortestEnd(instance)!;
        const plans = obviousPlans(instance);
        for (const { order, end } of plans) {
          expect(planOf(instance, { order }).end).toBe(end);
          ends.early = Math.min(ends.early, end / best);
        }
        ends.late = Math.max(ends.late, plans[0]!.end / best, plans[1]!.end / best);
      }
      expect([...lengths].sort()).toEqual([2, 3, 4, 5, 6, 7, 8]);
      // The plans that come to mind first are always beaten, the two textbook rules by a reachable margin.
      expect(ends.early).toBeGreaterThanOrEqual(1.05);
      expect(ends.late).toBeLessThanOrEqual(1 + level.late / 100);
    });
  }

  it('makes boards that swaps can solve', () => {
    /** Always the best swap in sight, or the best pair of swaps when no single one helps. */
    const polished = (instance: ShopFloorInstance, start: readonly number[], ahead: number): number => {
      let now = { order: sortedOrder(planOf(instance, { order: start })), end: planOf(instance, { order: start }).end };
      for (;;) {
        let layer = [now];
        let better: typeof now | null = null;
        for (let depth = 0; depth < ahead && !better; depth++) {
          const next: (typeof now)[] = [];
          for (const { order } of layer) {
            const plan = planOf(instance, { order });
            for (const { after } of decidingPairs(plan, slackOf(plan))) {
              const swapped = moveAhead(instance, order, after.id)!.order;
              const one = { order: swapped, end: planOf(instance, { order: swapped }).end };
              if (one.end < (better ?? now).end) better = one;
              next.push(one);
            }
          }
          layer = next;
        }
        if (!better) return now.end;
        now = better;
      }
    };
    for (const level of model.levels) {
      let good = 0;
      for (let k = 0; k < 12; k++) {
        const instance = model.generate(`many/${level.id}/${k}`, level);
        const best = shortestEnd(instance)!;
        const solved = (ahead: number): number =>
          obviousPlans(instance).filter(({ order }) => polished(instance, order, ahead) === best).length;
        if (solved(1) <= 3 && solved(2) >= level.within) good += 1;
      }
      // Two equally good swaps may be taken in another order here than there, and lead somewhere else.
      expect(good).toBeGreaterThanOrEqual(10);
    }
  });
});

describe('the shortest end', () => {
  it('is the one that trying every order of taps finds', () => {
    const rng = createRng('shortest');
    for (const [jobs, machines, shops] of [
      [2, 2, 20],
      [3, 3, 40],
      [4, 3, 20],
      [3, 4, 20],
      [2, 5, 20],
    ] as const) {
      // prettier-ignore
      for (let k = 0; k < shops; k++) {
        const instance: ShopFloorInstance = {
          machines,
          jobs: Array.from({ length: jobs }, () =>
            rng
              .shuffle(Array.from({ length: machines }, (_, machine) => machine))
              .map((machine) => ({ machine, length: rng.int(1, 9) }))
          ),
        };
        const best = shortestByTaps(instance);
        expect(shortestEnd(instance)).toBe(best);
        // With a limit it says whether there is something earlier.
        expect(shortestEnd(instance, best)).toBe(best);
        expect(shortestEnd(instance, best + 1)).toBe(best);
        expect(shortestEnd(instance, best - 1)).toBe(best - 1);
      }
    }
  });
});
