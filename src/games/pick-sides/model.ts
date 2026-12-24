// Pick Sides: everybody goes to one of two teams, and rivals should not end up on the same one (maximum cut).
//
// A rivalry counts its strength, 1 to 3 points, when its two people are on different teams. Every split is allowed,
// so there is no broken rule here, only a better or a worse number. What makes it hard is that the way up is not a
// straight one: from most answers a few switches of one person at a time lead to a split that no single switch
// improves, and the best split is two or three switches away from there. The generator sees to it.
import type { EngineScore, MaxCutProblem, MaxCutSolution } from '@/lib/engine/types';
import type { Evaluation, GameModel, Level } from '@/lib/game';
import { createRng } from '@/lib/rng';
import type { Rng } from '@/lib/rng';
import { names } from './names';
import { points, text } from './text';

/** Where a person is: not asked yet, on the left team, on the right team. */
export const WAITING = -1;
export const LEFT = 0;
export const RIGHT = 1;
export type Team = typeof LEFT | typeof RIGHT;
export type Side = typeof WAITING | Team;

export interface PickSidesLevel extends Level {
  people: number;
  /** How many pairs are rivals. A third of them counts 1 point, a third 3 and the rest 2. */
  rivalries: number;
}

/** Two people, the one who is asked first in front, and how much keeping them apart is worth: 1, 2 or 3 points. */
export type Rivalry = readonly [a: number, b: number, strength: number];

export interface PickSidesInstance {
  /** Who is there, in the order they are asked: numbers in the lists of names.ts. */
  people: readonly number[];
  rivalries: readonly Rivalry[];
}

export interface PickSidesAnswer {
  /** Per person: WAITING, LEFT or RIGHT. */
  side: readonly Side[];
}

// Par step limits: measured against the exact optimum (engine.test.ts, docs/adding-a-game.md).
const levels: readonly PickSidesLevel[] = [
  { id: '8', people: 8, rivalries: 15, parSteps: 5_000, label: { en: '8 people', ko: '8명' } },
  { id: '12', people: 12, rivalries: 25, parSteps: 10_000, label: { en: '12 people', ko: '12명' } },
  { id: '16', people: 16, rivalries: 35, parSteps: 20_000, label: { en: '16 people', ko: '16명' } },
];

// ---------------------------------------------------------------------------------------------------------
// Counting

const tables = new WeakMap<PickSidesInstance, readonly number[]>();

/** Row-major people x people: the strength of the rivalry between two people, 0 when they are no rivals. */
function strengths(instance: PickSidesInstance): readonly number[] {
  let table = tables.get(instance);
  if (!table) {
    const n = instance.people.length;
    const filled = new Array<number>(n * n).fill(0);
    for (const [a, b, strength] of instance.rivalries) {
      filled[a * n + b] = strength;
      filled[b * n + a] = strength;
    }
    table = filled;
    tables.set(instance, table);
  }
  return table;
}

/** How strong the rivalry between two people is: 0 when they are no rivals. */
export function strengthOf(instance: PickSidesInstance, a: number, b: number): number {
  return strengths(instance)[a * instance.people.length + b] as number;
}

/** The points of all rivalries: what a split that kept every one of them apart would get. */
export function pointsOf(instance: PickSidesInstance): number {
  let points = 0;
  for (const [, , strength] of instance.rivalries) points += strength;
  return points;
}

/** The points of the rivalries whose two people are on different teams. Who is waiting is on no team. */
export function pointsApart(instance: PickSidesInstance, side: readonly Side[]): number {
  let points = 0;
  for (const [a, b, strength] of instance.rivalries) {
    if (side[a] !== WAITING && side[b] !== WAITING && side[a] !== side[b]) points += strength;
  }
  return points;
}

/** The points lost inside one team: rivals who are both on it. */
export function pointsWithin(instance: PickSidesInstance, side: readonly Side[], team: Side): number {
  let points = 0;
  for (const [a, b, strength] of instance.rivalries) if (side[a] === team && side[b] === team) points += strength;
  return points;
}

