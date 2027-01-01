// Dispatch: a few couriers, a day of orders with promises, and the least driving that keeps every promise (vehicle
// routing with time windows).
//
// The unit of everything is a minute. The drive between two doors is a whole number of minutes and is also the cost, so
// the number of the game is time behind the wheel, and a person can check every arrival on the board in their head. How
// a day is worked out is in plan.ts, how a board is made in generate.ts; this file is the game's contract with the shell
// and the engine.
import type { Lang } from '@/i18n';
import type { EngineScore, RoutingProblem, RoutingSolution } from '@/lib/engine/types';
import type { BrokenRule, Evaluation, GameModel, Level } from '@/lib/game';
import { makeBoard } from './generate';
import type { DispatchAnswer, DispatchInstance } from './plan';
import { firstOf, roundOf } from './plan';
import { text } from './text';

export interface DispatchLevel extends Level {
  orders: number;
  couriers: number;
  spacing: number;
}

// How the par step limits are chosen: docs/adding-a-game.md, "Choosing the par step limit". engine.test.ts compares par
// with the exact optimum on small boards.
const levels: readonly DispatchLevel[] = [
  { id: '8', orders: 8, couriers: 2, spacing: 170, parSteps: 5_000, label: { en: '8 orders', ko: '주문 8건' } },
  {
    id: '12',
    orders: 12,
    couriers: 3,
    spacing: 145,
    parSteps: 5_000,
    parSeeds: 2,
    free: false,
    label: { en: '12 orders', ko: '주문 12건' },
  },
  {
    id: '18',
    orders: 18,
    couriers: 4,
    spacing: 118,
    parSteps: 5_000,
    parSeeds: 4,
    label: { en: '18 orders', ko: '주문 18건' },
  },
  {
    id: '30',
    orders: 30,
    couriers: 5,
    spacing: 88,
    parSteps: 5_000,
    parSeeds: 4,
    label: { en: '30 orders', ko: '주문 30건' },
  },
];

/** The name of a courier: A, B, C ... */
export function courierName(courier: number): string {
  return String.fromCharCode(65 + courier);
}

function evaluate(instance: DispatchInstance, answer: DispatchAnswer): Evaluation {
  const seen = new Set<number>();
  for (const order of answer.routes.flat()) {
    if (!Number.isInteger(order) || order < 1 || order > instance.orders || seen.has(order)) {
      const twice = { en: 'An order is on the plan twice.', ko: '같은 주문이 두 번 들어 있습니다.' };
      return { complete: false, valid: false, value: null, broken: [{ rule: 'once', text: twice }] };
    }
    seen.add(order);
  }
  let value = 0;
  const broken: BrokenRule[] = [];
  answer.routes.forEach((route, courier) => {
    if (route.length === 0) return;
    const round = roundOf(instance, route);
    const name = courierName(courier);
    value += round.drive;
    round.visits.forEach(({ late }, i) => {
      if (late === 0) return;
      const stop = `${name}${i + 1}`;
      broken.push({
        rule: 'late',
        text: { en: `${stop} is ${late} min late`, ko: `${stop} 배달이 ${late}분 늦습니다` },
      });
    });
    if (round.over > 0) {
      broken.push({
        rule: 'overload',
        text: { en: `${name} has no room for ${round.over}`, ko: `${name}의 짐이 ${round.over}개 넘칩니다` },
      });
    }
    if (round.overtime > 0) {
      broken.push({
        rule: 'closing',
        text: {
          en: `${name} is back ${round.overtime} min after closing`,
          ko: `${name}의 복귀가 마감보다 ${round.overtime}분 늦습니다`,
        },
      });
    }
  });
  return {
    complete: seen.size === instance.orders,
    valid: broken.length === 0,
    value,
    broken,
    progress: { done: seen.size, total: instance.orders },
  };
}

function readAnswer(instance: DispatchInstance, raw: unknown): DispatchAnswer | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { routes } = raw as { routes?: unknown };
  if (!Array.isArray(routes) || routes.length !== instance.couriers) return null;
  const seen = new Set<number>();
  const read: number[][] = [];
  for (const route of routes as unknown[]) {
    if (!Array.isArray(route) || route.length > instance.orders) return null;
    for (const order of route as unknown[]) {
      if (typeof order !== 'number' || !Number.isInteger(order) || order < 1 || order > instance.orders) return null;
      if (seen.has(order)) return null;
      seen.add(order);
    }
    read.push([...(route as number[])]);
  }
  return { routes: read };
}

