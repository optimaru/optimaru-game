// Carry-On: one bag, one weight limit, more things than fit; the bag worth the most points wins (the knapsack
// problem).
//
// The generator throws boards away until it has one worth playing: the obvious ways to pack must fall short of the
// best bag, by a little, and a few exchanges must be enough to get from one to the other. To know the best bag it
// works it out exactly, by dynamic programming (`bestBag`), which is quick at this size. That is a check of the
// board and not the opponent: par is what the engine finds.
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';
import type { EngineScore, KnapsackProblem, KnapsackSolution } from '@/lib/engine/types';
import type { Evaluation, GameModel, Level } from '@/lib/game';
import { createRng } from '@/lib/rng';
import type { Rng } from '@/lib/rng';
import { text } from './text';
import type { ThingKind } from './things';
import { thingKinds, things } from './things';

export interface CarryOnLevel extends Level {
  /** How many things lie on the table. */
  things: number;
  /**
   * How far behind the best bag, in percent of its value, the bag may be that takes the most value per kilo first
   * (`perKilo`) and the one that takes the most valuable things first (`dearest`): at least, at most.
   */
  perKilo: readonly [number, number];
  dearest: readonly [number, number];
}

export interface TableThing {
  kind: ThingKind;
  /** In steps of 100 g. */
  weight: number;
  /** In points. */
  value: number;
}

export interface CarryOnInstance {
  /** What lies on the table. A thing is named by its place in this list. */
  things: readonly TableThing[];
  /** What the bag may weigh, in steps of 100 g. */
  limit: number;
}

export interface CarryOnAnswer {
  /** The things in the bag, in the order they were put in. */
  taken: readonly number[];
  /**
   * Whether the bag has been full once: within the limit, with nothing left on the table that would still fit.
   * From then on every change is a change of a finished answer, also while there is room again.
   */
  closed: boolean;
}

// Par: with 20,000 steps the engine finds the best bag (`bestBag`) on every one of 400 boards with 10 things, 1,000
// with 14 and 400 with 20, about 25 ms of work; the last improvement ever came at step 5,648, 10,096 and 8,785. With
// 5,000 steps it misses 1 board in 80 with 14 things and 1 in 27 with 20.
const levels: readonly CarryOnLevel[] = [
  {
    id: '10',
    things: 10,
    perKilo: [3, 12],
    dearest: [3, 15],
    parSteps: 20_000,
    label: { en: '10 things', ko: '물건 10개' },
  },
  {
    id: '14',
    things: 14,
    perKilo: [3, 9],
    dearest: [3, 14],
    parSteps: 20_000,
    label: { en: '14 things', ko: '물건 14개' },
  },
  {
    id: '20',
    things: 20,
    perKilo: [2, 8],
    dearest: [3, 14],
    parSteps: 20_000,
    label: { en: '20 things', ko: '물건 20개' },
  },
];

// ---------------------------------------------------------------------------------------------------------
// Bags

export function weightOf(instance: CarryOnInstance, taken: readonly number[]): number {
  let total = 0;
  for (const thing of taken) total += (instance.things[thing] as TableThing).weight;
  return total;
}

export function valueOfBag(instance: CarryOnInstance, taken: readonly number[]): number {
  let total = 0;
  for (const thing of taken) total += (instance.things[thing] as TableThing).value;
  return total;
}

/** What the bag could still carry; negative when it is over the limit. */
export function roomLeft(instance: CarryOnInstance, taken: readonly number[]): number {
  return instance.limit - weightOf(instance, taken);
}

/** The things on the table that would still go in. None when the bag is over the limit. */
export function stillFitting(instance: CarryOnInstance, taken: readonly number[]): number[] {
  const room = roomLeft(instance, taken);
  const fitting: number[] = [];
  instance.things.forEach((thing, i) => {
    if (thing.weight <= room && !taken.includes(i)) fitting.push(i);
  });
  return fitting;
}

/** Within the limit, and nothing else would go in. */
export function isFull(instance: CarryOnInstance, taken: readonly number[]): boolean {
  return roomLeft(instance, taken) >= 0 && stillFitting(instance, taken).length === 0;
}

