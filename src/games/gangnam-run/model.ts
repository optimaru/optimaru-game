// Gangnam Run: Round Trip on real roads. A leg is the time OSRM gives for the drive, so there and back differ: one-way
// streets, turns that are not allowed, and a car that has to arrive on the side of the road the place is on.
import type { Lang } from '@/i18n';
import type { GameModel, Level } from '@/lib/game';
import type { Point } from '@/lib/geometry';
import { distance2, distanceToSegment2 } from '@/lib/geometry';
import type { Loop, LoopAnswer } from '@/lib/loop';
import { leg, loopLength, loopModel, moveIntoLeg, nearestFirst, nodeAt } from '@/lib/loop';
import { createRng } from '@/lib/rng';
import type { Rng } from '@/lib/rng';
import { city } from './city';
import { text } from './text';

export interface GangnamRunLevel extends Level {
  stops: number;
  /** No two marks are closer than this, in units of the board: far enough to tell apart with a finger. */
  spacing: number;
}

/** The matrix is in whole seconds. */
export interface GangnamRunInstance extends Loop {
  /** Which places of the city home and the stops are. */
  places: readonly number[];
}

const parSeeds = 8;
const levels: readonly GangnamRunLevel[] = [
  { id: '8', stops: 8, spacing: 140, parSteps: 3_000, parSeeds, label: { en: '8 stops', ko: '지점 8개' } },
  { id: '14', stops: 14, spacing: 115, parSteps: 3_000, parSeeds, label: { en: '14 stops', ko: '지점 14개' } },
  { id: '22', stops: 22, spacing: 85, parSteps: 5_000, parSeeds, label: { en: '22 stops', ko: '지점 22개' } },
];

/** The leg of the loop whose drive passes nearest to a point of the board: where a stop dragged there would go. */
export function nearestLeg(instance: GangnamRunInstance, order: readonly number[], point: Point): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let e = 0; e <= order.length; e++) {
    const line = driveOf(instance, nodeAt(order, e), nodeAt(order, e + 1));
    for (let i = 1; i < line.length; i++) {
      const d = distanceToSegment2(point, line[i - 1]!, line[i]!);
      if (d < bestDistance) {
        bestDistance = d;
        best = e;
      }
    }
  }
  return best;
}

/** The drive between two stops of a puzzle, on the board. */
export function driveOf(instance: GangnamRunInstance, a: number, b: number): readonly Point[] {
  return city().drive(instance.places[a]!, instance.places[b]!);
}

// ---------------------------------------------------------------------------------------------------------
// The generator

/**
 * A good loop found the way a patient player would: turn stretches around and move single stops until neither helps.
 * There and back differ, so every change is added up in full.
 */
export function tidy(instance: Loop, start: readonly number[]): number[] {
  let order = [...start];
  let length = loopLength(instance, order);
  const n = order.length;
  for (let improved = true; improved;) {
    improved = false;
    const take = (next: number[]): void => {
      const changed = loopLength(instance, next);
      if (changed >= length) return;
      [order, length, improved] = [next, changed, true];
    };
    for (let a = 0; a < n - 1; a++) {
      for (let b = a + 1; b < n; b++) {
        take([...order.slice(0, a), ...order.slice(a, b + 1).reverse(), ...order.slice(b + 1)]);
      }
    }
    for (let stop = 1; stop <= n; stop++) {
      for (let e = 0; e < n; e++) take(moveIntoLeg(order, stop, e));
    }
  }
  return order;
}

/** The same stops with straight lines for legs: what the map looks like to somebody who does not think of the roads. */
function asTheCrowFlies(instance: Loop): Loop {
  const matrix = instance.points.flatMap((a) => instance.points.map((b) => Math.round(Math.sqrt(distance2(a, b)))));
  return { ...instance, matrix };
}

/** The loop that looks shortest on the map, driven the better way round. */
export function shortestLooking(instance: Loop): number[] {
  const flat = asTheCrowFlies(instance);
  const order = tidy(flat, nearestFirst(flat));
  const back = [...order].reverse();
  return loopLength(instance, back) < loopLength(instance, order) ? back : order;
}

