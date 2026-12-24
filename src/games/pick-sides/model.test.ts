import { describe, expect, it } from 'vitest';
import { levelOf } from '@/lib/game';
import { createRng, hash32 } from '@/lib/rng';
import type { PickSidesInstance, Rivalry, Side } from './model';
import {
  LEFT,
  MERITS,
  RIGHT,
  WAITING,
  bestSplits,
  clearestFirst,
  climb,
  inOrder,
  isPeak,
  merits,
  model,
  pairGain,
  pointsApart,
  pointsOf,
  pointsWithin,
  switchGain,
  switched,
  switchesBetween,
  turnedTowards,
} from './model';
import { names } from './names';

const _ = WAITING;
const L = LEFT;
const R = RIGHT;

/** Four people: 0 and 1 are the worst rivals, 1 and 2 as well, the rest is milder. Nobody is a rival of nobody. */
const four: PickSidesInstance = {
  people: [0, 1, 2, 3],
  rivalries: [
    [0, 1, 3],
    [0, 2, 1],
    [0, 3, 2],
    [1, 2, 3],
    [2, 3, 2],
  ],
};

/** Every split of a board, person 0 always on the left. */
function* splitsOf(people: number): Generator<Side[]> {
  for (let bits = 0; bits < 2 ** (people - 1); bits++)
    yield Array.from({ length: people }, (_person, i) => (i > 0 && (bits >> (i - 1)) & 1 ? RIGHT : LEFT));
}

describe('the points of a split', () => {
  it('counts a rivalry when its two people are on different teams', () => {
    expect(pointsOf(four)).toBe(11);
    expect(pointsApart(four, [L, L, L, L])).toBe(0);
    expect(pointsApart(four, [L, R, L, R])).toBe(3 + 2 + 3 + 2);
    expect(pointsApart(four, [L, R, R, R])).toBe(3 + 1 + 2);
    // The two teams have no names.
    expect(pointsApart(four, [R, L, R, L])).toBe(10);
  });

  it('leaves out who has no team', () => {
    expect(pointsApart(four, [_, _, _, _])).toBe(0);
    expect(pointsApart(four, [L, _, R, _])).toBe(1);
    expect(pointsApart(four, [L, _, L, R])).toBe(4);
  });

  it('knows what is lost on each team', () => {
    expect(pointsWithin(four, [L, R, L, R], LEFT)).toBe(1);
    expect(pointsWithin(four, [L, R, L, R], RIGHT)).toBe(0);
    expect(pointsWithin(four, [L, R, R, R], RIGHT)).toBe(5);
    expect(pointsWithin(four, [L, _, _, _], WAITING)).toBe(3 + 2);
  });

  it('is what evaluate says, with the count of those who have a team', () => {
    expect(model.evaluate(four, { side: [L, R, L, R] })).toEqual({
      complete: true,
      valid: true,
      value: 10,
      broken: [],
      progress: { done: 4, total: 4 },
    });
    expect(model.evaluate(four, { side: [L, R, _, _] })).toMatchObject({
      complete: false,
      valid: true,
      value: 3,
      progress: { done: 2, total: 4 },
    });
    expect(model.evaluate(four, model.emptyAnswer(four))).toMatchObject({ complete: false, valid: true, value: 0 });
  });
});

describe('a switch', () => {
  it('gains exactly the difference it makes', () => {
    const rng = createRng('switches');
    for (const level of model.levels) {
      const instance = model.generate('switches', level);
      for (let trial = 0; trial < 50; trial++) {
        const side = instance.people.map((): Side => (rng.int(0, 1) === 0 ? LEFT : RIGHT));
        const before = pointsApart(instance, side);
        const a = rng.int(0, side.length - 1);
        const b = (a + rng.int(1, side.length - 1)) % side.length;
        const one = switched(side, a);
        expect(switchGain(instance, side, a)).toBe(pointsApart(instance, one) - before);
        expect(pairGain(instance, side, a, b)).toBe(pointsApart(instance, switched(one, b)) - before);
        expect(switched(one, a)).toEqual(side);
      }
    }
  });

  it('leaves alone who has no team', () => {
    expect(switched([_, L, R], 0)).toEqual([_, L, R]);
    expect(switchGain(four, [_, L, R, _], 1)).toBe(-3);
  });

  it('helps nowhere at a peak', () => {
    expect(isPeak(four, [L, R, L, R])).toBe(true);
    expect(isPeak(four, [L, L, L, L])).toBe(false);
    expect(isPeak(four, [L, R, L, _])).toBe(false);
    for (let i = 0; i < 20; i++) {
      const instance = model.generate(`peak/${i}`, levelOf(model, '12'));
      const { side } = climb(instance, inOrder(instance));
      expect(isPeak(instance, side)).toBe(true);
      const value = pointsApart(instance, side);
      for (let person = 0; person < side.length; person++)
        expect(pointsApart(instance, switched(side, person))).toBeLessThanOrEqual(value);
    }
  });
});