function toProblem(instance: DispatchInstance, keep?: DispatchAnswer): RoutingProblem {
  return {
    nodeCount: instance.orders + 1,
    matrix: instance.matrix,
    demand: instance.load,
    ready: instance.ready,
    due: instance.due,
    service: instance.load.map((_, node) => (node === 0 ? 0 : instance.service)),
    vehicles: instance.couriers,
    capacity: instance.capacity,
    // What the couriers have been given already: their routes begin with exactly this.
    ...(keep?.routes.some((route) => route.length > 0) && { fixed: keep.routes }),
  };
}

function missing(instance: DispatchInstance, answer: DispatchAnswer): number[] {
  const placed = new Set(answer.routes.flat());
  return Array.from({ length: instance.orders }, (_, i) => i + 1).filter((order) => !placed.has(order));
}

/** "3 h 06 min" / "3시간 6분"; "1 h 00 min" / "1시간". The spaces do not break: it is one number. */
export function duration(minutes: number, lang: Lang): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (lang === 'ko') return hours === 0 ? `${rest}분` : rest === 0 ? `${hours}시간` : `${hours}시간\u00a0${rest}분`;
  const words = hours === 0 ? `${rest} min` : `${hours} h ${String(rest).padStart(2, '0')} min`;
  return words.replaceAll(' ', '\u00a0');
}

export const model: GameModel<DispatchInstance, DispatchAnswer, 'routing', DispatchLevel> = {
  id: 'dispatch',
  module: 'routing',
  levels,
  dailyLevel: '12',
  generate: (seed, level) => makeBoard(seed, level),
  emptyAnswer: (instance) => ({ routes: Array.from({ length: instance.couriers }, () => []) }),
  readAnswer,
  evaluate,
  better: 'lower',
  format: duration,
  toProblem,
  toSolution: (instance, answer): RoutingSolution => ({
    routes: answer.routes.map((route) => [...route]),
    unassigned: missing(instance, answer),
  }),
  fromSolution: (_instance, solution): DispatchAnswer => ({ routes: solution.routes.map((route) => [...route]) }),
  // The engine counts driving as a cost, on its soft level; lateness, overload and a late return are hard, and an order
  // that is left out is medium.
  valueOf: (score: EngineScore) => (score.hard === 0 && score.medium === 0 ? 0 - score.soft : null),
  // Every order is one decision, by the clock: what has been delivered by some moment of the day stays, and the rest of the day
  // is planned again.
  decisions: { count: (_instance, { routes }) => routes.flat().length, first: firstOf },
  text,
};

/**
 * A board as plain data, the way benchmark files and solvers write this problem: vehicle routing with time windows. Every
 * number is a whole minute or a parcel, and times count from the opening of the depot.
 */
export interface BoardData {
  /** Customers are 1..n; node 0 is the depot. */
  n: number;
  /** Per node, in units of the map, y down. The matrix is what counts: it holds the drives rounded up to minutes. */
  x: number[];
  y: number[];
  /** Per node. The depot has none. */
  demand: number[];
  /** Per node: the earliest and the latest start of service. For the depot: 0, and when everybody must be back. */
  ready: number[];
  due: number[];
  /** Per node. The depot has none. */
  service: number[];
  capacity: number;
  /** The most routes a plan may have. */
  vehicles: number;
  /** Row-major (n + 1) x (n + 1): minutes from node to node, which are both the travel time and the cost. */
  matrix: number[];
}

/** The puzzle as plain data, for a page or a program that knows nothing of this game. */
export function boardData(instance: DispatchInstance): BoardData {
  const { orders, couriers, capacity, open, points, load, ready, due, matrix } = instance;
  return {
    n: orders,
    x: points.map((point) => point.x),
    y: points.map((point) => point.y),
    demand: [...load],
    ready: ready.map((time) => time - open),
    due: due.map((time) => time - open),
    service: load.map((_, node) => (node === 0 ? 0 : instance.service)),
    capacity,
    vehicles: couriers,
    matrix: [...matrix],
  };
}

/**
 * The board that a level and a seed name (BoardRef, src/lib/board.ts), as plain data; null when there is no such level.
 * The Lab opens a board by them: lab/?board=<level>:<seed>.
 */
export function readBoardData(level: string, seed: string): BoardData | null {
  const found = levels.find((one) => one.id === level);
  return found && seed !== '' ? boardData(makeBoard(seed, found)) : null;
}
