// A loop through stops: the board and the arithmetic of the games in which one vehicle visits every stop once and comes
// home. The legs are a matrix of whole numbers, and there and back need not be the same.
import type { RoutingProblem, RoutingSolution } from '@/lib/engine/types';
import type { Evaluation, GameModel } from '@/lib/game';
import type { Point } from '@/lib/geometry';

export interface Loop {
  /** How many stops there are; points has one more entry. */
  stops: number;
  /** points[0] is home, points[1..stops] are the stops, in the units of the board, y down. */
  points: readonly Point[];
  /** Row-major (stops + 1) x (stops + 1): matrix[a * (stops + 1) + b] is the leg from a to b. */
  matrix: readonly number[];
}

/** The stops in the order they are visited, from home. Each stop (1..stops) at most once. */
export interface LoopAnswer {
  order: readonly number[];
}

/** The leg between two points of an instance (0 is home). */
export function leg(instance: Loop, a: number, b: number): number {
  return instance.matrix[a * (instance.stops + 1) + b] as number;
}

/** The length of home -> order... -> home. An empty order is 0. */
export function loopLength(instance: Loop, order: readonly number[]): number {
  let total = 0;
  let at = 0;
  for (const stop of order) {
    total += leg(instance, at, stop);
    at = stop;
  }
  return total + leg(instance, at, 0);
}

/**
 * The point at a position of the loop: position 0 and position order.length + 1 are home, position k is
 * the k-th stop visited. Leg e of a loop joins positions e and e + 1, so a loop has order.length + 1 legs.
 */
export function nodeAt(order: readonly number[], position: number): number {
  return position === 0 || position === order.length + 1 ? 0 : (order[position - 1] as number);
}

/**
 * Takes the stop out of the loop and puts it into a leg of what remains: leg e of the loop without the
 * stop (0..order.length - 1). The engine calls this move relocate.
 */
export function moveIntoLeg(order: readonly number[], stop: number, legIndex: number): number[] {
  const rest = order.filter((other) => other !== stop);
  const at = Math.max(0, Math.min(rest.length, legIndex));
  return [...rest.slice(0, at), stop, ...rest.slice(at)];
}

/** Moves the stop next to another one, before or after it, whichever makes the shorter loop. */
export function moveNextTo(instance: Loop, order: readonly number[], stop: number, target: number): number[] {
  const rest = order.filter((other) => other !== stop);
  // target === 0 is home: just after leaving, or just before coming back.
  const index = target === 0 ? -1 : rest.indexOf(target);
  const before = target === 0 ? rest.length : index;
  const after = target === 0 ? 0 : index + 1;
  const first = moveIntoLeg(order, stop, before);
  const second = moveIntoLeg(order, stop, after);
  return loopLength(instance, second) < loopLength(instance, first) ? second : first;
}

/** The path a player draws by always going to the nearest stop not yet visited. */
export function nearestFirst(instance: Loop): number[] {
  const left: number[] = [];
  for (let stop = 1; stop <= instance.stops; stop++) left.push(stop);
  const order: number[] = [];
  let at = 0;
  while (left.length > 0) {
    let pick = 0;
    for (let i = 1; i < left.length; i++) {
      if (leg(instance, at, left[i] as number) < leg(instance, at, left[pick] as number)) pick = i;
    }
    at = left[pick] as number;
    order.push(at);
    left.splice(pick, 1);
  }
  return order;
}

export function evaluate(instance: Loop, answer: LoopAnswer): Evaluation {
  const { order } = answer;
  const seen = new Set<number>();
  let valid = true;
  for (const stop of order) {
    if (!Number.isInteger(stop) || stop < 1 || stop > instance.stops || seen.has(stop)) valid = false;
    seen.add(stop);
  }
  if (!valid) {
    return {
      complete: false,
      valid: false,
      value: null,
      broken: [{ rule: 'once', text: { en: 'A stop is visited twice.', ko: '같은 지점을 두 번 지납니다.' } }],
    };
  }
  return {
    complete: order.length === instance.stops,
    valid: true,
    // While the loop is being drawn, the number is the way so far plus the way home from where it stands.
    value: loopLength(instance, order),
    broken: [],
    progress: { done: order.length, total: instance.stops },
  };
}

export function readAnswer(instance: Loop, raw: unknown): LoopAnswer | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const order = (raw as { order?: unknown }).order;
  if (!Array.isArray(order) || order.length > instance.stops) return null;
  const seen = new Set<number>();
  for (const stop of order) {
    if (typeof stop !== 'number' || !Number.isInteger(stop) || stop < 1 || stop > instance.stops || seen.has(stop)) {
      return null;
    }
    seen.add(stop);
  }
  return { order: order as number[] };
}

export function toProblem(instance: Loop, keep?: LoopAnswer): RoutingProblem {
  const nodeCount = instance.stops + 1;
  let longest = 0;
  for (const d of instance.matrix) longest = Math.max(longest, d);
  // No stop has a deadline: every one is "due" after the longest loop there could be.
  const never = longest * (nodeCount + 1) + 1;
  const zeros = new Array<number>(nodeCount).fill(0);
  const due = new Array<number>(nodeCount).fill(never);
  due[0] = 0;
  return {
    nodeCount,
    matrix: instance.matrix,
    demand: zeros,
    ready: zeros,
    due,
    service: zeros,
    vehicles: 1,
    capacity: 1,
    // The loop begins with the stops that are decided already, in their order.
    ...(keep && keep.order.length > 0 && { fixed: [keep.order] }),
  };
}

/** The parts of a game's model that are the same for every loop. */
export const loopModel = {
  module: 'routing',
  emptyAnswer: () => ({ order: [] }),
  readAnswer,
  evaluate,
  better: 'lower',
  toProblem,
  toSolution: (_instance, answer): RoutingSolution => ({ routes: [[...answer.order]], unassigned: [] }),
  fromSolution: (_instance, solution): LoopAnswer => ({ order: [...(solution.routes[0] ?? [])] }),
  // The engine counts a distance as a cost: its soft score is minus the length of the loop.
  valueOf: (score) => (score.hard === 0 && score.medium === 0 ? 0 - score.soft : null),
  // Every stop is one decision, in the order of the loop.
  decisions: {
    count: (_instance, { order }) => order.length,
    first: (_instance, { order }, k) => ({ order: order.slice(0, k) }),
  },
} satisfies Partial<GameModel<Loop, LoopAnswer, 'routing'>>;
