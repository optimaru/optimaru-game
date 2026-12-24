// Round Trip: visit every stop once and come home; the shortest loop wins (the travelling salesman problem).
//
// The model is the example to copy for a new game: a seeded generator with a "fun" filter, an exact integer
// `evaluate`, the mapping to the engine's routing module (one vehicle, no capacity, no time windows) and
// the two moves a player polishes with, which are the engine's own: uncrossing two legs (2-opt) and moving
// one stop elsewhere in the order (relocate).
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';
import type { EngineScore, RoutingProblem, RoutingSolution } from '@/lib/engine/types';
import type { Evaluation, GameModel, Level } from '@/lib/game';
import type { Point } from '@/lib/geometry';
import { crossingPoint, distanceToSegment2, isqrt, segmentsCross } from '@/lib/geometry';
import { createRng } from '@/lib/rng';
import type { Rng } from '@/lib/rng';
import { text } from './text';

/** The field is FIELD x FIELD units; a unit is a tenth of a kilometre, so the map is 100 km across. */
export const FIELD = 1000;
/** Nothing is placed closer to the edge than this, so no mark is cut by the frame. */
const MARGIN = 70;

export interface RoundTripLevel extends Level {
  stops: number;
  /** No two marks are closer than this, in units: far enough to tell apart with a finger. */
  spacing: number;
}

export interface RoundTripInstance {
  /** How many stops there are; points has one more entry. */
  stops: number;
  /** points[0] is home, points[1..stops] are the stops. Integer coordinates in 0..FIELD, y down. */
  points: readonly Point[];
  /**
   * Row-major (stops + 1) x (stops + 1) distances in tenths of a kilometre: the straight line, rounded
   * down. These integers are what `evaluate` adds up and what the engine is given as its matrix.
   */
  matrix: readonly number[];
}

/** The stops in the order they are visited, from home. Each stop (1..stops) at most once. */
export interface RoundTripAnswer {
  order: readonly number[];
}

// Par is the best of eight short solves: a solve that is stuck stays stuck, and another seed is the better use of the
// same steps. How the numbers were found: docs/adding-a-game.md, "Choosing the par step limit".
const parSeeds = 8;
const levels: readonly RoundTripLevel[] = [
  { id: '10', stops: 10, spacing: 150, parSteps: 3_000, parSeeds, label: { en: '10 stops', ko: '지점 10개' } },
  {
    id: '18',
    stops: 18,
    spacing: 120,
    parSteps: 3_000,
    parSeeds,
    free: false,
    label: { en: '18 stops', ko: '지점 18개' },
  },
  { id: '25', stops: 25, spacing: 100, parSteps: 5_000, parSeeds, label: { en: '25 stops', ko: '지점 25개' } },
  { id: '40', stops: 40, spacing: 84, parSteps: 5_000, parSeeds, label: { en: '40 stops', ko: '지점 40개' } },
];

// ---------------------------------------------------------------------------------------------------------
// Distances and tours

function distance(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return isqrt(dx * dx + dy * dy);
}

function matrixOf(points: readonly Point[]): number[] {
  const n = points.length;
  const matrix = new Array<number>(n * n).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = distance(points[i] as Point, points[j] as Point);
      matrix[i * n + j] = d;
      matrix[j * n + i] = d;
    }
  }
  return matrix;
}

/** The leg between two points of an instance (0 is home). */
export function leg(instance: RoundTripInstance, a: number, b: number): number {
  return instance.matrix[a * (instance.stops + 1) + b] as number;
}

