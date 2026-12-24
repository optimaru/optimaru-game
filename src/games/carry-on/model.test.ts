import { describe, expect, it } from 'vitest';
import { dailyBoard } from '@/lib/board';
import { levelOf } from '@/lib/game';
import type { Rng } from '@/lib/rng';
import { createRng, hash32 } from '@/lib/rng';
import type { CarryOnAnswer, CarryOnInstance } from './model';
import {
  bestBag,
  carefulValue,
  changesToBest,
  dearestBag,
  isFull,
  kilos,
  model,
  perKiloBag,
  roomLeft,
  stillFitting,
  toggle,
  valueOfBag,
  weightOf,
} from './model';
import type { ThingKind } from './things';
import { thingKinds, things } from './things';

/** A table written by hand: the weight (in steps of 100 g) and the points of every thing. */
function tableOf(limit: number, rows: ReadonlyArray<readonly [number, number]>): CarryOnInstance {
  return { limit, things: rows.map(([weight, value], i) => ({ kind: thingKinds[i] as ThingKind, weight, value })) };
}

/**
 * Four things and a bag for 10 kg. Thing 0 has the most points and the most points per kilo, so both obvious ways take
 * it, and then only thing 3 still fits: 190 points. The best bag has neither: 1 and 2 together have 200.
 */
const four = tableOf(100, [
  [60, 130],
  [50, 100],
  [50, 100],
  [40, 60],
]);

const rowsOf = (instance: CarryOnInstance) => instance.things.map(({ kind, weight, value }) => [kind, weight, value]);
const open = (...taken: number[]): CarryOnAnswer => ({ taken, closed: false });
const closed = (...taken: number[]): CarryOnAnswer => ({ taken, closed: true });

/** Every subset of a table's things, as lists. Only for small tables. */
function* bagsOf(instance: CarryOnInstance): Generator<number[]> {
  for (let mask = 0; mask < 1 << instance.things.length; mask++) {
    yield instance.things.flatMap((_, i) => (mask & (1 << i) ? [i] : []));
  }
}

/** The best bags by trying every one: their value and which they are. */
function byTryingAll(instance: CarryOnInstance): { value: number; bags: number[][] } {
  let value = -1;
  let bags: number[][] = [];
  for (const bag of bagsOf(instance)) {
    const { weight, points } = countOut(instance, bag);
    if (weight > instance.limit || points < value) continue;
    if (points > value) bags = [];
    value = points;
    bags.push(bag);
  }
  return { value, bags };
}

/** A bag weighed and counted the slow way, along the table instead of along the bag, one step and one point at a time. */
function countOut(instance: CarryOnInstance, taken: readonly number[]): { weight: number; points: number } {
  let weight = 0;
  let points = 0;
  instance.things.forEach((thing, i) => {
    if (taken.indexOf(i) === -1) return;
    for (let step = thing.weight; step > 0; step--) weight += 1;
    for (let point = thing.value; point > 0; point--) points += 1;
  });
  return { weight, points };
}

const smallTable = (rng: Rng): CarryOnInstance =>
  tableOf(
    rng.int(8, 40),
    Array.from({ length: rng.int(1, 9) }, () => [rng.int(1, 16), rng.int(1, 5)] as const)
  );

