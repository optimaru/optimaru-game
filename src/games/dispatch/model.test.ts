import { describe, expect, it } from 'vitest';
import { dailyBoard, freeBoard } from '@/lib/board';
import { levelOf } from '@/lib/game';
import { createRng, hash32 } from '@/lib/rng';
import { layoutMap } from '@/ui/routeMapPaint';
import { compare, fieldOf, fillIn } from './compare';
import { MIN_BITE, draft, nearestFirst, sensibleTry } from './generate';
import { boardData, courierName, duration, model, readBoardData } from './model';
import type { DispatchAnswer, DispatchInstance } from './plan';
import {
  FIELD,
  UNITS_PER_MINUTE,
  besidePlace,
  bestPlace,
  byTheClock,
  courierOf,
  driving,
  firstOf,
  isSound,
  nextPlace,
  placeAt,
  placeNear,
  promiseOf,
  roundOf,
  without,
} from './plan';
import { clock, dealLike, placeLabels, promiseText, share, textWidth } from './view';

/** Doors on one straight road, the depot at 0: the drive between two of them is the difference of their numbers. */
function road(
  places: readonly number[],
  promises: ReadonlyArray<readonly [from: number | null, by: number | null]> = [],
  rest: Partial<DispatchInstance> = {}
): DispatchInstance {
  const all = [0, ...places];
  return {
    orders: places.length,
    couriers: 2,
    capacity: 4,
    open: 540,
    close: 720,
    service: 5,
    points: all.map((x) => ({ x: 100 + 10 * x, y: 400 })),
    load: all.map((_, node) => (node === 0 ? 0 : 1)),
    ready: all.map((_, node) => promises[node - 1]?.[0] ?? 540),
    due: all.map((_, node) => promises[node - 1]?.[1] ?? 720),
    matrix: all.flatMap((a) => all.map((b) => Math.abs(a - b))),
    ...rest,
  };
}

const plan = (...routes: number[][]): DispatchAnswer => ({ routes });
const evaluate = (instance: DispatchInstance, ...routes: number[][]) => model.evaluate(instance, { routes });
const rules = (instance: DispatchInstance, ...routes: number[][]) =>
  evaluate(instance, ...routes).broken.map(({ rule, text }) => `${rule}: ${text.en}`);

