import { describe, expect, it } from 'vitest';
import type { Rng } from '@/lib/rng';
import { createRng } from '@/lib/rng';
import { model } from './model';
import type { Order, WholeWorksAnswer, WholeWorksInstance } from './week';
import { bookWeek, emptyWeek, flip, orderCost, switchesBetween, wayOf } from './week';

/** Two colours, two regions, one run and one trip a day; a run costs 5, a trip 4 to region 0 and 7 to region 1. */
const small = (orders: Order[]): WholeWorksInstance => ({
  days: 5,
  colours: 2,
  regions: 2,
  runsPerDay: 1,
  tripsPerDay: 1,
  runCost: 5,
  tripCost: [4, 7],
  stockCost: 1,
  lateCost: 3,
  orders,
});

/** Calendars as one would draw them: a letter or a digit is on, a dot is off. */
const drawn = (runs: string[], trips: string[]): WholeWorksAnswer => {
  const read = (rows: string[]): number[] => rows.flatMap((row) => [...row].map((mark) => (mark === '.' ? 0 : 1)));
  return { runs: read(runs), trips: read(trips) };
};

describe('the way of an order', () => {
  const order: Order = { colour: 0, region: 0, boxes: 2, due: 2 };
  const instance = small([order]);
  const way = (run: string, trip: string) => wayOf(instance, drawn([run, '.....'], [trip, '.....']), order);

  it('is free when it is made and driven out on its due day', () => {
    expect(way('..A..', '..1..')).toEqual({ run: 2, trip: 2, nights: 0, daysLate: 0, stock: 0, late: 0 });
  });

  it('pays for every night before the due day, wherever the paint waits', () => {
    // Made on Monday for Wednesday: two nights for two boxes, whether the truck goes on Monday or on Wednesday.
    expect(way('A....', '..1..')).toEqual({ run: 0, trip: 2, nights: 2, daysLate: 0, stock: 4, late: 0 });
    expect(way('A....', '1....')).toEqual({ run: 0, trip: 0, nights: 2, daysLate: 0, stock: 4, late: 0 });
  });

  it('pays for every day after the due day, and for the nights before it', () => {
    expect(way('...A.', '....1')).toEqual({ run: 3, trip: 4, nights: 0, daysLate: 2, stock: 0, late: 12 });
    expect(way('.A...', '...1.')).toEqual({ run: 1, trip: 3, nights: 1, daysLate: 1, stock: 2, late: 6 });
  });

  it('takes the cheapest pair of a run and a later or same-day trip', () => {
    // The truck of Wednesday cannot take what is made on Thursday: Monday's run it is.
    expect(way('A..A.', '..1..')).toMatchObject({ run: 0, trip: 2, stock: 4, late: 0 });
    // Thursday's truck could take Thursday's paint one day late (6): Monday's costs 4 with Wednesday's truck.
    expect(way('A..A.', '..11.')).toMatchObject({ run: 0, trip: 2 });
    // Without that truck Monday's paint would cost 4 + 6.
    expect(way('A..A.', '...1.')).toMatchObject({ run: 3, trip: 3, stock: 0, late: 6 });
  });

  it('settles ties: least late, then the latest run, then the latest trip', () => {
    const late: Order = { ...order, due: 3 };
    // Three nights early or one day late: 3 a box either way.
    const both = wayOf(instance, drawn(['A...A', '.....'], ['1...1', '.....']), late);
    expect(both).toMatchObject({ run: 0, trip: 0, stock: 6, late: 0 });
    // Which truck brings it before its due day makes no difference to the cost: the last of them.
    expect(way('A....', '111..')).toMatchObject({ run: 0, trip: 2 });
    // Two runs after the due day for the same truck: the last one.
    expect(way('...AA', '....1')).toMatchObject({ run: 4, trip: 4 });
  });

  it('does not exist without a run, without a trip, or when every truck leaves before the paint is made', () => {
    expect(way('.....', '11111')).toBeNull();
    expect(way('AAAAA', '.....')).toBeNull();
    expect(way('...AA', '111..')).toBeNull();
    expect(orderCost(instance, order, 3, 2)).toBeNull();
    expect(orderCost(instance, order, 1, 3)).toBe(8);
  });
});

describe('the books of a week', () => {
  const instance = small([
    { colour: 0, region: 0, boxes: 2, due: 0 },
    { colour: 1, region: 0, boxes: 1, due: 2 },
    { colour: 0, region: 1, boxes: 3, due: 4 },
  ]);

  it('are nothing for an empty week', () => {
    const books = bookWeek(instance, emptyWeek(instance));
    expect(books).toMatchObject({ runs: 0, trips: 0, stock: 0, late: 0, total: 0, missing: 3 });
    expect(books.ways).toEqual([null, null, null]);
  });

  it('name every department', () => {
    // A runs on Monday and Friday, B on Tuesday; region 1 gets a truck on Tuesday, region 2 on Friday.
    const books = bookWeek(instance, drawn(['A...A', '.B...'], ['.1...', '....2']));
    expect(books).toMatchObject({ runs: 15, trips: 11, stock: 1, late: 6, total: 33, missing: 0 });
    expect(books.ways.map((way) => way && [way.run, way.trip])).toEqual([
      [0, 1],
      [1, 1],
      [4, 4],
    ]);
    expect(books.runsOver).toEqual([0, 0, 0, 0, 0]);
  });

  it('charge for a run and a trip that nobody needs', () => {
    const books = bookWeek(instance, drawn(['A..AA', '.B...'], ['.1.1.', '....2']));
    expect(books).toMatchObject({ runs: 20, trips: 15, stock: 1, late: 6, total: 42 });
  });

  it('count what is above the room of a day', () => {
    const books = bookWeek(instance, drawn(['AA...', '.B...'], ['1..11', '1..2.']));
    expect(books.runsOver).toEqual([0, 1, 0, 0, 0]);
    expect(books.tripsOver).toEqual([1, 0, 0, 1, 0]);
  });
});