/** Puts a thing into the bag, or takes it out when it is in. */
export function toggle(instance: CarryOnInstance, answer: CarryOnAnswer, thing: number): CarryOnAnswer {
  const taken = answer.taken.includes(thing)
    ? answer.taken.filter((other) => other !== thing)
    : [...answer.taken, thing];
  return { taken, closed: answer.closed || isFull(instance, taken) };
}

// ---------------------------------------------------------------------------------------------------------
// The obvious ways to pack, and the best one

/** Takes things in this order, each one if it still fits. */
function pack(instance: CarryOnInstance, order: readonly number[]): number[] {
  const taken: number[] = [];
  let room = instance.limit;
  for (const i of order) {
    const { weight } = instance.things[i] as TableThing;
    if (weight > room) continue;
    taken.push(i);
    room -= weight;
  }
  return taken;
}

function inOrder(instance: CarryOnInstance, better: (a: TableThing, b: TableThing) => number): number[] {
  return instance.things
    .map((_, i) => i)
    .sort((a, b) => better(instance.things[a] as TableThing, instance.things[b] as TableThing) || a - b);
}

/** All things, the most value per kilo first. */
function perKiloOrder(instance: CarryOnInstance): number[] {
  return inOrder(instance, (a, b) => b.value * a.weight - a.value * b.weight);
}

/** The bag that takes the most value per kilo first. The engine starts from it too. */
export function perKiloBag(instance: CarryOnInstance): number[] {
  return pack(instance, perKiloOrder(instance));
}

/** The bag that takes the most valuable things first. */
export function dearestBag(instance: CarryOnInstance): number[] {
  return pack(
    instance,
    inOrder(instance, (a, b) => b.value - a.value)
  );
}

/**
 * What a careful player finds at first sight: the most value of a bag that takes the first things of the order per
 * kilo, however many, and then the one or two others that fill the rest best.
 */
export function carefulValue(instance: CarryOnInstance): number {
  const order = perKiloOrder(instance).map((i) => instance.things[i] as TableThing);
  let room = instance.limit;
  let value = 0;
  let best = 0;
  for (let first = 0; ; first++) {
    for (let a = first; a < order.length; a++) {
      const one = order[a] as TableThing;
      if (one.weight > room) continue;
      best = Math.max(best, value + one.value);
      for (let b = a + 1; b < order.length; b++) {
        const two = order[b] as TableThing;
        if (one.weight + two.weight <= room) best = Math.max(best, value + one.value + two.value);
      }
    }
    const next = order[first];
    if (!next || next.weight > room) return best;
    room -= next.weight;
    value += next.value;
  }
}

export interface BestBag {
  /** The most value that fits. */
  value: number;
  /** How many different bags have it. */
  count: number;
}

/** The most value there is within the limit, exactly: dynamic programming over the limit, one thing at a time. */
export function bestBag(instance: CarryOnInstance): BestBag {
  const { things: all, limit } = instance;
  // best[r]: the most value of the things so far within r; count[r]: how many of their subsets have it.
  const best = new Array<number>(limit + 1).fill(0);
  const count = new Array<number>(limit + 1).fill(1);
  for (const { weight, value } of all) {
    for (let r = limit; r >= weight; r--) {
      const withIt = (best[r - weight] as number) + value;
      if (withIt > (best[r] as number)) {
        best[r] = withIt;
        count[r] = count[r - weight] as number;
      } else if (withIt === best[r]) {
        count[r] = (count[r] as number) + (count[r - weight] as number);
      }
    }
  }
  return { value: best[limit] as number, count: count[limit] as number };
}

/**
 * The fewest things that have to go in or come out to turn a bag into one of the best, or null when that takes
 * more than `most`. The same dynamic programming, with the number of changes as a second dimension.
 */