describe('the generator', () => {
  // Written out, not snapshots: a snapshot update must never be able to change a puzzle that people have played.
  it('is pinned: daily board #1', () => {
    const board = dailyBoard(model, '2026-12-24');
    const { matrix, points, ...rest } = model.generate(board.seed, levelOf(model, board.level));
    expect(points.map(({ x, y }) => [x, y])).toEqual([
      [438, 374],
      [287, 303],
      [587, 611],
      [504, 64],
      [731, 699],
      [156, 607],
      [342, 79],
      [271, 498],
      [597, 180],
      [881, 692],
      [128, 171],
      [907, 205],
      [903, 434],
    ]);
    expect(rest).toEqual({
      orders: 12,
      couriers: 3,
      capacity: 7,
      open: 540,
      close: 720,
      service: 5,
      load: [0, 1, 3, 1, 2, 1, 2, 2, 1, 1, 1, 1, 2],
      ready: [540, 590, 540, 540, 540, 560, 540, 540, 540, 540, 610, 540, 540],
      due: [720, 720, 630, 670, 630, 720, 650, 650, 720, 610, 640, 580, 600],
    });
    expect(hash32(JSON.stringify(matrix))).toBe(1678444946);
  });

  it('is pinned: one board of every size', () => {
    const small = model.generate('pin/8', levelOf(model, '8'));
    expect(small.points.map(({ x, y }) => [x, y])).toEqual([
      [476, 320],
      [449, 551],
      [657, 183],
      [107, 184],
      [622, 627],
      [194, 496],
      [320, 663],
      [645, 429],
      [831, 357],
    ]);
    // From the depot to every door: whole minutes at 16 units a minute, rounded up.
    expect(small.matrix.slice(0, 9)).toEqual([0, 15, 15, 25, 22, 21, 24, 13, 23]);
    const hashes = model.levels.map((level) => hash32(JSON.stringify(model.generate(`pin/${level.id}`, level))));
    expect(model.levels.map((level) => level.id)).toEqual(['8', '12', '18', '30']);
    expect(hashes).toEqual([1944802528, 645015899, 2734478087, 721925685]);
  });

  for (const level of model.levels) {
    it(`makes boards that can be solved and are worth it: ${level.id} orders`, () => {
      const boards = level.orders > 12 ? 40 : 100;
      const seen = { sizes: new Set<string>(), odd: [] as string[], stranded: 0, done: 0, near: Infinity };
      for (let k = 0; k < boards; k++) {
        const board = model.generate(`many/${level.id}/${k}`, level);
        const { orders, couriers, capacity, open, close, points, load, ready, due, matrix } = board;
        const size = orders + 1;
        const check = (good: boolean, what: string): void => {
          if (!good) seen.odd.push(`${k}: ${what}`);
        };
        seen.sizes.add([orders, couriers, points.length, load.length, ready.length, due.length].join());
        check([...load, ...ready, ...due, ...matrix].every(Number.isInteger), 'whole numbers');
        check(open === 540 && close % 30 === 0 && close > open && close < 24 * 60, 'the working day');
        check(load[0] === 0 && load.slice(1).every((parcels) => parcels >= 1 && parcels <= 3), 'loads');
        check(load.reduce((a, b) => a + b) <= couriers * capacity, 'room for everything');
        check(ready[0] === open && due[0] === close, 'the depot has the whole day');
        points.forEach((p, node) => {
          // No mark and no label under it is cut by the edge.
          check(
            p.x >= 80 && p.x <= FIELD.width - 80 && p.y >= 60 && p.y <= FIELD.height - 90,
            `door ${node} in the field`
          );
          if (node > 0) {
            const [from, to] = [ready[node]!, due[node]!];
            check(from >= open && from < to && to <= close, `promise ${node}`);
            check((from === open || from % 10 === 0) && (to === close || to % 10 === 0), `promise ${node} is round`);
          }
          points.forEach((q, other) => {
            const minutes = matrix[node * size + other]!;
            const square = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
            check(minutes === matrix[other * size + node], 'the same both ways');
            check((minutes * UNITS_PER_MINUTE) ** 2 >= square, 'rounded up');
            check(minutes === 0 || ((minutes - 1) * UNITS_PER_MINUTE) ** 2 < square, 'no more than rounded up');
            if (other > node) seen.near = Math.min(seen.near, Math.sqrt(square));
          });
        });
        // Always to the nearest door that is still in time: somebody is left over, or it is a long way.
        if (nearestFirst(board, 'one by one').left.length > 0) seen.stranded += 1;
        const rng = createRng(`tries/${k}`);
        for (let n = 0; n < 10; n++) {
          const found = sensibleTry(board, rng);
          check(
            found.routes.every((route) => isSound(roundOf(board, route))),
            'a try keeps every promise'
          );
          check(found.drive === driving(board, plan(...found.routes)), 'a try knows its length');
          if (found.left.length === 0) seen.done += 1;
        }
      }
      expect(seen.odd).toEqual([]);
      const nodes = level.orders + 1;
      expect([...seen.sizes]).toEqual([[level.orders, level.couriers, nodes, nodes, nodes, nodes].join()]);
      expect(seen.near).toBeGreaterThanOrEqual(level.spacing);
      expect(seen.stranded / boards).toBeGreaterThan(0.85);
      // A sensible person usually gets everybody served, and not always.
      expect(seen.done / (10 * boards)).toBeGreaterThan(0.6);
      expect(seen.done / (10 * boards)).toBeLessThan(0.97);
    });
  }

  it('hides a plan that keeps every promise, and promises that cost driving', () => {
    const level = levelOf(model, '12');
    let made = 0;
    let costly = 0;
    for (let k = 0; k < 120; k++) {
      const found = draft(createRng(`draft/${k}`), level);
      if (found === null) continue;
      made += 1;
      expect(model.evaluate(found.instance, plan(...found.hidden))).toMatchObject({ complete: true, valid: true });
      expect(found.bound).toBeLessThanOrEqual(driving(found.instance, plan(...found.hidden)));
      if ((found.bound - found.free) * 100 >= MIN_BITE * found.free) costly += 1;
    }
    expect(made).toBeGreaterThan(110);
    expect(costly / made).toBeGreaterThan(0.4);
  });
});