/** By how many percent the two plans that come to mind take longer than the best loop that tidying them leads to. */
export function waste(instance: Loop): { nearest: number; looks: number } {
  const plans = { nearest: nearestFirst(instance), looks: shortestLooking(instance) };
  const best = Math.min(...Object.values(plans).map((order) => loopLength(instance, tidy(instance, order))));
  const over = (order: readonly number[]): number => Math.floor(((loopLength(instance, order) - best) * 100) / best);
  return { nearest: over(plans.nearest), looks: over(plans.looks) };
}

/** Home at a station somewhere in the middle, then places from all over, each far enough from the others. */
function pick(rng: Rng, level: GangnamRunLevel): number[] | null {
  const { places } = city();
  const far = (a: number, b: number, spacing: number): boolean =>
    distance2(places[a]!.point, places[b]!.point) >= spacing * spacing;
  const all = places.map((_, i) => i);
  const middle = all.filter((i) => {
    const { station, point } = places[i]!;
    return station && point.x >= 250 && point.x <= 750 && point.y >= 250 && point.y <= 750;
  });
  const chosen = [rng.pick(middle)];
  for (const place of rng.shuffle(all)) {
    if (chosen.length > level.stops) break;
    if (!far(place, chosen[0]!, Math.round(level.spacing * 1.2))) continue;
    if (chosen.every((other) => far(place, other, level.spacing))) chosen.push(place);
  }
  return chosen.length > level.stops ? chosen : null;
}

function instanceOf(places: readonly number[]): GangnamRunInstance {
  const { places: all, seconds } = city();
  return {
    stops: places.length - 1,
    points: places.map((place) => all[place]!.point),
    matrix: places.flatMap((a) => places.map((b) => (a === b ? 0 : seconds[a * all.length + b]!))),
    places,
  };
}

/** How many picks a seed may try before the best one so far is taken. */
const TRIES = 200;
/**
 * A board is worth playing when going to the nearest stop every time costs at least MIN_NEAREST percent, and the loop
 * that looks shortest on the map at least MIN_LOOKS: that one is the plan to beat here, and only the roads say why.
 */
const MIN_NEAREST = 10;
const MIN_LOOKS = 3;

function generate(seed: string, level: GangnamRunLevel): GangnamRunInstance {
  let best: GangnamRunInstance | null = null;
  let bestWorth = -1;
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const places = pick(createRng(`${seed}#${attempt}`), level);
    if (places === null) continue;
    const instance = instanceOf(places);
    const { nearest, looks } = waste(instance);
    if (nearest >= MIN_NEAREST && looks >= MIN_LOOKS) return instance;
    const worth = Math.min(nearest / MIN_NEAREST, looks / MIN_LOOKS);
    if (worth > bestWorth) [best, bestWorth] = [instance, worth];
  }
  // A test makes boards of every size: the places are spread widely enough for each of them.
  if (!best) throw new Error(`no ${level.stops} places of the city are far enough apart`);
  return best;
}

// ---------------------------------------------------------------------------------------------------------
// The model

/** "41 min 20 s": the time of a loop or of a part of it. */
export function format(value: number, lang: Lang): string {
  const minutes = Math.floor(value / 60);
  const seconds = value % 60;
  const words = lang === 'ko' ? { m: '분', s: '초' } : { m: '\u00a0min', s: '\u00a0s' };
  if (minutes === 0) return `${seconds}${words.s}`;
  return seconds === 0 ? `${minutes}${words.m}` : `${minutes}${words.m} ${seconds}${words.s}`;
}

/** The drive from one stop to another, in seconds. */
export const drivingTime = leg;

export const model: GameModel<GangnamRunInstance, LoopAnswer, 'routing', GangnamRunLevel> = {
  ...loopModel,
  id: 'gangnam-run',
  levels,
  dailyLevel: '14',
  generate,
  format,
  text,
};