describe('the generator', () => {
  // Written out, not snapshots: a snapshot update must never be able to change a puzzle that people have played.
  it('is pinned: daily board #1', () => {
    const board = dailyBoard(model, '2026-12-24');
    const instance = model.generate(board.seed, levelOf(model, board.level));
    expect(instance.limit).toBe(95);
    expect(rowsOf(instance)).toEqual([
      ['lamp', 20, 60],
      ['drum', 20, 53],
      ['shoes', 9, 27],
      ['globe', 29, 74],
      ['teapot', 15, 30],
      ['shirt', 6, 17],
      ['laptop', 24, 70],
      ['headset', 6, 18],
      ['guitar', 21, 63],
      ['pan', 11, 30],
      ['mug', 5, 11],
      ['jam', 5, 12],
      ['telescope', 23, 67],
      ['camera', 12, 34],
    ]);
    expect(hash32(JSON.stringify(instance))).toBe(3855077222);
    expect(bestBag(instance)).toEqual({ value: 279, count: 1 });
    expect(valueOfBag(instance, perKiloBag(instance))).toBe(267);
    expect(valueOfBag(instance, dearestBag(instance))).toBe(263);
  });

  it('is pinned: one board of every size', () => {
    const small = model.generate('pin/10', levelOf(model, '10'));
    expect(small.limit).toBe(50);
    expect(rowsOf(small)).toEqual([
      ['toaster', 17, 43],
      ['candle', 4, 11],
      ['ball', 5, 15],
      ['clock', 6, 14],
      ['scooter', 33, 78],
      ['shirt', 8, 21],
      ['flask', 7, 17],
      ['umbrella', 4, 11],
      ['laptop', 25, 63],
      ['shoes', 9, 18],
    ]);
    const hashes = model.levels.map((level) => hash32(JSON.stringify(model.generate(`pin/${level.id}`, level))));
    expect(model.levels.map((level) => level.id)).toEqual(['10', '14', '20']);
    expect(hashes).toEqual([2966962950, 1575271441, 972582577]);
  });

  for (const level of model.levels) {
    it(`makes boards worth playing: ${level.id} things`, () => {
      for (let k = 0; k < 300; k++) {
        const instance = model.generate(`many/${level.id}/${k}`, level);
        const { things: table, limit } = instance;
        expect(table).toHaveLength(level.things);
        expect(new Set(table.map((thing) => thing.kind)).size).toBe(level.things);
        for (const { kind, weight, value } of table) {
          const [lightest, heaviest] = things[kind].weight;
          expect(weight >= lightest && weight <= heaviest && Number.isInteger(weight), kind).toBe(true);
          // 25 points a kilo, give or take a fifth, in whole points.
          expect(Math.abs(value - 2.5 * weight), kind).toBeLessThanOrEqual(0.5 * weight + 0.5);
          expect(Number.isInteger(value) && value <= 99, kind).toBe(true);
          // Nothing lies there that could never come along.
          expect(weight, kind).toBeLessThanOrEqual(limit);
        }
        expect(limit % 5).toBe(0);
        const total = table.reduce((sum, thing) => sum + thing.weight, 0);
        expect(Math.abs(limit - 0.45 * total)).toBeLessThanOrEqual(0.05 * total + 2.5);

        const best = bestBag(instance);
        const behind = (bag: readonly number[]): number =>
          (100 * (best.value - valueOfBag(instance, bag))) / best.value;
        expect(best.count).toBe(1);
        expect(behind(perKiloBag(instance))).toBeGreaterThanOrEqual(level.perKilo[0]);
        expect(behind(perKiloBag(instance))).toBeLessThanOrEqual(level.perKilo[1]);
        expect(behind(dearestBag(instance))).toBeGreaterThanOrEqual(level.dearest[0]);
        expect(behind(dearestBag(instance))).toBeLessThanOrEqual(level.dearest[1]);
        // Nor is a careful player done at first sight.
        expect(carefulValue(instance)).toBeLessThan(best.value);
        expect(changesToBest(instance, perKiloBag(instance), 5)).toBeGreaterThanOrEqual(3);
      }
    });
  }
});