describe('a day, worked out by hand', () => {
  //            10 min   20 min   30 min    12 min the other way round the corner
  const day = road(
    [10, 20, 30, 12],
    [
      [null, null],
      [600, null],
      [null, 600],
      [null, 560],
    ]
  );

  it('drives, waits, serves and comes back', () => {
    expect(roundOf(day, [1, 2])).toEqual({
      visits: [
        { order: 1, arrive: 550, start: 550, leave: 555, late: 0 },
        // There at 9:25, and nobody opens before 10:00.
        { order: 2, arrive: 565, start: 600, leave: 605, late: 0 },
      ],
      drive: 40,
      load: 2,
      over: 0,
      back: 625,
      overtime: 0,
    });
    expect(roundOf(day, [])).toMatchObject({ visits: [], drive: 0, back: 540 });
  });

  it('counts driving only, for a part of the plan and for all of it', () => {
    expect(evaluate(day, [], [])).toEqual({
      complete: false,
      valid: true,
      value: 0,
      broken: [],
      progress: { done: 0, total: 4 },
    });
    // 20 there and back for the first door; the other courier stays.
    expect(evaluate(day, [1], [])).toMatchObject({ complete: false, valid: true, value: 20 });
    // 12 to order 4, 18 on to order 3, 30 home; 10, 10 and 20 for the other.
    expect(evaluate(day, [4, 3], [1, 2])).toEqual({
      complete: true,
      valid: true,
      value: 100,
      broken: [],
      progress: { done: 4, total: 4 },
    });
  });

  it('says who is late, and by how much', () => {
    // 10, 5 at the door, 2 on to order 4: 9:17. Then 18 to order 3: 9:40, in time.
    expect(rules(day, [1, 4, 3], [2])).toEqual([]);
    // After waiting for order 2 until 10:00 it is 10:15 at order 3 and 10:38 at order 4.
    expect(rules(day, [2, 3, 4], [1])).toEqual(['late: A2 is 15 min late', 'late: A3 is 78 min late']);
    expect(evaluate(day, [2, 3, 4], [1])).toMatchObject({ complete: true, valid: false });
    expect(evaluate(day, [], [2, 3]).broken[0]!.text.ko).toBe('B2 배달이 15분 늦습니다');
    // On the minute is in time.
    expect(rules(road([20], [[null, 560]]), [1], [])).toEqual([]);
    expect(rules(road([21], [[null, 560]]), [1], [])).toEqual(['late: A1 is 1 min late']);
  });

  it('says what does not fit, and who comes back too late', () => {
    const heavy = { ...day, load: [0, 2, 2, 1, 3] };
    expect(rules(heavy, [1, 2], [4, 3])).toEqual([]);
    expect(rules(heavy, [1], [4, 2, 3])).toContain('overload: B has no room for 2');
    const short = road([40, 45], [], { close: 635 });
    // 45 there, 5 + 5 at the doors, 45 back: 100 minutes for a day of 95.
    expect(rules(short, [1, 2], [])).toEqual(['closing: A is back 5 min after closing']);
    expect(rules(short, [1], [2])).toEqual([]);
  });

  it('refuses a plan with an order twice', () => {
    expect(evaluate(day, [1, 1], [])).toMatchObject({ complete: false, valid: false, value: null });
    expect(evaluate(day, [1], [1])).toMatchObject({ valid: false, broken: [{ rule: 'once' }] });
    expect(evaluate(day, [9], [])).toMatchObject({ valid: false });
  });
});

describe('a plan, decision by decision', () => {
  // A at door 1 at 9:10 and at door 2 at 9:25, where they wait until 10:00; B at door 4 at 9:12 and at door 3 at 9:35.
  const day = road(
    [10, 20, 30, 12],
    [
      [null, null],
      [600, null],
    ]
  );
  const whole = plan([1, 2], [4, 3]);

  it('goes by the clock, all couriers together', () => {
    expect(byTheClock(day, whole)).toEqual([1, 4, 3, 2]);
    expect([0, 1, 2, 3, 4].map((k) => firstOf(day, whole, k))).toEqual([
      plan([], []),
      plan([1], []),
      plan([1], [4]),
      plan([1], [4, 3]),
      whole,
    ]);
    // Two deliveries that begin in the same minute go by courier.
    expect(byTheClock(road([10, 10]), plan([2], [1]))).toEqual([2, 1]);
  });

  it('settles for the engine what the couriers have, in its sequence', () => {
    expect(model.toProblem(day, plan([], [4, 3])).fixed).toEqual([[], [4, 3]]);
    expect(model.toProblem(day)).not.toHaveProperty('fixed');
  });
});