/** How many more points a person keeps apart on the right team than on the left, as everybody else stands. */
export function rightLead(instance: PickSidesInstance, side: readonly Side[], person: number): number {
  const n = instance.people.length;
  const table = strengths(instance);
  let lead = 0;
  for (let other = 0; other < n; other++) {
    if (side[other] === LEFT) lead += table[person * n + other] as number;
    else if (side[other] === RIGHT) lead -= table[person * n + other] as number;
  }
  return lead;
}

/** What the number gains when a person switches sides; negative when it loses. */
export function switchGain(instance: PickSidesInstance, side: readonly Side[], person: number): number {
  const lead = rightLead(instance, side, person);
  return side[person] === LEFT ? lead : 0 - lead;
}

/** What it gains when two people switch at once. */
export function pairGain(instance: PickSidesInstance, side: readonly Side[], a: number, b: number): number {
  // The rivalry between the two stays as it is, and each single gain has counted on it changing.
  const own = strengthOf(instance, a, b) * (side[a] === side[b] ? -2 : 2);
  return switchGain(instance, side, a) + switchGain(instance, side, b) + own;
}

/** The split with one person on the other side. */
export function switched(side: readonly Side[], person: number): Side[] {
  return side.map((team, other) => (other === person && team !== WAITING ? ((1 - team) as Team) : team));
}

/** True for a whole split that switching any one person would not improve. */
export function isPeak(instance: PickSidesInstance, side: readonly Side[]): boolean {
  return side.every((team, person) => team !== WAITING && switchGain(instance, side, person) <= 0);
}

/**
 * The two teams have no names: a split and its mirror image are the same split. Returns the image that agrees with
 * `other` on more people (on exactly half of them: the one that leaves the first person where `other` has them).
 */
export function turnedTowards(side: readonly Side[], other: readonly Side[]): Side[] {
  let same = 0;
  let different = 0;
  side.forEach((team, person) => {
    if (team === WAITING || other[person] === WAITING) return;
    if (team === other[person]) same += 1;
    else different += 1;
  });
  const first = side.findIndex((team, person) => team !== WAITING && other[person] !== WAITING);
  const turn = different > same || (different === same && side[first] !== other[first]);
  return side.map((team) => (turn && team !== WAITING ? ((1 - team) as Team) : team));
}

// ---------------------------------------------------------------------------------------------------------
// The generator

/** Puts everybody where fewer points are lost, left when it is equal. `next` says who of those waiting is decided next. */
function decide(instance: PickSidesInstance, next: (side: readonly Side[]) => number): Side[] {
  const side = new Array<Side>(instance.people.length).fill(WAITING);
  while (side.includes(WAITING)) {
    const person = next(side);
    side[person] = rightLead(instance, side, person) > 0 ? RIGHT : LEFT;
  }
  return side;
}

/** The split of somebody who goes down the list. */
export function inOrder(instance: PickSidesInstance): Side[] {
  return decide(instance, (side) => side.indexOf(WAITING));
}

/**
 * The split of a careful player: always the person next for whom one side is better than the other by the most, among
 * equals the one with the strongest rivalries in all.
 */
export function clearestFirst(instance: PickSidesInstance): Side[] {
  const weight = instance.people.map((_, a) =>
    instance.people.reduce((sum, _, b) => sum + strengthOf(instance, a, b), 0)
  );
  return decide(instance, (side) => {
    let pick = -1;
    let clearest = -1;
    side.forEach((team, person) => {
      if (team !== WAITING) return;
      const lead = Math.abs(rightLead(instance, side, person));
      if (lead > clearest || (lead === clearest && (weight[person] as number) > (weight[pick] as number))) {
        pick = person;
        clearest = lead;
      }
    });
    return pick;
  });
}

/** Switches one person after the other, always the one that gains the most, until no single switch helps. */
export function climb(instance: PickSidesInstance, start: readonly Side[]): { side: Side[]; switches: number } {
  let side = [...start];
  for (let switches = 0; ; switches++) {
    let pick = -1;
    let best = 0;
    for (let person = 0; person < side.length; person++) {
      const gain = switchGain(instance, side, person);
      if (gain > best) {
        best = gain;
        pick = person;
      }
    }
    if (pick < 0) return { side, switches };
    side = switched(side, pick);
  }
}