describe('two ways to play the first round', () => {
  // 2 is the one everybody has a strong rivalry with; 0 and 1 are hardly rivals.
  const star: PickSidesInstance = {
    people: [0, 1, 2, 3],
    rivalries: [
      [0, 1, 1],
      [0, 2, 3],
      [1, 2, 3],
      [2, 3, 2],
    ],
  };

  it('goes down the list', () => {
    // 1 leaves 0, and 2 has a strong rival on either team.
    expect(inOrder(star)).toEqual([L, R, L, R]);
    expect(inOrder(four)).toEqual([L, R, L, R]);
  });

  it('or takes the clearest case first', () => {
    // From 2 on, everybody has a rival there and nobody else that counts as much.
    expect(clearestFirst(star)).toEqual([R, R, L, R]);
    expect(clearestFirst(four)).toEqual([L, R, L, R]);
  });
});

describe('the decisions of an answer', () => {
  const { decisions } = model;

  it('are the people with a team, in the order they are asked', () => {
    expect(decisions?.count(four, { side: [_, R, _, L] })).toBe(2);
    expect(decisions?.first(four, { side: [_, R, _, L] }, 1)).toEqual({ side: [_, R, _, _] });
    expect(decisions?.first(four, { side: [L, R, R, L] }, 3)).toEqual({ side: [L, R, R, _] });
  });

  it('stay where they are in the problem for the engine, by its own numbers', () => {
    const { fixed, ...problem } = model.toProblem(four, { side: [_, R, L, _] });
    expect(problem).toEqual(model.toProblem(four));
    // Who has which number there shows in what the engine is given for a whole answer.
    const { side } = model.toSolution(four, { side: [L, R, L, L] });
    expect(Array.from(fixed ?? [])[Array.from(side).indexOf(RIGHT)]).toBe(RIGHT);
    expect([...Array.from(fixed ?? [])].sort()).toEqual([_, _, L, R]);
  });
});

describe('a split and its mirror image', () => {
  it('are the same split', () => {
    expect(switchesBetween([L, L, R, R], [R, R, L, L])).toBe(0);
    expect(switchesBetween([L, L, R, R], [R, R, L, R])).toBe(1);
    expect(switchesBetween([L, L, R, R], [L, R, L, R])).toBe(2);
  });

  it('are turned to agree on as many people as possible', () => {
    expect(turnedTowards([L, L, R, R], [R, R, L, R])).toEqual([R, R, L, L]);
    expect(turnedTowards([L, L, R, R], [L, R, R, R])).toEqual([L, L, R, R]);
    // A tie: the first person stays.
    expect(turnedTowards([L, L, R, R], [R, L, R, L])).toEqual([R, R, L, L]);
    // Who has no team has no say.
    expect(turnedTowards([L, L, R, R], [_, _, L, _])).toEqual([R, R, L, L]);
    expect(turnedTowards([L, L, R, R], [_, _, _, _])).toEqual([L, L, R, R]);
    expect(turnedTowards([_, L, R, _], [L, R, L, L])).toEqual([_, R, L, _]);
  });
});

describe('the best splits', () => {
  it('are what a count of every split finds', () => {
    for (const level of model.levels) {
      for (let i = 0; i < (level.people > 12 ? 3 : 25); i++) {
        const instance = model.generate(`best/${i}`, level);
        let points = 0;
        let splits: string[] = [];
        for (const side of splitsOf(level.people)) {
          const value = pointsApart(instance, side);
          if (value > points) {
            points = value;
            splits = [];
          }
          if (value === points) splits.push(side.join(''));
        }
        const found = bestSplits(instance);
        expect(found.points).toBe(points);
        expect(found.splits.map((side) => side.join('')).sort()).toEqual(splits.sort());
      }
    }
  });
});