describe('the moves', () => {
  const day = road(
    [10, 20, 30, 40, 15],
    [
      [null, null],
      [null, null],
      [null, 575],
      [null, null],
      [null, 560],
    ]
  );

  it('give, take off and put back without touching the plan they start from', () => {
    const start = Object.freeze(plan([1, 2], [3]));
    expect(placeAt(start, 4, 1, 0)).toEqual(plan([1, 2], [4, 3]));
    expect(placeAt(start, 1, 1, 1)).toEqual(plan([2], [3, 1]));
    // Within one route the place counts in the route without the order.
    expect(placeAt(start, 1, 0, 1)).toEqual(plan([2, 1], [3]));
    expect(without(start, 2)).toEqual(plan([1], [3]));
    expect(without(start, 4)).toEqual(start);
    expect(start).toEqual(plan([1, 2], [3]));
    expect([1, 2, 3, 4].map((order) => courierOf(start, order))).toEqual([0, 0, 1, -1]);
  });

  it('make a given order the next stop while that is in time', () => {
    expect(nextPlace(day, plan([1, 2], []), 4, 0)).toMatchObject({ courier: 0, place: 2, harm: 0 });
    // Order 3 is promised by 9:35. After doors 1 and 2 the courier gets there at 9:40; before door 2 at 9:35.
    expect(nextPlace(day, plan([1, 2], []), 3, 0)).toMatchObject({ place: 1, harm: 0 });
    // Order 5 by 9:20 fits nowhere behind order 4: it is the next stop all the same, and says how late that is.
    const late = nextPlace(day, plan([4], []), 5, 0);
    expect(late).toMatchObject({ place: 0, harm: 0 });
    const full = nextPlace({ ...day, capacity: 1 }, plan([4], []), 5, 0);
    expect(full.place).toBe(1);
    expect(full.harm).toBeGreaterThan(0);
    expect(full.round).toMatchObject({ over: 1 });
  });

  it('find the cheapest place that breaks nothing', () => {
    const { place, round, harm } = bestPlace(day, plan([1, 4], [2, 3]), 2, 0);
    expect([place, round.drive, harm]).toEqual([1, 80, 0]);
    // Cheaper is not better when somebody then waits in vain.
    const tight = road(
      [10, 30, 20],
      [
        [null, null],
        [null, 570],
        [null, null],
      ]
    );
    expect(bestPlace(tight, plan([2], []), 3, 0)).toMatchObject({ place: 1, harm: 0 });
  });

  it('put an order beside another, on the better side', () => {
    expect(besidePlace(day, plan([1, 4], [2]), 2, 4)).toMatchObject({ courier: 0, place: 1 });
    expect(besidePlace(day, plan([1, 4], [2]), 2, 1)).toMatchObject({ courier: 0, place: 1 });
    expect(besidePlace(day, plan([1, 4], [2]), 2, 3)).toBeNull();
  });

  it('put a dragged order into the leg under the pointer', () => {
    const triangle: DispatchInstance = {
      ...road([10, 10, 5]),
      points: [
        { x: 100, y: 100 },
        { x: 500, y: 100 },
        { x: 500, y: 500 },
        { x: 300, y: 700 },
      ],
    };
    const start = plan([1, 2], []);
    expect(placeNear(triangle, start, 3, { x: 300, y: 110 })).toMatchObject({ courier: 0, place: 0 });
    expect(placeNear(triangle, start, 3, { x: 510, y: 300 })).toMatchObject({ courier: 0, place: 1 });
    expect(placeNear(triangle, start, 3, { x: 290, y: 310 })).toMatchObject({ courier: 0, place: 2 });
    // With nobody on the road there is no line to drop it on.
    expect(placeNear(triangle, plan([], []), 3, { x: 300, y: 110 })).toBeNull();
    expect(placeNear(triangle, plan([3], []), 3, { x: 300, y: 110 })).toBeNull();
  });
});