/**
 * The most points any split keeps, and every split that does (the first person is on the left team in all of them).
 * It goes through all splits, person by person, and leaves out only those that have lost too much already whatever
 * the rest does. Exact, and a fraction of a millisecond for 20 people. The engine has no part in it.
 */
export function bestSplits(instance: PickSidesInstance): { points: number; splits: Side[][] } {
  const n = instance.people.length;
  const table = strengths(instance);
  // The one with the most rivals first, then whoever is tied the most to those before: what is lost shows early.
  const order: number[] = [];
  const ties = new Array<number>(n).fill(0);
  const weight = ties.map((_, person) => table.slice(person * n, (person + 1) * n).reduce((sum, s) => sum + s, 0));
  while (order.length < n) {
    let next = -1;
    for (let person = 0; person < n; person++) {
      if (order.includes(person)) continue;
      const lead = next < 0 ? 1 : (ties[person] as number) - (ties[next] as number);
      if (lead > 0 || (lead === 0 && (weight[person] as number) > (weight[next] as number))) next = person;
    }
    order.push(next);
    for (let person = 0; person < n; person++)
      ties[person] = (ties[person] as number) + (table[next * n + person] as number);
  }

  const side = new Array<Side>(n).fill(WAITING);
  // within[team][person]: what is lost when this person joins the team as it stands.
  const within = [new Array<number>(n).fill(0), new Array<number>(n).fill(0)] as const;
  let least = pointsOf(instance);
  let splits: Side[][] = [];
  const go = (depth: number, lost: number): void => {
    let bound = lost;
    for (let k = depth; k < n; k++) {
      const person = order[k] as number;
      bound += Math.min(within[LEFT][person] as number, within[RIGHT][person] as number);
    }
    if (bound > least) return;
    if (depth === n) {
      if (lost < least) splits = [];
      least = lost;
      splits.push(side[0] === LEFT ? [...side] : side.map((team) => (1 - team) as Team));
      return;
    }
    const person = order[depth] as number;
    const first: Team = (within[LEFT][person] as number) <= (within[RIGHT][person] as number) ? LEFT : RIGHT;
    // The first of all goes to one side only: the other side gives the mirror images.
    for (const team of depth === 0 ? [first] : [first, (1 - first) as Team]) {
      const mates = within[team];
      const more = mates[person] as number;
      side[person] = team;
      for (let other = 0; other < n; other++)
        mates[other] = (mates[other] as number) + (table[person * n + other] as number);
      go(depth + 1, lost + more);
      for (let other = 0; other < n; other++)
        mates[other] = (mates[other] as number) - (table[person * n + other] as number);
    }
    side[person] = WAITING;
  };
  go(0, 0);
  return { points: pointsOf(instance) - least, splits };
}

const most = new WeakMap<PickSidesInstance, number>();

/** The points of the best split there is (bestSplits), worked out once per board. */
export function mostPoints(instance: PickSidesInstance): number {
  const known = most.get(instance) ?? bestSplits(instance).points;
  most.set(instance, known);
  return known;
}

/** How many people have to switch to get from one split to another, or to its mirror image. */
export function switchesBetween(a: readonly Side[], b: readonly Side[]): number {
  return turnedTowards(a, b).filter((team, person) => team !== b[person]).length;
}

/** Nobody has fewer rivals than this, so nobody's place is a matter of taste, or more, so the lines can be followed. */
const FEWEST_RIVALS = 2;
const MOST_RIVALS = 7;