describe('a careful first try', () => {
  it('takes the best per kilo first, and then the pair that fills the rest best', () => {
    // Per kilo: 0, 1, 2, 3, 4. After 0 only 1 or 4 fit, and 1 is worth more; 1, 2 and 3 together are the best bag.
    const five = tableOf(100, [
      [60, 130],
      [34, 70],
      [33, 67],
      [33, 66],
      [40, 62],
    ]);
    expect(carefulValue(five)).toBe(200);
    expect(bestBag(five)).toEqual({ value: 203, count: 1 });
    // Two things alone are a pair too: here they are the best bag.
    expect(carefulValue(four)).toBe(200);
  });

  it('is the best of all bags that are such a start and at most two others', () => {
    const rng = createRng('careful');
    for (let k = 0; k < 150; k++) {
      const table = smallTable(rng);
      const rate = (i: number) => table.things[i]!.value / table.things[i]!.weight;
      const order = table.things.map((_, i) => i).sort((a, b) => rate(b) - rate(a) || a - b);
      let most = 0;
      for (const bag of bagsOf(table)) {
        const start = order.findIndex((thing) => !bag.includes(thing));
        const others = start === -1 ? 0 : bag.length - start;
        const { weight, points } = countOut(table, bag);
        if (weight <= table.limit && others <= 2) most = Math.max(most, points);
      }
      expect(carefulValue(table)).toBe(most);
    }
  });
});

describe('the best bag', () => {
  it('has neither of the two things both obvious ways take', () => {
    expect(perKiloBag(four)).toEqual([0, 3]);
    expect(dearestBag(four)).toEqual([0, 3]);
    expect(valueOfBag(four, [0, 3])).toBe(190);
    expect(bestBag(four)).toEqual({ value: 200, count: 1 });
    // Two out, two in.
    expect(changesToBest(four, [0, 3], 4)).toBe(4);
    expect(changesToBest(four, [0, 3], 3)).toBeNull();
    expect(changesToBest(four, [2], 3)).toBe(1);
    expect(changesToBest(four, [2, 1], 0)).toBe(0);
  });

  it('is the one that trying every bag finds', () => {
    const rng = createRng('try all');
    let ties = 0;
    for (let k = 0; k < 400; k++) {
      const table = smallTable(rng);
      const { value, bags } = byTryingAll(table);
      expect(bestBag(table)).toEqual({ value, count: bags.length });
      if (bags.length > 1) ties += 1;

      const taken = table.things.map((_, i) => i).filter(() => rng.next() < 0.5);
      const changes = Math.min(
        ...bags.map(
          (bag) => bag.filter((i) => !taken.includes(i)).length + taken.filter((i) => !bag.includes(i)).length
        )
      );
      expect(changesToBest(table, taken, table.things.length)).toBe(changes);
      expect(changesToBest(table, taken, changes)).toBe(changes);
      if (changes > 0) expect(changesToBest(table, taken, changes - 1)).toBeNull();
    }
    // Both kinds of table came up: with one best bag, and with several.
    expect(ties).toBeGreaterThan(80);
    expect(ties).toBeLessThan(320);
  });

  it('is nothing when nothing fits', () => {
    const heavy = tableOf(3, [
      [4, 9],
      [5, 9],
    ]);
    expect(bestBag(heavy)).toEqual({ value: 0, count: 1 });
    expect(perKiloBag(heavy)).toEqual([]);
    expect(isFull(heavy, [])).toBe(true);
  });
});

describe('evaluate', () => {
  it('adds up what is in the bag', () => {
    expect(model.evaluate(four, open(0))).toEqual({ complete: false, valid: true, value: 130, broken: [] });
    expect(model.evaluate(four, closed(1, 2))).toEqual({ complete: true, valid: true, value: 200, broken: [] });
    expect(model.evaluate(four, closed(2, 1))).toEqual(model.evaluate(four, closed(1, 2)));
    expect(model.evaluate(four, model.emptyAnswer(four))).toEqual({
      complete: false,
      valid: true,
      value: 0,
      broken: [],
    });
  });

  it('says by how much a bag is too heavy', () => {
    expect(model.evaluate(four, open(0, 1))).toEqual({
      complete: false,
      valid: false,
      value: 230,
      broken: [{ rule: 'overweight', text: { en: '1.0 kg over the limit', ko: '무게 제한 1.0 kg 초과' } }],
    });
    // Exactly the limit is within it.
    expect(model.evaluate(four, closed(0, 3)).valid).toBe(true);
  });

  it('agrees with counting it all out, one step and one point at a time', () => {
    const rng = createRng('count out');
    const seen = { valid: 0, over: 0 };
    for (let k = 0; k < 600; k++) {
      const level = rng.pick(model.levels);
      const instance = model.generate(`count/${k % 40}`, level);
      const share = rng.next();
      const taken = rng.shuffle(instance.things.map((_, i) => i)).filter(() => rng.next() < share);
      const { weight, points } = countOut(instance, taken);
      const evaluation = model.evaluate(instance, { taken, closed: k % 2 === 0 });
      expect(weightOf(instance, taken)).toBe(weight);
      expect(evaluation).toMatchObject({ complete: k % 2 === 0, valid: weight <= instance.limit, value: points });
      expect(evaluation.broken.map((broken) => broken.text.en)).toEqual(
        weight <= instance.limit ? [] : [`${((weight - instance.limit) / 10).toFixed(1)} kg over the limit`]
      );
      seen[evaluation.valid ? 'valid' : 'over'] += 1;
    }
    expect(Math.min(seen.valid, seen.over)).toBeGreaterThan(100);
  });
});