describe('stored answers', () => {
  const day = road([10, 20, 30]);

  it('come back as they were, unfinished ones too', () => {
    for (const answer of [plan([], []), plan([2], []), plan([3, 1], [2])]) {
      expect(model.readAnswer(day, JSON.parse(JSON.stringify(answer)))).toEqual(answer);
    }
  });

  it('are refused when this board cannot have made them, whatever they are', () => {
    const hostile: unknown[] = [
      { routes: [[1, 2, 3]] },
      { routes: [[1], [2], [3]] },
      { routes: [[1], [1]] },
      { routes: [[1, 2], [2]] },
      { routes: [[0], []] },
      { routes: [[4], []] },
      { routes: [[-1], []] },
      { routes: [[1.5], []] },
      { routes: [[Number.NaN], []] },
      { routes: [[Infinity], []] },
      { routes: [['1'], []] },
      { routes: [[[1]], []] },
      { routes: [[null], []] },
      { routes: ['12', []] },
      { routes: [{ length: 1, 0: 1 }, []] },
      { routes: { length: 2, 0: [1], 1: [] } },
      { routes: [new Array(1e6), []] },
      // A hole in an array reads as undefined.
      { routes: [new Array(2), []] },
      JSON.parse('{"__proto__": {"routes": [[1], []]}}'),
      Object.create(null),
      [[1], []],
      () => [[1], []],
    ];
    for (const raw of hostile) expect(model.readAnswer(day, raw), String(JSON.stringify(raw)).slice(0, 80)).toBeNull();
  });

  it('are copies: what is stored cannot change under the board', () => {
    const raw = { routes: [[1], [2]], extra: 'gone' };
    const answer = model.readAnswer(day, raw);
    raw.routes[0]!.push(3);
    expect(answer).toEqual(plan([1], [2]));
  });
});

describe('the words', () => {
  it('write a time behind the wheel in both languages', () => {
    // With spaces that do not break: a number is never torn apart at the end of a line.
    const minutes = [0, 45, 60, 64, 186];
    const english = ['0 min', '45 min', '1 h 00 min', '1 h 04 min', '3 h 06 min'];
    const korean = ['0분', '45분', '1시간', '1시간 4분', '3시간 6분'];
    expect(minutes.map((n) => duration(n, 'en'))).toEqual(english.map((words) => words.replaceAll(' ', '\u00a0')));
    expect(minutes.map((n) => duration(n, 'ko'))).toEqual(korean.map((words) => words.replaceAll(' ', '\u00a0')));
  });

  it('write clocks, promises and couriers', () => {
    const day = road(
      [10, 20, 30, 40],
      [
        [null, null],
        [660, null],
        [null, 640],
        [630, 660],
      ]
    );
    expect([540, 605, 780].map(clock)).toEqual(['9:00', '10:05', '13:00']);
    expect([1, 2, 3, 4].map((order) => promiseOf(day, order))).toEqual(['none', 'from', 'by', 'between']);
    expect([1, 2, 3, 4].map((order) => promiseText(day, order, 'en'))).toEqual([
      '',
      'from 11:00',
      'by 10:40',
      '10:30\u201311:00',
    ]);
    expect([2, 3].map((order) => promiseText(day, order, 'ko'))).toEqual(['11:00부터', '10:40까지']);
    expect([1, 2, 3, 4].map((order) => promiseText(day, order, 'en', true))).toEqual([
      '',
      '11:00\u2013',
      '\u201310:40',
      '10:30\u201311:00',
    ]);
    expect([540, 630, 720].map((time) => share(day, time))).toEqual([0, 0.5, 1]);
    expect([0, 1, 4].map(courierName)).toEqual(['A', 'B', 'E']);
  });
});