describe('the boards', () => {
  const BOARDS = 250;

  it.each(model.levels)('of $people people are worth playing', (level) => {
    const missed: number[] = [];
    for (let i = 0; i < BOARDS; i++) {
      const instance = model.generate(`pick-sides/${level.id}/${i}`, level);
      const { people, rivalries } = instance;
      expect(people).toHaveLength(level.people);
      expect(new Set(people).size).toBe(level.people);
      expect(people.every((name) => name >= 0 && name < names.en.length)).toBe(true);
      expect(rivalries).toHaveLength(level.rivalries);
      expect(pointsOf(instance)).toBe(2 * level.rivalries);
      const met = new Set<number>();
      const count = people.map(() => 0);
      rivalries.forEach(([a, b, strength]: Rivalry) => {
        expect(a).toBeLessThan(b);
        expect(strength).toBeGreaterThanOrEqual(1);
        expect(strength).toBeLessThanOrEqual(3);
        met.add(a * people.length + b);
        count[a] = (count[a] as number) + 1;
        count[b] = (count[b] as number) + 1;
      });
      expect(met.size).toBe(rivalries.length);
      expect(Math.min(...count)).toBeGreaterThanOrEqual(2);
      expect(Math.max(...count)).toBeLessThanOrEqual(7);
      // Whoever is asked has a rival among those who were asked before.
      for (let person = 1; person < people.length; person++) expect(rivalries.some(([, b]) => b === person)).toBe(true);

      // What the filter promises: the two ways to play the first round end behind the best split, and single switches do
      // not get there from either.
      expect(merits(instance)).toBe(MERITS);
      const best = bestSplits(instance);
      const first = inOrder(instance);
      const peak = climb(instance, first);
      expect(peak.switches).toBeGreaterThan(0);
      expect(pointsApart(instance, first)).toBeLessThan(pointsApart(instance, peak.side));
      expect(pointsApart(instance, peak.side)).toBeLessThan(best.points);
      expect(Math.min(...best.splits.map((split) => switchesBetween(split, peak.side)))).toBeLessThanOrEqual(3);
      expect(pointsApart(instance, climb(instance, clearestFirst(instance)).side)).toBeLessThan(best.points);
      missed.push((1 - pointsApart(instance, first) / best.points) * 100);
    }
    missed.sort((a, b) => a - b);
    expect(missed[0]).toBeGreaterThanOrEqual(5);
    expect(missed[BOARDS - 1]).toBeLessThanOrEqual(18);
  });

  it('are the same for the same seed, for good', () => {
    const hashes = model.levels.map((level) => hash32(JSON.stringify(model.generate(`pin/${level.id}`, level))));
    expect(model.levels.map((level) => level.id)).toEqual(['8', '12', '16']);
    expect(hashes).toEqual([4031438395, 1837809561, 3784972636]);
  });

  it('start with this one', () => {
    // Board #1, of 24 December 2026.
    const instance = model.generate('pick-sides:2026-12-24', levelOf(model, model.dailyLevel));
    expect(instance.people.map((name) => names.en[name])).toEqual([
      'Omar',
      'Pia',
      'Ben',
      'Jiho',
      'Sena',
      'Sora',
      'Noa',
      'Hugo',
      'Yuna',
      'Dana',
      'Ruby',
      'Zoe',
    ]);
    expect(instance.rivalries).toEqual([
      [0, 1, 1],
      [0, 2, 1],
      [0, 8, 3],
      [0, 10, 1],
      [1, 3, 2],
      [1, 4, 2],
      [1, 11, 3],
      [2, 4, 2],
      [2, 7, 2],
      [2, 9, 3],
      [3, 4, 3],
      [3, 5, 1],
      [3, 6, 1],
      [3, 8, 3],
      [4, 9, 1],
      [5, 10, 2],
      [6, 7, 2],
      [6, 8, 3],
      [6, 9, 2],
      [7, 8, 1],
      [7, 9, 1],
      [7, 11, 3],
      [8, 9, 2],
      [9, 10, 3],
      [9, 11, 2],
    ]);
  });
});

describe('the names', () => {
  it('are one list per language, of the same people', () => {
    expect(names.ko).toHaveLength(names.en.length);
    for (const list of [names.en, names.ko]) {
      expect(new Set(list).size).toBe(list.length);
      expect(list.length).toBeGreaterThanOrEqual(Math.max(...model.levels.map((level) => level.people)));
    }
    // Short enough for a chip of 50 px, and in the letters of their language.
    expect(names.en.every((name) => /^[A-Z][a-z]{1,3}$/.test(name))).toBe(true);
    expect(names.ko.every((name) => /^[\uac00-\ud7a3]{1,3}$/.test(name))).toBe(true);
  });
});

describe('an answer from outside', () => {
  const refuse = (raw: unknown): void => expect(model.readAnswer(four, raw)).toBeNull();

  it('is read when this board could have produced it', () => {
    expect(model.readAnswer(four, { side: [L, R, _, _] })).toEqual({ side: [L, R, _, _] });
    expect(model.readAnswer(four, { side: [R, R, R, R] })).toEqual({ side: [R, R, R, R] });
    // Whatever else is in there is left behind.
    const read = model.readAnswer(four, JSON.parse('{"side":[0,1,0,1],"__proto__":{"side":[]},"more":1}'));
    expect(read).toEqual({ side: [L, R, L, R] });
    expect(Object.keys(read as object)).toEqual(['side']);
  });

  it('is refused otherwise, and never throws', () => {
    for (const raw of [null, undefined, 0, NaN, '', 'side', true, [], [0, 1, 0, 1], {}, () => 1, Symbol('side')])
      refuse(raw);
    for (const side of [null, 0, 'LRLR', { length: 4 }, { 0: 0, 1: 1, 2: 0, 3: 1, length: 4 }]) refuse({ side });
    for (const side of [[], [0, 1, 0], [0, 1, 0, 1, 0], new Array(4)]) refuse({ side });
    for (const wrong of [2, -2, 0.5, NaN, Infinity, -Infinity, '0', null, undefined, true, [0], {}, 1n])
      refuse({ side: [0, 1, 0, wrong] });
    refuse(Object.create({ side: null }));
    // Zero has a sign in storage as little as here.
    expect(model.readAnswer(four, { side: [-0, 0, 1, 1] })).toEqual({ side: [0, 0, 1, 1] });
  });
});
