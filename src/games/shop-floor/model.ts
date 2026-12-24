// Shop Floor: a few jobs, a few machines, and one question over and over: whose turn is it? (Job shop scheduling.)
//
// Time is counted in units of ten minutes, and the number of the game is how long it takes until everything is done.
// How a list of turns becomes a plan is in plan.ts, how a board is made in generate.ts; this file is the game's
// contract with the shell and the engine.
import type { Lang } from '@/i18n';
import type { EngineScore, JobShopProblem, JobShopSolution } from '@/lib/engine/types';
import type { Evaluation, GameModel, Level } from '@/lib/game';
import type { Shape } from './generate';
import { makeShop } from './generate';
import type { ShopFloorAnswer, ShopFloorInstance } from './plan';
import { planOf, sortedOrder, stepCount } from './plan';
import { text } from './text';

export interface ShopFloorLevel extends Level, Shape {}

// Par: another seed finds what more steps do not, so it is the best of eight short solves. Against the proven best plan
// (`shortestEnd`), 300 boards a level: it is that good on every board of 3x3, 5x4 and 6x5 and on 299 of 4x4. On the one
// it misses, few seeds get there with ten times the steps, though a person can: the best plan is two swaps away from a
// textbook one. One seed alone misses up to 12 of 300. The eight solves take 60, 85, 225 and 590 ms of one core under Node.
const levels: readonly ShopFloorLevel[] = [
  level('3x3', { jobs: 3, machines: 3, within: 3, late: 30, parSteps: 5_000 }),
  level('4x4', { jobs: 4, machines: 4, within: 3, late: 25, parSteps: 5_000 }),
  level('5x4', { jobs: 5, machines: 4, within: 2, late: 25, parSteps: 10_000 }),
  level('6x5', { jobs: 6, machines: 5, within: 1, late: 25, parSteps: 20_000 }),
];

function level(id: string, shape: Shape & { parSteps: number }): ShopFloorLevel {
  return { id, ...shape, parSeeds: 8, label: { en: `${shape.jobs} jobs`, ko: `작업 ${shape.jobs}개` } };
}

/** The name of a job: A, B, C ... */
export function jobName(job: number): string {
  return String.fromCharCode(65 + job);
}

/** A length of time in words: 38 units are "6 h 20 min". */
export function format(value: number, lang: Lang): string {
  const hours = Math.floor(value / 6);
  const minutes = (value % 6) * 10;
  const parts = [];
  if (hours > 0) parts.push(lang === 'ko' ? `${hours}시간` : `${hours} h`);
  if (minutes > 0 || hours === 0) parts.push(lang === 'ko' ? `${minutes}분` : `${minutes} min`);
  return parts.join(' ');
}

function evaluate(instance: ShopFloorInstance, answer: ShopFloorAnswer): Evaluation {
  const total = stepCount(instance);
  const { blocks, end } = planOf(instance, answer);
  // Whatever the order, the plan works: nothing on this floor can be done wrong, only late.
  return {
    complete: blocks.length === total,
    valid: true,
    value: end,
    broken: [],
    progress: { done: blocks.length, total },
  };
}

function readAnswer(instance: ShopFloorInstance, raw: unknown): ShopFloorAnswer | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { order, waits } = raw as { order?: unknown; waits?: unknown };
  if (!Array.isArray(order)) return null;
  const left = instance.jobs.map((steps) => steps.length);
  const jobs: number[] = [];
  for (const job of order as unknown[]) {
    if (typeof job !== 'number' || !Number.isInteger(job) || !((left[job] ?? 0) > 0)) return null;
    left[job] = (left[job] as number) - 1;
    jobs.push(job);
  }
  if (waits === undefined) return { order: jobs };
  // Only a whole plan of the engine has waits, and it has a reason for them: there is one, and none is endless.
  if (!Array.isArray(waits) || waits.length !== jobs.length || left.some((steps) => steps > 0)) return null;
  const work = instance.jobs.flat().reduce((sum, { length }) => sum + length, 0);
  let longest = 0;
  for (const wait of waits as unknown[]) {
    if (typeof wait !== 'number' || !Number.isInteger(wait) || wait < 0 || wait > work) return null;
    longest = Math.max(longest, wait);
  }
  return longest === 0 ? null : { order: jobs, waits: [...(waits as number[])] };
}

/** Per step: when it begins, or -1 while it has no place. */
function startsOf(instance: ShopFloorInstance, answer: ShopFloorAnswer): number[] {
  const start = new Array<number>(stepCount(instance)).fill(-1);
  for (const block of planOf(instance, answer).blocks) start[block.id] = block.start;
  return start;
}

function toProblem(instance: ShopFloorInstance, keep?: ShopFloorAnswer): JobShopProblem {
  const { machines, jobs } = instance;
  return {
    machines,
    operations: jobs.flatMap((steps, job) => steps.map(({ machine, length }) => ({ job, machine, duration: length }))),
    // The engine puts what is open behind what is fixed on its machine, never into a gap before it: the rule of the board.
    ...(keep && keep.order.length > 0 && { fixed: startsOf(instance, keep) }),
  };
}

function toSolution(instance: ShopFloorInstance, answer: ShopFloorAnswer): JobShopSolution {
  return { start: startsOf(instance, answer) };
}

/**
 * The engine says when every step begins, the game whose turn it is: the steps by their starts. Played like that a plan
 * can only end when the engine said, or earlier, for the engine does not always push everything to the left on its way
 * to a good answer. An answer that would end earlier keeps the engine's waits, so that the board shows the plan
 * the engine had and the number is the one it stated.
 */
function fromSolution(instance: ShopFloorInstance, { start }: JobShopSolution): ShopFloorAnswer {
  const steps = instance.jobs.flatMap((list, job) => list.map((step) => ({ ...step, job })));
  const ids = steps.map((_, id) => id).sort((a, b) => (start[a] as number) - (start[b] as number) || a - b);
  const order = ids.map((id) => (steps[id] as { job: number }).job);
  const plan = planOf(instance, { order });
  const end = Math.max(...steps.map(({ length }, id) => (start[id] as number) + length));
  if (plan.end >= end) return { order: sortedOrder(plan) };
  const jobFree = instance.jobs.map(() => 0);
  const machineFree = new Array<number>(instance.machines).fill(0);
  const waits = ids.map((id) => {
    const { job, machine, length } = steps[id] as { job: number; machine: number; length: number };
    const ready = Math.max(jobFree[job] as number, machineFree[machine] as number);
    jobFree[job] = machineFree[machine] = (start[id] as number) + length;
    return (start[id] as number) - ready;
  });
  return { order, waits };
}

export const model: GameModel<ShopFloorInstance, ShopFloorAnswer, 'jobshop', ShopFloorLevel> = {
  id: 'shop-floor',
  module: 'jobshop',
  levels,
  dailyLevel: '4x4',
  generate: makeShop,
  emptyAnswer: () => ({ order: [] }),
  readAnswer,
  evaluate,
  better: 'lower',
  format,
  toProblem,
  toSolution,
  fromSolution,
  // The engine counts a machine that is booked twice as hard, and the time until the last step ends as soft.
  valueOf: (score: EngineScore) => (score.hard === 0 && score.medium === 0 ? 0 - score.soft : null),
  // The steps in the order they were given out. The waits of an answer of the engine belong to all of it.
  decisions: {
    count: (_instance, { order }) => order.length,
    first: (_instance, answer, k) => (k < answer.order.length ? { order: answer.order.slice(0, k) } : answer),
  },
  text,
};