/** Who is there and who is whose rival. Null when the draw left somebody with too few rivals. */
function draw(rng: Rng, level: PickSidesLevel): PickSidesInstance | null {
  const n = level.people;
  const rivals = new Array<number>(n).fill(0);
  const pairs = new Set<number>();
  const add = (a: number, b: number): void => {
    const [first, second] = a < b ? [a, b] : [b, a];
    if (first === second || pairs.has(first * n + second)) return;
    if ((rivals[first] as number) >= MOST_RIVALS || (rivals[second] as number) >= MOST_RIVALS) return;
    pairs.add(first * n + second);
    rivals[first] = (rivals[first] as number) + 1;
    rivals[second] = (rivals[second] as number) + 1;
  };
  // Whoever is asked has a rival on the board already: from the second person on, every tap decides something.
  for (let person = 1; person < n; person++) add(rng.int(0, person - 1), person);
  for (let tries = 0; pairs.size < level.rivalries && tries < 1000; tries++) add(rng.int(0, n - 1), rng.int(0, n - 1));
  if (pairs.size < level.rivalries || rivals.some((count) => count < FEWEST_RIVALS)) return null;
  const pairsInOrder = [...pairs].sort((a, b) => a - b);

  // As many threes as ones, so a board of so many rivalries has twice as many points in all, every day.
  const third = Math.floor(level.rivalries / 3);
  const strength = rng.shuffle(pairsInOrder.map((_, i) => (i < third ? 1 : i < 2 * third ? 3 : 2)));
  const rivalries = pairsInOrder.map((pair, i): Rivalry => [Math.floor(pair / n), pair % n, strength[i] as number]);
  const people = rng.shuffle(names.en.map((_, i) => i)).slice(0, n);
  return { people, rivalries };
}

/** How many of the things that make a board worth playing it has, counted until the first one it lacks. */
export const MERITS = 7;
export function merits(instance: PickSidesInstance): number {
  const n = instance.people.length;
  // 1. Few questions of the first round are a toss-up.
  const first = inOrder(instance);
  let tossUps = 0;
  for (let person = 1; person < n; person++) {
    const soFar = first.map((team, other) => (other < person ? team : WAITING));
    if (rightLead(instance, soFar, person) === 0) tossUps += 1;
  }
  if (tossUps > Math.round(n / 5)) return 0;
  // 2. Deciding in order leaves something that a single switch repairs: the first change a player tries can work.
  const peak = climb(instance, first);
  if (peak.switches === 0) return 1;
  // 3. But single switches end below the best split there is,
  const { points, splits } = bestSplits(instance);
  if (pointsApart(instance, peak.side) === points) return 2;
  // 4. which the first round misses by 5 to 18 percent,
  const missed = (points - pointsApart(instance, first)) * 100;
  if (missed < 5 * points || missed > 18 * points) return 3;
  // 5. and which is two or three switches away from where they end: two that help together, and perhaps one more.
  const away = Math.min(...splits.map((split) => switchesBetween(split, peak.side)));
  if (away > 3) return 4;
  let pairHelps = false;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) pairHelps ||= pairGain(instance, peak.side, a, b) > 0;
  if (!pairHelps) return 4;
  // 6. There are not many best splits to stumble into.
  if (splits.length > 3) return 5;
  // 7. The careful way does not simply lead there either, not even with single switches after it.
  return pointsApart(instance, climb(instance, clearestFirst(instance)).side) === points ? 6 : MERITS;
}

/**
 * How many draws a seed may try before the best one so far is taken. One in 160 has every merit with 8 people, one in
 * 80 with 12 and one in 60 with 16; the longest search in 1,200 boards took 1,279.
 */
const DRAWS = 1500;

function generate(seed: string, level: PickSidesLevel): PickSidesInstance {
  let best: PickSidesInstance | null = null;
  let bestMerits = -1;
  for (let attempt = 0; attempt < DRAWS; attempt++) {
    const instance = draw(createRng(`${seed}#${attempt}`), level);
    if (instance === null) continue;
    const found = merits(instance);
    if (found === MERITS) return instance;
    if (found > bestMerits) {
      best = instance;
      bestMerits = found;
    }
  }
  if (best === null) throw new Error(`No board of ${level.people} people came out of ${DRAWS} draws.`);
  return best;
}

// ---------------------------------------------------------------------------------------------------------
// Scoring and the engine

/** How many people have a team. */
function countDecided({ side }: PickSidesAnswer): number {
  return side.filter((team) => team !== WAITING).length;
}

function evaluate(instance: PickSidesInstance, answer: PickSidesAnswer): Evaluation {
  const total = instance.people.length;
  const done = countDecided(answer);
  return {
    complete: done === total,
    valid: true,
    value: pointsApart(instance, answer.side),
    broken: [],
    progress: { done, total },
  };
}