export function changesToBest(instance: CarryOnInstance, taken: readonly number[], most: number): number | null {
  const { things: all, limit } = instance;
  const width = limit + 1;
  // table[c * width + r]: the most value within r of a bag that differs from `taken` in c of the things so far.
  let table = new Array<number>((most + 1) * width).fill(-1).fill(0, 0, width);
  all.forEach(({ weight, value }, i) => {
    const inside = taken.includes(i);
    const next = new Array<number>((most + 1) * width).fill(-1);
    for (let c = 0; c <= most; c++) {
      // One change is spent on the decision `taken` does not have.
      const left = inside ? c - 1 : c;
      const put = inside ? c : c - 1;
      for (let r = 0; r <= limit; r++) {
        const without = left < 0 ? -1 : (table[left * width + r] as number);
        const rest = put < 0 || r < weight ? -1 : (table[put * width + r - weight] as number);
        next[c * width + r] = rest < 0 ? without : Math.max(without, rest + value);
      }
    }
    table = next;
  });
  const { value } = bestBag(instance);
  for (let c = 0; c <= most; c++) if (table[c * width + limit] === value) return c;
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// The generator

/** What a kilo is worth on average, in points, and by how many percent a thing may be off it, either way. */
const POINTS_PER_KILO = 25;
const SPREAD = 20;
/** The limit: this many percent of what everything weighs together, rounded to half a kilo. */
const SHARE = [40, 50] as const;
/** From the most value per kilo to the best bag: this many things to put in or take out, at least and at most. */
const CHANGES = [3, 5] as const;
/** How many tables a seed may lay before the least obvious one so far is taken. */
const TRIES = 400;

function layTable(rng: Rng, count: number): CarryOnInstance {
  const table = rng
    .shuffle([...thingKinds])
    .slice(0, count)
    .map((kind): TableThing => {
      const [lightest, heaviest] = things[kind].weight;
      const weight = rng.int(lightest, heaviest);
      const percent = rng.int(100 - SPREAD, 100 + SPREAD);
      // weight / 10 kilos, times the points per kilo, times percent / 100, rounded.
      return { kind, weight, value: Math.floor((weight * POINTS_PER_KILO * percent + 500) / 1000) };
    });
  const total = table.reduce((sum, thing) => sum + thing.weight, 0);
  return { things: table, limit: 5 * Math.floor((total * rng.int(...SHARE) + 250) / 500) };
}

/** Whether `value` is behind `best` by at least and at most these percent of it. */
function behindBy(value: number, best: number, [least, most]: readonly [number, number]): boolean {
  const short = 100 * (best - value);
  return short >= least * best && short <= most * best;
}

/**
 * What comes out of it, measured on 400 boards with 10, 14 and 20 things, half of them each time: the most value per
 * kilo first is more than 5.4, 4.0 and 2.7 percent behind the best bag; a first try simulated as judging that by eye,
 * more than 5.6, 5.5 and 5.2 percent; and a careful one (`carefulValue`), more than 3.3, 1.6 and 1.0 percent. Without
 * the rule about the careful one, that was the best bag at once on up to half the boards.
 */
function worthPlaying(instance: CarryOnInstance, level: CarryOnLevel): boolean {
  const best = bestBag(instance);
  if (best.count !== 1) return false;
  const perKilo = perKiloBag(instance);
  if (!behindBy(valueOfBag(instance, perKilo), best.value, level.perKilo)) return false;
  if (!behindBy(valueOfBag(instance, dearestBag(instance)), best.value, level.dearest)) return false;
  if (carefulValue(instance) === best.value) return false;
  const changes = changesToBest(instance, perKilo, CHANGES[1]);
  return changes !== null && changes >= CHANGES[0];
}

function generate(seed: string, level: CarryOnLevel): CarryOnInstance {
  let spare: CarryOnInstance | null = null;
  let spareShort = -1;
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const instance = layTable(createRng(`${seed}#${attempt}`), level.things);
    if (worthPlaying(instance, level)) return instance;
    // Never needed so far (221 tries at most for 12,000 boards): the table on which the better of the two obvious
    // bags misses by the most.
    const obvious = Math.max(...[perKiloBag(instance), dearestBag(instance)].map((bag) => valueOfBag(instance, bag)));
    const short = bestBag(instance).value - obvious;
    if (short > spareShort) {
      spare = instance;
      spareShort = short;
    }
  }
  return spare as CarryOnInstance;
}