describe('two plans side by side', () => {
  const day = road([10, 20, 30, 40, 50, 60], [], { couriers: 3 });

  it("deals optimaru's routes to the couriers who have most of them already", () => {
    expect(dealLike(plan([1, 2], [3, 4], [5, 6]), plan([5, 6, 4], [1, 2], [3]))).toEqual(plan([1, 2], [3], [5, 6, 4]));
    expect(dealLike(plan([1], [2], []), plan([], [], [2, 1]))).toEqual(plan([2, 1], [], []));
  });

  it('draws what they share once, and green only where optimaru drives another way', () => {
    const { scene, moved, theirs } = compare(day, plan([1, 2], [3, 4], [5, 6]), plan([4, 5, 6], [2, 1], [3]), 'both');
    expect(theirs).toEqual(plan([2, 1], [3], [4, 5, 6]));
    expect(moved).toEqual(new Map([[4, 'C']]));
    const drawn = (color: unknown, style?: string) =>
      scene.routes
        .filter((route) => route.color === color && route.style === style)
        .map((route) => route.path.join('-'));
    // A leg driven the other way is the same leg.
    expect(drawn(2)).toEqual(['0-1', '1-2', '2-0']);
    expect(drawn(1)).toEqual(['0-3', '4-0']);
    expect(drawn(1, 'ghost')).toEqual(['3-4']);
    expect(drawn(4, 'ghost')).toEqual(['0-5']);
    expect(drawn('go')).toEqual(['4-5']);
  });

  it('draws one plan when both found the same routes', () => {
    const { scene, moved, theirs } = compare(day, plan([1, 2], [3, 4], [5, 6]), plan([6, 5], [1, 2], [4, 3]), 'both');
    expect([moved, theirs]).toEqual([null, null]);
    expect(scene.routes.some((route) => route.color === 'go')).toBe(false);
  });

  it('draws an unfinished answer of the replay with its orders still waiting', () => {
    const { scene } = compare(day, plan([1, 2], [3, 4], [5, 6]), plan([1, 2], [3], []), 'rival');
    expect(scene.markers.filter((marker) => marker.state === 'open').map((marker) => marker.node)).toEqual([4, 5, 6]);
    expect(scene.routes.every((route) => route.color === 'go')).toBe(true);
  });
});

describe('"Optimize from here"', () => {
  const day = road([10, 20, 30, 40, 50, 60], [], { couriers: 3 });
  const lines = ({ scene }: ReturnType<typeof fillIn>): string[] =>
    scene.routes.map(({ id, path, color, style = '' }) =>
      `${id.split(':')[0]} ${path.join('-')} ${color} ${style}`.trim()
    );
  const marks = ({ scene }: ReturnType<typeof fillIn>): string[] =>
    scene.markers.slice(1).map(({ label = 'open', color }) => `${label} ${color}`);

  it('leaves the player\u2019s part as it is on the board, and adds the rest in green', () => {
    const keep = plan([1, 2], [3], []);
    const filled = fillIn(day, keep, keep, plan([1, 2], [3, 4], [6, 5]));
    // Nothing is added to A's day, so the way home is A's as well. The map keeps what has the id it had on the board.
    expect(lines(filled)).toEqual(['fill1 3-4-0 go', 'fill2 0-6-5-0 go', 'mine0 0-1-2-0 2', 'mine1 0-3 1']);
    expect(marks(filled)).toEqual(['A1 2', 'A2 2', 'B1 1', 'B2 goInk', 'C1 goInk', 'C2 goInk']);
  });

  it('shows the board as it was while the engine works', () => {
    const keep = plan([1, 2], [3], []);
    const waiting = fillIn(day, keep, keep, keep);
    expect(lines(waiting)).toEqual(['home0 2-0 2 dashed', 'home1 3-0 1 dashed', 'mine0 0-1-2 2', 'mine1 0-3 1']);
    expect(marks(waiting)).toEqual(['A1 2', 'A2 2', 'B1 1', 'open idle', 'open idle', 'open idle']);
  });

  it('shows what is gone from a finished plan, and new days beside the old ones they are most like', () => {
    const mine = plan([1, 2], [3, 4], [5, 6]);
    const filled = fillIn(day, mine, plan([1], [], []), plan([1, 2], [5, 6, 4], [3]));
    expect(filled.front).toEqual(plan([1, 2], [3], [5, 6, 4]));
    expect(lines(filled)).toEqual([
      '1ghost 3-4 1 ghost',
      '4ghost 6-0 4 ghost',
      'fill0 1-2-0 go',
      'fill1 0-3-0 go',
      'fill2 0-5-6-4-0 go',
      'mine0 0-1 2',
    ]);
    // A courier who has begun goes on with their own day, whoever had more of it before.
    expect(fillIn(day, mine, plan([1], [], []), plan([1, 3, 4], [2], [5, 6])).front).toEqual(
      plan([1, 3, 4], [2], [5, 6])
    );
  });

  it('is the player\u2019s own plan when all of it stays', () => {
    const mine = plan([1, 2], [3, 4], [5, 6]);
    expect(lines(fillIn(day, mine, mine, mine))).toEqual(['mine0 0-1-2-0 2', 'mine1 0-3-4-0 1', 'mine2 0-5-6-0 4']);
  });
});