/** The length of home -> order... -> home. An empty order is 0. */
export function loopLength(instance: RoundTripInstance, order: readonly number[]): number {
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

/** True when two complete loops are the same way round or its reverse: the same legs, the same length. */
export function sameLoop(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((stop, i) => stop === b[i]) || a.every((stop, i) => stop === b[b.length - 1 - i]);
}

// ---------------------------------------------------------------------------------------------------------
// The moves

export interface Crossing {
  /** The two legs that cross, a < b (see nodeAt for how legs are numbered). */
  a: number;
  b: number;
  /** Where they cross, in field units. */
  x: number;
  y: number;
}

/** Every pair of legs of the loop that cross. A loop with a crossing is never the shortest. */
export function crossings(instance: RoundTripInstance, order: readonly number[]): Crossing[] {
  const found: Crossing[] = [];
  const legs = order.length + 1;
  const at = (position: number): Point => instance.points[nodeAt(order, position)] as Point;
  for (let a = 0; a < legs; a++) {
    for (let b = a + 2; b < legs; b++) {
      // The first and the last leg meet at home.
      if (a === 0 && b === legs - 1) continue;
      if (!segmentsCross(at(a), at(a + 1), at(b), at(b + 1))) continue;
      const point = crossingPoint(at(a), at(a + 1), at(b), at(b + 1));
      if (point) found.push({ a, b, x: point.x, y: point.y });
    }
  }
  return found;
}

/**
 * Uncrosses legs a and b (a < b) by reversing the stretch between them: the loop then goes straight from
 * the start of leg a to the start of leg b, and from the end of leg a to the end of leg b. This is the
 * move the engine calls 2-opt.
 */
export function uncross(order: readonly number[], a: number, b: number): number[] {
  const next = [...order];
  for (let i = a, j = b - 1; i < j; i++, j--) {
    const tmp = next[i] as number;
    next[i] = next[j] as number;
    next[j] = tmp;
  }
  return next;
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
export function moveNextTo(
  instance: RoundTripInstance,
  order: readonly number[],
  stop: number,
  target: number
): number[] {
  const rest = order.filter((other) => other !== stop);
  // target === 0 is home: just after leaving, or just before coming back.
  const index = target === 0 ? -1 : rest.indexOf(target);
  const before = target === 0 ? rest.length : index;
  const after = target === 0 ? 0 : index + 1;
  const first = moveIntoLeg(order, stop, before);
  const second = moveIntoLeg(order, stop, after);
  return loopLength(instance, second) < loopLength(instance, first) ? second : first;
}

/** The leg of the loop nearest to a point of the field: where a stop dragged to that point would go. */
export function nearestLeg(instance: RoundTripInstance, order: readonly number[], point: Point): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let e = 0; e <= order.length; e++) {
    const d = distanceToSegment2(
      point,
      instance.points[nodeAt(order, e)] as Point,
      instance.points[nodeAt(order, e + 1)] as Point
    );
    if (d < bestDistance) {
      bestDistance = d;
      best = e;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------------------
// The generator

/** The path a player draws by always going to the nearest stop not yet visited. */
export function nearestFirst(instance: RoundTripInstance): number[] {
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

/** Home and the stops on the outline of the board (their convex hull), the way round one walks it. */
function outlineOf(points: readonly Point[]): number[] {
  const sorted = points.map((_, node) => node);
  const at = (node: number): Point => points[node] as Point;
  sorted.sort((a, b) => at(a).x - at(b).x || at(a).y - at(b).y);
  // From left to right along one side, and back along the other: a node that the side would bend in at is not on it.
  const side = (nodes: readonly number[]): number[] => {
    const chain: number[] = [];
    for (const node of nodes) {
      while (chain.length > 1) {
        const [a, b, c] = [at(chain[chain.length - 2] as number), at(chain[chain.length - 1] as number), at(node)];
        if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0) break;
        chain.pop();
      }
      chain.push(node);
    }
    return chain.slice(0, -1);
  };
  return [...side(sorted), ...side([...sorted].reverse())];
}

/**
 * The loop most people see first: around the outline, with every other stop taken in where it adds the least, the
 * least first.
 */
export function outlineFirst(instance: RoundTripInstance): number[] {
  const loop = outlineOf(instance.points);
  const left = new Set(instance.points.keys());
  for (const node of loop) left.delete(node);
  while (left.size > 0) {
    let pick = 0;
    let place = 0;
    let least = Infinity;
    for (const node of left) {
      for (let e = 0; e < loop.length; e++) {
        const [from, to] = [loop[e] as number, loop[(e + 1) % loop.length] as number];
        const added = leg(instance, from, node) + leg(instance, node, to) - leg(instance, from, to);
        if (added < least) [pick, place, least] = [node, e + 1, added];
      }
    }
    loop.splice(place, 0, pick);
    left.delete(pick);
  }
  const home = loop.indexOf(0);
  return [...loop.slice(home + 1), ...loop.slice(0, home)];
}

/**
 * What moveIntoLeg(order, stop, legIndex) adds to the length of the loop; negative when the loop gets shorter.
 * Only the legs at the stop's old and new place change, so nothing else is added up.
 */
function moveChange(instance: RoundTripInstance, order: readonly number[], stop: number, legIndex: number): number {
  const at = order.indexOf(stop) + 1;
  const before = nodeAt(order, at - 1);
  const after = nodeAt(order, at + 1);
  // Legs are numbered in the loop without the stop: from its old place on, everything is one position earlier.
  const from = nodeAt(order, legIndex < at ? legIndex : legIndex + 1);
  const to = nodeAt(order, legIndex + 1 < at ? legIndex + 1 : legIndex + 2);
  const saved = leg(instance, before, stop) + leg(instance, stop, after) - leg(instance, before, after);
  return leg(instance, from, stop) + leg(instance, stop, to) - leg(instance, from, to) - saved;
}

/** What uncross(order, a, b) adds to the length of the loop. */
function uncrossChange(instance: RoundTripInstance, order: readonly number[], a: number, b: number): number {
  const [a1, a2, b1, b2] = [nodeAt(order, a), nodeAt(order, a + 1), nodeAt(order, b), nodeAt(order, b + 1)];
  return leg(instance, a1, b1) + leg(instance, a2, b2) - leg(instance, a1, a2) - leg(instance, b1, b2);
}

/**
 * A good loop found the way a patient player would: uncross and move single stops until neither helps.
 * Only the generator uses it, to tell a board with something to find from a dull one. It is not par.
 */
export function tidy(instance: RoundTripInstance, start: readonly number[]): number[] {
  let order = [...start];
  let improved = true;
  while (improved) {
    improved = false;
    const legs = order.length + 1;
    for (let a = 0; a < legs; a++) {
      for (let b = a + 2; b < legs; b++) {
        if (a === 0 && b === legs - 1) continue;
        if (uncrossChange(instance, order, a, b) < 0) {
          order = uncross(order, a, b);
          improved = true;
        }
      }
    }
    for (let stop = 1; stop <= instance.stops; stop++) {
      for (let e = 0; e < order.length; e++) {
        if (moveChange(instance, order, stop, e) < 0) {
          order = moveIntoLeg(order, stop, e);
          improved = true;
        }
      }
    }
  }
  return order;
}

function farEnough(points: readonly Point[], candidate: Point, spacing: number): boolean {
  for (const point of points) {
    const dx = point.x - candidate.x;
    const dy = point.y - candidate.y;
    if (dx * dx + dy * dy < spacing * spacing) return false;
  }
  return true;
}

/** One layout: home, then stops drawn partly around a few centres and partly anywhere. Null when crowded out. */
function layout(rng: Rng, level: RoundTripLevel): Point[] | null {
  const lo = MARGIN;
  const hi = FIELD - MARGIN;
  // Home sits inside the field, with stops on every side of it: wherever the path wanders, it has to come
  // back here, and which way to set out is the first decision of the board.
  const points: Point[] = [{ x: rng.int(300, 700), y: rng.int(300, 700) }];

  const centres: Array<Point & { reach: number }> = [];
  const centreCount = rng.int(2, 4);
  for (let tries = 0; centres.length < centreCount && tries < 200; tries++) {
    const centre = { x: rng.int(lo + 80, hi - 80), y: rng.int(lo + 80, hi - 80), reach: rng.int(120, 210) };
    if (farEnough(centres, centre, 300)) centres.push(centre);
  }
  // Out of 100 stops, how many belong to a centre: the rest are scattered.
  const gathered = rng.int(45, 70);

  for (let stop = 0; stop < level.stops; stop++) {
    let placed = false;
    for (let tries = 0; tries < 400 && !placed; tries++) {
      let candidate: Point;
      if (centres.length > 0 && rng.int(0, 99) < gathered) {
        const centre = rng.pick(centres);
        // The sum of two draws piles up near the centre and thins out towards its reach.
        const dx = rng.int(-centre.reach, centre.reach) + rng.int(-centre.reach, centre.reach);
        const dy = rng.int(-centre.reach, centre.reach) + rng.int(-centre.reach, centre.reach);
        candidate = { x: centre.x + Math.trunc(dx / 2), y: centre.y + Math.trunc(dy / 2) };
      } else {
        candidate = { x: rng.int(lo, hi), y: rng.int(lo, hi) };
      }
      if (candidate.x < lo || candidate.x > hi || candidate.y < lo || candidate.y > hi) continue;
      // Home is a bigger mark than a stop: it gets a little more room.
      if (!farEnough(points.slice(0, 1), candidate, Math.round(level.spacing * 1.2))) continue;
      if (!farEnough(points, candidate, level.spacing)) continue;
      points.push(candidate);
      placed = true;
    }
    if (!placed) return null;
  }
  return points;
}

/** How many layouts a seed may try before the best one so far is taken. */
const LAYOUT_TRIES = 200;
/**
 * A board is worth playing when both plans that come to mind miss: going to the nearest stop every time by at least
 * MIN_NEAREST percent, and going around the outline by at least MIN_OUTLINE. The second is a good plan. Without that
 * rule it was the shortest loop on every fourth daily board, and a careful player was done at first sight.
 */
const MIN_NEAREST = 10;
const MIN_OUTLINE = 1;

function instanceOf(points: readonly Point[]): RoundTripInstance {
  return { stops: points.length - 1, points, matrix: matrixOf(points) };
}

/** By how many percent the two plans are longer than the best loop that tidying them up leads to, rounded down. */
export function waste(instance: RoundTripInstance): { nearest: number; outline: number } {
  const plans = { nearest: nearestFirst(instance), outline: outlineFirst(instance) };
  const tidied = Object.values(plans).map((order) => loopLength(instance, tidy(instance, order)));
  const best = Math.min(...tidied);
  const over = (order: readonly number[]): number => Math.floor(((loopLength(instance, order) - best) * 100) / best);
  return { nearest: over(plans.nearest), outline: over(plans.outline) };
}

function generate(seed: string, level: RoundTripLevel): RoundTripInstance {
  let best: RoundTripInstance | null = null;
  let bestWorth = -1;
  for (let attempt = 0; attempt < LAYOUT_TRIES; attempt++) {
    const points = layout(createRng(`${seed}#${attempt}`), level);
    if (points === null) continue;
    const instance = instanceOf(points);
    const { nearest, outline } = waste(instance);
    if (nearest >= MIN_NEAREST && outline >= MIN_OUTLINE) return instance;
    const worth = Math.min(nearest / MIN_NEAREST, outline / MIN_OUTLINE);
    if (worth > bestWorth) {
      best = instance;
      bestWorth = worth;
    }
  }
  if (best) return best;
  // Never reached with the spacings above (a test makes 250 boards of every size); a grid is the
  // fallback that cannot fail.
  const side = Math.ceil(Math.sqrt(level.stops + 1));
  const step = Math.floor((FIELD - 2 * MARGIN) / side);
  const points: Point[] = [];
  for (let i = 0; i <= level.stops; i++) {
    points.push({ x: MARGIN + step * (i % side) + (step >> 1), y: MARGIN + step * Math.floor(i / side) + (step >> 1) });
  }
  return instanceOf(points);
}

// ---------------------------------------------------------------------------------------------------------
// Scoring and the engine

function evaluate(instance: RoundTripInstance, answer: RoundTripAnswer): Evaluation {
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

function readAnswer(instance: RoundTripInstance, raw: unknown): RoundTripAnswer | null {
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

function toProblem(instance: RoundTripInstance, keep?: RoundTripAnswer): RoutingProblem {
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

function format(value: number, lang: Lang): string {
  return `${formatNumber(lang, value / 10, 1)} km`;
}

export const model: GameModel<RoundTripInstance, RoundTripAnswer, 'routing', RoundTripLevel> = {
  id: 'round-trip',
  module: 'routing',
  levels,
  dailyLevel: '18',
  generate,
  emptyAnswer: () => ({ order: [] }),
  readAnswer,
  evaluate,
  better: 'lower',
  format,
  toProblem,
  toSolution: (_instance, answer): RoutingSolution => ({ routes: [[...answer.order]], unassigned: [] }),
  fromSolution: (_instance, solution): RoundTripAnswer => ({ order: [...(solution.routes[0] ?? [])] }),
  // The engine counts a distance as a cost: its soft score is minus the loop length.
  valueOf: (score: EngineScore) => (score.hard === 0 && score.medium === 0 ? 0 - score.soft : null),
  // Every stop is one decision, in the order of the loop.
  decisions: {
    count: (_instance, { order }) => order.length,
    first: (_instance, { order }, k) => ({ order: order.slice(0, k) }),
  },
  text,
};