// ---------------------------------------------------------------------------------------------------------
// Scoring and the engine

/** A weight as the site shows it: "2.4 kg". */
export function kilos(weight: number, lang: Lang): string {
  return `${formatNumber(lang, weight / 10, 1)} kg`;
}

function format(value: number, lang: Lang): string {
  const count = formatNumber(lang, value);
  if (lang === 'ko') return `${count}점`;
  return value === 1 ? '1 point' : `${count} points`;
}

function evaluate(instance: CarryOnInstance, answer: CarryOnAnswer): Evaluation {
  const over = -roomLeft(instance, answer.taken);
  return {
    complete: answer.closed,
    valid: over <= 0,
    value: valueOfBag(instance, answer.taken),
    broken:
      over <= 0
        ? []
        : [
            {
              rule: 'overweight',
              text: { en: `${kilos(over, 'en')} over the limit`, ko: `무게 제한 ${kilos(over, 'ko')} 초과` },
            },
          ],
  };
}

function readAnswer(instance: CarryOnInstance, raw: unknown): CarryOnAnswer | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { taken, closed } = raw as { taken?: unknown; closed?: unknown };
  if (!Array.isArray(taken) || typeof closed !== 'boolean' || taken.length > instance.things.length) return null;
  const seen = new Set<number>();
  // By index: a hole in the list is a value too, and forEach and for-of see it differently.
  for (let i = 0; i < taken.length; i++) {
    const thing: unknown = taken[i];
    if (typeof thing !== 'number' || !Number.isInteger(thing) || thing < 0 || thing >= instance.things.length) {
      return null;
    }
    if (seen.has(thing)) return null;
    seen.add(thing);
  }
  const list = [...seen];
  // The board closes the answer with the change that fills the bag.
  if (!closed && isFull(instance, list)) return null;
  return { taken: list, closed };
}

/** With `keep`, what is in that bag stays in it, and only the rest of the table is open. */
function toProblem({ things: all, limit }: CarryOnInstance, keep?: CarryOnAnswer): KnapsackProblem {
  return {
    weight: all.map((thing) => thing.weight),
    value: all.map((thing) => thing.value),
    capacity: limit,
    ...(keep && keep.taken.length > 0 && { fixed: all.map((_, i) => (keep.taken.includes(i) ? 1 : -1)) }),
  };
}

/**
 * The engine decides about every thing, so its answers are finished ones. What was to stay comes first, in the order in
 * which the player packed it.
 */
function fromSolution(_instance: CarryOnInstance, solution: KnapsackSolution, keep?: CarryOnAnswer): CarryOnAnswer {
  const kept = keep?.taken ?? [];
  const added = solution.selected.flatMap((selected, i) => (selected === 1 && !kept.includes(i) ? [i] : []));
  return { taken: [...kept, ...added], closed: true };
}

export const model: GameModel<CarryOnInstance, CarryOnAnswer, 'knapsack', CarryOnLevel> = {
  id: 'carry-on',
  module: 'knapsack',
  levels,
  dailyLevel: '14',
  generate,
  emptyAnswer: () => ({ taken: [], closed: false }),
  readAnswer,
  evaluate,
  better: 'higher',
  format,
  toProblem,
  toSolution: (instance, answer): KnapsackSolution => ({
    selected: instance.things.map((_, i) => (answer.taken.includes(i) ? 1 : 0)),
  }),
  fromSolution,
  // The value taken is a reward, so soft is the value itself; hard is minus the weight over the limit.
  valueOf: (score: EngineScore) => (score.hard === 0 ? score.soft : null),
  // The things in the order they were packed. No beginning of a bag is full: the next thing went in.
  decisions: {
    count: (_instance, { taken }) => taken.length,
    first: (_instance, answer, k) =>
      k < answer.taken.length ? { taken: answer.taken.slice(0, k), closed: false } : answer,
    // Once the first try is over an answer counts as finished also while something would still go in.
    isOpen: (instance, { taken }) => !isFull(instance, taken),
  },
  text,
};