describe('packing', () => {
  it('puts a thing in, and takes it out again', () => {
    const one = toggle(four, open(), 2);
    expect(one).toEqual(open(2));
    expect(toggle(four, one, 2)).toEqual(open());
    // In the order they were packed.
    expect(toggle(four, open(3), 0).taken).toEqual([3, 0]);
  });

  it('ends the first try when nothing else fits, and not before', () => {
    expect(roomLeft(four, [0])).toBe(40);
    expect(stillFitting(four, [0])).toEqual([3]);
    expect(isFull(four, [0])).toBe(false);
    expect(toggle(four, open(0), 3)).toEqual(closed(0, 3));
    // 1 kg is left, and the lightest thing weighs 4: full, though not to the last gram.
    expect(toggle(four, open(1), 3)).toEqual(closed(1, 3));
    expect(roomLeft(four, [1, 3])).toBe(10);
  });

  it('takes a bag that is too heavy for unfinished, until something comes out', () => {
    const over = toggle(four, open(0), 1);
    expect(over).toEqual(open(0, 1));
    expect(roomLeft(four, over.taken)).toBe(-10);
    expect(stillFitting(four, over.taken)).toEqual([]);
    expect(isFull(four, over.taken)).toBe(false);
    expect(toggle(four, open(1, 2, 3), 3)).toEqual(closed(1, 2));
  });

  it('never opens again: from then on every bag is a finished one', () => {
    let answer = closed(0, 3);
    for (const thing of [0, 3, 1, 0, 0, 2]) {
      answer = toggle(four, answer, thing);
      expect(answer.closed).toBe(true);
    }
    expect(answer.taken).toEqual([1, 2]);
  });
});

describe('an answer from storage', () => {
  it('comes back as it was, half packed, too heavy or finished', () => {
    for (const answer of [open(), open(2), open(0, 1), closed(0, 3), closed(), closed(1), closed(3, 2, 1, 0)]) {
      expect(model.readAnswer(four, JSON.parse(JSON.stringify(answer)))).toEqual(answer);
    }
    // Nothing else comes along.
    expect(model.readAnswer(four, { taken: [2], closed: false, value: 999, extra: {} })).toEqual(open(2));
    expect(Object.is(model.readAnswer(four, { taken: [-0], closed: false })?.taken[0], 0)).toBe(true);
  });

  it('is refused when it is none', () => {
    const holes = [0, 1];
    delete holes[0];
    const refused: unknown[] = [
      {},
      [],
      [[0], false],
      { taken: [0] },
      { closed: false },
      { taken: null, closed: false },
      { taken: 'x', closed: false },
      { taken: '0', closed: false },
      { taken: { 0: 1, length: 1 }, closed: false },
      { taken: new Set([0]), closed: false },
      { taken: [0], closed: 0 },
      { taken: [0], closed: 'false' },
      { taken: [0], closed: null },
      { taken: [4], closed: false },
      { taken: [-1], closed: false },
      { taken: [0.5], closed: false },
      { taken: [Number.NaN], closed: false },
      { taken: [Infinity], closed: false },
      { taken: ['0'], closed: false },
      { taken: [null], closed: false },
      { taken: [undefined], closed: false },
      { taken: [[0]], closed: false },
      { taken: [true], closed: false },
      { taken: [0, 0], closed: false },
      { taken: [0, 1, 0], closed: true },
      { taken: [0, 1, 2, 3, 0], closed: true },
      { taken: holes, closed: false },
      { taken: new Array(3), closed: false },
      { taken: [1e21], closed: false },
      // The board closes the answer with the move that fills the bag.
      open(0, 3),
      open(1, 2),
      // As a key of its own, as JSON makes it, and as what it would be if it were taken for more than that.
      JSON.parse('{"__proto__": {"taken": [0], "closed": false}}'),
      () => open(0),
    ];
    for (const raw of refused) expect(model.readAnswer(four, raw), JSON.stringify(raw)).toBeNull();
  });
});