describe('the promises on the map', () => {
  it('keeps every promise readable: inside the box, and clear of the other doors and promises', () => {
    // The map's box on a phone of 360 pixels, and the smallest one on the home page.
    for (const [width, height, id] of [
      [326, 261, '12'],
      [326, 261, '18'],
      [304, 196, '12'],
    ] as const) {
      let labels = 0;
      let covered = 0;
      for (let k = 0; k < 60; k++) {
        const board = model.generate(`labels/${k}`, levelOf(model, id));
        const layout = layoutMap({ ...fieldOf(board), routes: [], markers: [] }, width, height);
        const boxes = placeLabels(board, layout, 11, 'ko').flatMap(({ x, y, text }, node) => {
          const half = (11 * textWidth(text)) / 2;
          return text === '' ? [] : [{ node, left: x - half, right: x + half, top: y - 5, bottom: y + 5 }];
        });
        for (const box of boxes) {
          expect(Math.min(box.left, box.top, width - box.right, height - box.bottom)).toBeGreaterThanOrEqual(0);
          labels += 1;
          const area = (other: { left: number; right: number; top: number; bottom: number }): number =>
            Math.max(0, Math.min(box.right, other.right) - Math.max(box.left, other.left)) *
            Math.max(0, Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top));
          const pins = board.points.map(({ x, y }) => {
            const [px, py] = [layout.offsetX + x * layout.scale, layout.offsetY + y * layout.scale];
            const r = 0.9 * layout.radius;
            return { left: px - r, right: px + r, top: py - r, bottom: py + r };
          });
          const hidden =
            pins.reduce((sum, pin, node) => sum + (node === box.node ? 0 : area(pin)), 0) +
            boxes.reduce((sum, other) => sum + (other === box ? 0 : area(other)), 0);
          if (hidden > 0.15 * (box.right - box.left) * 10) covered += 1;
        }
      }
      expect(labels).toBeGreaterThan(400);
      expect(covered / labels, `${id} orders in ${width} x ${height}`).toBeLessThan(0.01);
    }
  });

  it('writes the promises short where the doors are close together', () => {
    const board = model.generate('labels/0', levelOf(model, '30'));
    const texts = (width: number, height: number) => {
      const layout = layoutMap({ ...fieldOf(board), routes: [], markers: [] }, width, height);
      return placeLabels(board, layout, 11, 'en').map(({ text }) => text);
    };
    const orders = board.points.map((_, node) => node).slice(1);
    expect(texts(571, 371).slice(1)).toEqual(orders.map((order) => promiseText(board, order, 'en')));
    expect(texts(356, 285).slice(1)).toEqual(orders.map((order) => promiseText(board, order, 'en', true)));
  });
});

describe('the bridge to the Lab', () => {
  it('hands a board over as plain numbers, with the clock at 0 when the depot opens', () => {
    const day = road(
      [10, 20],
      [
        [600, null],
        [null, 640],
      ],
      { load: [0, 2, 3] }
    );
    expect(boardData(day)).toEqual({
      n: 2,
      x: [100, 200, 300],
      y: [400, 400, 400],
      demand: [0, 2, 3],
      ready: [0, 60, 0],
      due: [180, 180, 100],
      service: [0, 5, 5],
      capacity: 4,
      vehicles: 2,
      matrix: [0, 10, 20, 10, 0, 10, 20, 10, 0],
    });
  });

  it('finds the board that the link under the result names', () => {
    const { next } = model.text;
    for (const board of [dailyBoard(model, '2026-12-24'), freeBoard(model, '18', 'k3x9qf')]) {
      const asked = new URLSearchParams(next!.query!(board)).get('board')!;
      const colon = asked.indexOf(':');
      const data = readBoardData(asked.slice(0, colon), asked.slice(colon + 1));
      expect(data).toEqual(boardData(model.generate(board.seed, levelOf(model, board.level))));
    }
    expect(readBoardData('13', 'dispatch/k3x9qf')).toBeNull();
    expect(readBoardData('12', '')).toBeNull();
    expect(readBoardData('__proto__', 'x')).toBeNull();
  });
});