function readAnswer(instance: PickSidesInstance, raw: unknown): PickSidesAnswer | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const side = (raw as { side?: unknown }).side;
  if (!Array.isArray(side) || side.length !== instance.people.length) return null;
  const read: Side[] = [];
  // By index, not with every(): an array with holes has no element to refuse there.
  for (let person = 0; person < side.length; person++) {
    const team: unknown = side[person];
    if (team !== WAITING && team !== LEFT && team !== RIGHT) return null;
    // Not `team` itself: -0 would pass for LEFT.
    read.push(team === WAITING ? WAITING : team === RIGHT ? RIGHT : LEFT);
  }
  return { side: read };
}

const numberings = new WeakMap<PickSidesInstance, readonly number[]>();

/**
 * The number each person has in the engine's problem. The engine begins with the even numbers on one side and the odd
 * ones on the other, and when that split happens to be a good one that no small change improves, it never leaves it,
 * whatever its seed (5 of 600 boards of 8 people, 1 of 600 of 12). So the numbers are given out for a bad beginning:
 * the evens and the odds are two halves with few points between them. It makes the replay a longer climb, too.
 */
function numbering(instance: PickSidesInstance): readonly number[] {
  const known = numberings.get(instance);
  if (known) return known;
  const n = instance.people.length;
  let half: Side[] = instance.people.map((_, person) => (person < Math.ceil(n / 2) ? LEFT : RIGHT));
  for (;;) {
    let least = 0;
    let swap: [number, number] | null = null;
    for (let a = 0; a < n; a++) {
      for (let b = 0; b < n; b++) {
        if (half[a] !== LEFT || half[b] !== RIGHT) continue;
        const change = pairGain(instance, half, a, b);
        if (change < least) {
          least = change;
          swap = [a, b];
        }
      }
    }
    if (swap === null) break;
    half = switched(switched(half, swap[0]), swap[1]);
  }
  let even = -2;
  let odd = -1;
  const numbers = half.map((team) => (team === LEFT ? (even += 2) : (odd += 2)));
  numberings.set(instance, numbers);
  return numbers;
}

/** The sides in the engine's numbering. A person who is waiting is -1 there as well: open. */
function sidesByNode(instance: PickSidesInstance, { side }: PickSidesAnswer): number[] {
  const byNode = new Array<number>(side.length);
  numbering(instance).forEach((node, person) => {
    byNode[node] = side[person] as number;
  });
  return byNode;
}

function toProblem(instance: PickSidesInstance, keep?: PickSidesAnswer): MaxCutProblem {
  const number = numbering(instance);
  return {
    nodeCount: instance.people.length,
    edges: instance.rivalries.flatMap(([a, b, strength]) => [number[a] as number, number[b] as number, strength]),
    // Whoever has a team already stays there.
    ...(keep && countDecided(keep) > 0 && { fixed: sidesByNode(instance, keep) }),
  };
}

function toSolution(instance: PickSidesInstance, answer: PickSidesAnswer): MaxCutSolution {
  return { side: sidesByNode(instance, answer) };
}

function fromSolution(instance: PickSidesInstance, solution: MaxCutSolution): PickSidesAnswer {
  return { side: numbering(instance).map((node) => (solution.side[node] === RIGHT ? RIGHT : LEFT)) };
}

export const model: GameModel<PickSidesInstance, PickSidesAnswer, 'maxcut', PickSidesLevel> = {
  id: 'pick-sides',
  module: 'maxcut',
  levels,
  dailyLevel: '12',
  generate,
  emptyAnswer: (instance) => ({ side: instance.people.map((): Side => WAITING) }),
  readAnswer,
  evaluate,
  better: 'higher',
  format: points,
  toProblem,
  toSolution,
  fromSolution,
  // The engine counts the points between the sides as a reward, so its soft score is the game's number.
  valueOf: (score: EngineScore) => (score.hard === 0 && score.medium === 0 ? score.soft : null),
  // Every person is one decision, in the order they are asked.
  decisions: {
    count: (_instance, answer) => countDecided(answer),
    first: (_instance, { side }, k) => {
      let left = k;
      return { side: side.map((team): Side => (team !== WAITING && left-- > 0 ? team : WAITING)) };
    },
  },
  text,
};