describe('what stays when optimaru decides the rest', () => {
  const { count, first, isOpen } = model.decisions!;

  it('is what was packed first', () => {
    const bag = closed(3, 0);
    expect(count(four, bag)).toBe(2);
    expect(first(four, bag, 2)).toBe(bag);
    // A beginning is a bag that is still being packed.
    expect(first(four, bag, 1)).toEqual(open(3));
    expect(first(four, bag, 0)).toEqual(open());
  });

  it('is settled for the engine, and nothing is when nothing stays', () => {
    expect(model.toProblem(four, open(3))).toEqual({ ...model.toProblem(four), fixed: [-1, -1, -1, 1] });
    expect(model.toProblem(four, closed(1, 2))).toEqual({ ...model.toProblem(four), fixed: [-1, 1, 1, -1] });
    expect(Object.keys(model.toProblem(four, open()))).not.toContain('fixed');
  });

  it('comes first in the bag that optimaru filled up', () => {
    expect(model.fromSolution(four, { selected: [1, 0, 0, 1] }, open(3))).toEqual(closed(3, 0));
    expect(model.fromSolution(four, { selected: [1, 0, 0, 1] }, open())).toEqual(closed(0, 3));
  });

  it('leaves a rest for as long as something would go in, also after the first try', () => {
    expect(isOpen!(four, closed(0, 3))).toBe(false);
    expect(isOpen!(four, closed(0))).toBe(true);
    expect(isOpen!(four, closed(1, 2))).toBe(false);
  });
});

describe('numbers as the site shows them', () => {
  it('are points and kilograms', () => {
    expect([0, 1, 279, 1234].map((value) => model.format(value, 'en'))).toEqual([
      '0 points',
      '1 point',
      '279 points',
      '1,234 points',
    ]);
    expect([1, 279].map((value) => model.format(value, 'ko'))).toEqual(['1점', '279점']);
    expect(kilos(95, 'en')).toBe('9.5 kg');
    expect(kilos(3, 'ko')).toBe('0.3 kg');
    expect(kilos(120, 'en')).toBe('12.0 kg');
  });
});

describe('the engine\u2019s problem', () => {
  it('is the table and the limit', () => {
    expect(model.toProblem(four)).toEqual({ weight: [60, 50, 50, 40], value: [130, 100, 100, 60], capacity: 100 });
    expect(model.toSolution(four, closed(3, 0))).toEqual({ selected: [1, 0, 0, 1] });
    expect(model.fromSolution(four, { selected: [0, 1, 1, 0] })).toEqual(closed(1, 2));
  });

  it('has a score that is the points, for a bag within the limit', () => {
    expect(model.valueOf({ hard: 0, medium: 0, soft: 190 }, four)).toBe(190);
    expect(Object.is(model.valueOf({ hard: 0, medium: 0, soft: 0 }, four), 0)).toBe(true);
    expect(model.valueOf({ hard: -10, medium: 0, soft: 230 }, four)).toBeNull();
  });
});