/** The rules once more, in the plainest way: every order looks at every pair of days. */
function slowBooks(instance: WholeWorksInstance, answer: WholeWorksAnswer) {
  const { days } = instance;
  const isOn = (calendar: readonly number[], row: number, day: number) => calendar.slice(row * days)[day] === 1;
  const books = { runs: 0, trips: 0, stock: 0, late: 0, missing: 0, pairs: [] as (string | null)[] };
  for (let colour = 0; colour < instance.colours; colour++) {
    for (let day = 0; day < days; day++) if (isOn(answer.runs, colour, day)) books.runs += instance.runCost;
  }
  for (let region = 0; region < instance.regions; region++) {
    for (let day = 0; day < days; day++) if (isOn(answer.trips, region, day)) books.trips += instance.tripCost[region]!;
  }
  for (const { colour, region, boxes, due } of instance.orders) {
    const pairs: { run: number; trip: number; early: number; late: number; cost: number }[] = [];
    for (let run = 0; run < days; run++) {
      for (let trip = 0; trip < days; trip++) {
        if (run > trip || !isOn(answer.runs, colour, run) || !isOn(answer.trips, region, trip)) continue;
        let early = 0;
        for (let night = run; night < due; night++) early += boxes * instance.stockCost;
        let late = 0;
        for (let day = due; day < trip; day++) late += boxes * instance.lateCost;
        pairs.push({ run, trip, early, late, cost: early + late });
      }
    }
    pairs.sort((a, b) => a.cost - b.cost || a.late - b.late || b.run - a.run || b.trip - a.trip);
    const [first] = pairs;
    if (first) {
      books.stock += first.early;
      books.late += first.late;
    } else {
      books.missing += 1;
    }
    books.pairs.push(first ? `${first.run}-${first.trip}` : null);
  }
  return books;
}

const calendarOf = (rng: Rng, length: number, chance: number): number[] =>
  Array.from({ length }, () => (rng.chance(chance) ? 1 : 0));

describe('the books', () => {
  for (const level of model.levels) {
    it(`agree with a slow count of the same rules: ${level.id}`, () => {
      const rng = createRng(`books/${level.id}`);
      let whole = 0;
      for (let k = 0; k < 10; k++) {
        const instance = model.generate(`books/${level.id}/${k}`, level);
        for (let a = 0; a < 40; a++) {
          // From nearly empty to nearly full, wasteful switches and days above their room included.
          const chance = (a % 10) / 10 + 0.05;
          const answer: WholeWorksAnswer = {
            runs: calendarOf(rng, instance.colours * instance.days, chance),
            trips: calendarOf(rng, instance.regions * instance.days, chance),
          };
          const books = bookWeek(instance, answer);
          const { pairs, ...slow } = slowBooks(instance, answer);
          expect(books).toMatchObject(slow);
          expect(books.total).toBe(slow.runs + slow.trips + slow.stock + slow.late);
          expect(books.ways.map((way) => way && `${way.run}-${way.trip}`)).toEqual(pairs);
          whole += books.missing === 0 ? 1 : 0;
        }
      }
      expect(whole).toBeGreaterThan(50);
      expect(whole).toBeLessThan(350);
    });
  }
});

describe('a switch', () => {
  const instance = small([{ colour: 0, region: 0, boxes: 1, due: 0 }]);

  it('turns over one entry of one calendar and leaves the answer it came from alone', () => {
    const empty = emptyWeek(instance);
    const one = flip(instance, empty, 'runs', 1, 3);
    expect(one.runs).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 1, 0]);
    expect(one.trips).toEqual(empty.trips);
    expect(empty.runs).not.toContain(1);
    expect(flip(instance, one, 'runs', 1, 3)).toEqual(empty);
    expect(switchesBetween(one, empty)).toBe(1);
    expect(switchesBetween(flip(instance, one, 'trips', 0, 0), empty)).toBe(2);
  });

  it('moves no order of another row', () => {
    // The sentence the board is built on: a run moves orders of its colour, a trip orders of its region.
    const level = model.levels[1]!;
    const rng = createRng('local');
    for (let k = 0; k < 10; k++) {
      const board = model.generate(`local/${k}`, level);
      const answer = { runs: calendarOf(rng, 20, 0.4), trips: calendarOf(rng, 20, 0.4) };
      const before = bookWeek(board, answer).ways;
      for (const calendar of ['runs', 'trips'] as const) {
        const row = rng.int(0, 3);
        const after = bookWeek(board, flip(board, answer, calendar, row, rng.int(0, 4))).ways;
        board.orders.forEach((order, i) => {
          if ((calendar === 'runs' ? order.colour : order.region) !== row) expect(after[i]).toEqual(before[i]);
        });
      }
    }
  });
});
