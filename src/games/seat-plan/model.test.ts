import { describe, expect, it } from 'vitest';
import { dailyBoard } from '@/lib/board';
import { levelOf } from '@/lib/game';
import { createRng, hash32 } from '@/lib/rng';
import { isShortest, worthOfBoard } from './generate';
import type { SeatPlanLevel } from './model';
import { model } from './model';
import { names } from './names';
import type { SeatPlanInstance } from './plan';
import { COLUMNS, isStuck, metresOf, roomsApart, swapChange, swapped, turnedTowards, turns, walking } from './plan';

/** Six teams in two rows of rooms:  0 1 2 / 3 4 5. */
const office: SeatPlanInstance = {
  rows: 2,
  teams: [0, 1, 2, 3, 4, 5],
  walks: [
    [0, 1, 9],
    [0, 2, 5],
    [1, 3, 5],
    [2, 4, 2],
    [3, 5, 9],
  ],
  begin: [5, 0, 1, 2, 3, 4],
};
const inOrder = [0, 1, 2, 3, 4, 5];
const evaluate = (...rooms: number[]) => model.evaluate(office, { rooms });

/** Several boards of a level, always the same ones. */
const boardsOf = (level: SeatPlanLevel, count: number): SeatPlanInstance[] =>
  Array.from({ length: count }, (_, k) => model.generate(`many/${level.id}/${k}`, level));

describe('the generator', () => {
  // Written out, not snapshots: a snapshot update must never be able to change a puzzle that people have played.
  it('is pinned: daily board #1', () => {
    const board = dailyBoard(model, '2026-12-24');
    const instance = model.generate(board.seed, levelOf(model, board.level));
    expect(instance).toEqual({
      rows: 3,
      teams: [4, 0, 15, 9, 14, 6, 1, 5, 7],
      walks: [
        [0, 1, 9],
        [1, 2, 9],
        [0, 3, 5],
        [2, 3, 2],
        [0, 4, 2],
        [3, 4, 5],
        [4, 5, 9],
        [1, 6, 2],
        [4, 6, 5],
        [5, 6, 5],
        [2, 7, 2],
        [2, 8, 2],
      ],
      begin: [0, 7, 2, 8, 1, 6, 5, 4, 3],
    });
    expect(instance.teams.map((team) => names.en[team])).toEqual([
      'Finance',
      'Design',
      'Events',
      'Supply',
      'Product',
      'Research',
      'Sales',
      'Support',
      'Press',
    ]);
    expect(worthOfBoard(instance)).toEqual({ best: 68, behind: [5, 14, 20], bySwaps: 33, byPairs: 66 });
  });

  it('is pinned: one board of every size', () => {
    const pins = model.levels.map((level) => {
      const instance = model.generate(`pin/${level.id}`, level);
      return [level.id, hash32(JSON.stringify(instance)), worthOfBoard(instance).best];
    });
    expect(pins).toEqual([
      ['6', 1160309076, 44],
      ['9', 2210184424, 66],
      ['12', 2839978420, 97],
    ]);
  });

  for (const level of model.levels) {
    it(`makes whole offices: ${level.id} rooms`, () => {
      for (const { rows, teams, walks, begin } of boardsOf(level, 60)) {
        const total = level.rows * COLUMNS;
        expect(rows).toBe(level.rows);
        expect(teams).toHaveLength(total);
        expect(new Set(teams).size).toBe(total);
        expect(teams.every((team) => names.en[team] !== undefined)).toBe(true);
        expect([...begin].sort((a, b) => a - b)).toEqual(teams.map((_, room) => room));
        // The walks the level asks for, one entry to a pair.
        expect(walks.map(([, , times]) => times).sort()).toEqual([...level.walks].sort());
        expect(new Set(walks.map(([a, b]) => `${a}-${b}`)).size).toBe(walks.length);
        for (const [a, b] of walks) expect(a >= 0 && a < b && b < total).toBe(true);
        for (let team = 0; team < total; team++) {
          const partners = walks.filter(([a, b]) => a === team || b === team).length;
          expect(partners).toBeGreaterThanOrEqual(1);
          expect(partners).toBeLessThanOrEqual(5);
          // Whoever moves in has somebody to walk to: no decision is made blindly but the first.
          if (team > 0) expect(walks.some(([, b]) => b === team)).toBe(true);
        }
      }
    });
  }

  it('gives nobody a board that plays itself, nor a hopeless one', () => {
    for (const [id, count] of [
      ['6', 120],
      ['9', 120],
      ['12', 20],
    ] as const) {
      const level = levelOf(model, id);
      const { behind, bySwaps, byPairs } = level.merits;
      for (const instance of boardsOf(level, count)) {
        const worth = worthOfBoard(instance);
        // No obvious plan is the best one, and the middle one of them ends within the limits.
        expect(worth.behind[0]).toBeGreaterThan(0);
        expect(worth.behind[1]).toBeGreaterThanOrEqual(behind[0]);
        expect(worth.behind[1]).toBeLessThanOrEqual(behind[1]);
        // Helpful swaps alone get there from some of them, two at a time from more.
        expect(worth.bySwaps).toBeGreaterThanOrEqual(bySwaps[0]);
        expect(worth.bySwaps).toBeLessThanOrEqual(bySwaps[1]);
        expect(worth.byPairs).toBeGreaterThanOrEqual(byPairs);
      }
    }
  });

  it('gives the engine a plan to begin with that no swap makes worse', () => {
    for (const level of model.levels) {
      for (const instance of boardsOf(level, 20)) {
        const { begin } = instance;
        for (let a = 0; a < begin.length; a++) {
          for (let b = a + 1; b < begin.length; b++) expect(swapChange(instance, begin, a, b)).toBeLessThanOrEqual(0);
        }
        expect(walking(instance, begin)).toBeGreaterThan(1.5 * 10 * worthOfBoard(instance).best);
      }
    }
  });
});

describe('the best plan the generator measures against', () => {
  it('is the best of all, by trying all of them', () => {
    const everyPlan = (rooms: number): number[][] => {
      const plans: number[][] = [];
      const grow = (plan: number[]): void => {
        if (plan.length === rooms) plans.push(plan);
        for (let room = 0; room < rooms; room++) if (!plan.includes(room)) grow([...plan, room]);
      };
      grow([]);
      return plans;
    };
    const plans = everyPlan(6);
    expect(plans).toHaveLength(720);
    for (const instance of boardsOf(levelOf(model, '6'), 40)) {
      const walked = plans.map((plan) => walking(instance, plan));
      const best = Math.min(...walked);
      expect(10 * worthOfBoard(instance).best).toBe(best);
      // And it says of the best plans, and of no other, that they are.
      for (const at of [0, 100, 719, walked.indexOf(best), walked.lastIndexOf(best)]) {
        expect(isShortest(instance, plans[at]!)).toBe(walked[at] === best);
      }
    }
  });
});

describe('the walking', () => {
  it('goes along the rows and the columns', () => {
    expect(roomsApart(0, 0)).toBe(0);
    expect(roomsApart(0, 2)).toBe(2);
    expect(roomsApart(0, 3)).toBe(1);
    // Across a corner is two rooms, one along the row and one along the column.
    expect(roomsApart(1, 3)).toBe(2);
    expect(roomsApart(0, 11)).toBe(5);
    expect(roomsApart(11, 0)).toBe(5);
  });

  it('is what the lines add up to, ten metres a room and every pair once', () => {
    // 90 + 100 + 100 + 40 + 180
    expect(office.walks.map((walk) => metresOf(walk, inOrder))).toEqual([90, 100, 100, 40, 180]);
    expect(walking(office, inOrder)).toBe(510);
    // Every pair next door: 10 x (9 + 5 + 5 + 2 + 9).
    expect(walking(office, [1, 2, 0, 5, 3, 4])).toBe(300);
    // Only between teams that have a room.
    expect(walking(office, [])).toBe(0);
    expect(walking(office, [0])).toBe(0);
    expect(walking(office, [0, 5])).toBe(270);
    expect(walking(office, [0, 5, 1])).toBe(320);
  });

  it('is the number of the game', () => {
    expect(evaluate()).toEqual({
      complete: false,
      valid: true,
      value: 0,
      broken: [],
      progress: { done: 0, total: 6 },
    });
    expect(evaluate(0, 5)).toMatchObject({ complete: false, valid: true, value: 270, progress: { done: 2, total: 6 } });
    expect(evaluate(...inOrder)).toMatchObject({ complete: true, valid: true, value: 510 });
    expect(model.format(1230, 'en')).toBe('1,230 m');
    expect(model.format(0, 'ko')).toBe('0 m');
  });

  it('has no number where two teams are in one room', () => {
    const evaluation = evaluate(0, 1, 1);
    expect(evaluation).toMatchObject({ complete: false, valid: false, value: null });
    expect(evaluation.broken.map(({ rule }) => rule)).toEqual(['taken']);
    for (const rooms of [[6], [-1], [0.5], [0, 1, 2, 3, 4, 5, 0]]) expect(evaluate(...rooms).valid).toBe(false);
  });
});

describe('a swap', () => {
  it('puts two teams in each other\u2019s room, and says what that changes', () => {
    const rooms = Object.freeze([...inOrder]);
    expect(swapped(rooms, 4, 5)).toEqual([0, 1, 2, 3, 5, 4]);
    // Team 4 comes 10 m closer to team 2, twice a day, and team 5 as much to team 3, nine times a day.
    expect(swapChange(office, rooms, 4, 5)).toBe(-110);
    expect(swapChange(office, rooms, 5, 4)).toBe(-110);
    const rng = createRng('swaps');
    for (const level of model.levels) {
      const instance = model.generate('swaps', level);
      const plan = rng.shuffle(instance.teams.map((_, room) => room));
      const [a, b] = [rng.int(0, 2), rng.int(3, 5)];
      const there = swapChange(instance, plan, a, b);
      expect(walking(instance, swapped(plan, a, b))).toBe(walking(instance, plan) + there);
      expect(swapChange(instance, swapped(plan, a, b), a, b)).toBe(there === 0 ? 0 : -there);
    }
  });

  it('is known to be of no more use', () => {
    expect(isStuck(office, inOrder)).toBe(false);
    expect(isStuck(office, [1, 2, 0, 5, 3, 4])).toBe(true);
  });
});

describe('a floor turned and mirrored', () => {
  it('is the same floor, in eight ways when it is square and in four when it is not', () => {
    for (const [rows, ways] of [
      [2, 4],
      [3, 8],
      [4, 4],
    ] as const) {
      const all = turns(rows);
      const rooms = Array.from({ length: rows * COLUMNS }, (_, room) => room);
      expect(all).toHaveLength(ways);
      expect(new Set(all.map(String)).size).toBe(ways);
      expect(all[0]).toEqual(rooms);
      for (const turn of all) {
        for (const a of rooms) {
          for (const b of rooms) expect(roomsApart(turn[a]!, turn[b]!)).toBe(roomsApart(a, b));
        }
      }
    }
  });

  it('brings a plan as near to another one as it goes', () => {
    const rng = createRng('turned');
    for (const { rows } of model.levels) {
      const plan = rng.shuffle(Array.from({ length: rows * COLUMNS }, (_, room) => room));
      for (const turn of turns(rows)) {
        const turned = plan.map((room) => turn[room]!);
        expect(turnedTowards(turned, plan, rows)).toEqual(plan);
      }
    }
    // Nothing to turn towards: it stays as it is.
    expect(turnedTowards([2, 1, 0, 5, 4, 3], [], 2)).toEqual([2, 1, 0, 5, 4, 3]);
    // Mirrored it would be the same plan, but the first team has to stay in its corner.
    expect(turnedTowards([2, 1, 0, 5, 4, 3], inOrder, 2)).toEqual(inOrder);
    expect(turnedTowards([2, 1, 0, 5, 4, 3], inOrder, 2, 1)).toEqual([2, 1, 0, 5, 4, 3]);
    // In the middle of the row it may be mirrored.
    expect(turnedTowards([1, 2, 0, 4, 5, 3], [1, 0, 2, 4, 3, 5], 2, 1)).toEqual([1, 0, 2, 4, 3, 5]);
  });
});

describe('a plan taken apart', () => {
  it('is its teams in the order in which they moved in', () => {
    const { count, first } = model.decisions!;
    expect(count(office, { rooms: [] })).toBe(0);
    expect(count(office, { rooms: [4, 0, 2] })).toBe(3);
    expect(first(office, { rooms: [4, 0, 2] }, 2)).toEqual({ rooms: [4, 0] });
    expect(first(office, { rooms: [4, 0, 2] }, 0)).toEqual({ rooms: [] });
  });

  it('tells the engine who stays, by the numbers the engine knows the teams by', () => {
    // The first two teams are the facilities 5 and 0 of the engine: begin says so.
    const { fixed, ...rest } = model.toProblem(office, { rooms: [4, 2] });
    expect(fixed).toEqual([2, -1, -1, -1, -1, 4]);
    // Everything else is the problem as it always is, and that is all of it when nobody stays.
    expect(rest).toEqual(model.toProblem(office));
    expect(model.toProblem(office, { rooms: [] })).toEqual(rest);
    expect(rest).not.toHaveProperty('fixed');
  });
});

describe('a stored answer', () => {
  it('is read back as it was', () => {
    for (const rooms of [[], [4], [5, 0, 2], inOrder]) {
      const answer = { rooms };
      const read = model.readAnswer(office, JSON.parse(JSON.stringify(answer)));
      expect(read).toEqual(answer);
    }
    // Only what belongs to it, and in a list of its own.
    const rooms = [1, 0];
    const read = model.readAnswer(office, { rooms, extra: 'x' });
    expect(read).toEqual({ rooms: [1, 0] });
    expect(read!.rooms).not.toBe(rooms);
  });

  it('is refused when it is anything else', () => {
    const holes: unknown[] = [0, 1];
    holes[3] = 2;
    const hostile: unknown[] = [
      null,
      undefined,
      [],
      [0, 1],
      'rooms',
      {},
      { rooms: null },
      { rooms: 3 },
      { rooms: '012345' },
      { rooms: { 0: 1, length: 1 } },
      { rooms: [0, 0] },
      { rooms: [6] },
      { rooms: [-1] },
      { rooms: [1.5] },
      { rooms: ['1'] },
      { rooms: [true] },
      { rooms: [null] },
      { rooms: [undefined] },
      { rooms: [[0]] },
      { rooms: [Number.NaN] },
      { rooms: [Number.POSITIVE_INFINITY] },
      { rooms: [1e308] },
      { rooms: holes },
      { rooms: [0, 1, 2, 3, 4, 5, 6] },
      { rooms: new Array(1_000_000).fill(0) },
      { rooms: [{ valueOf: () => 1 }] },
    ];
    for (const raw of hostile) expect(model.readAnswer(office, raw)).toBeNull();
  });
});

describe('the teams', () => {
  it('have a short name in both languages, and no two the same', () => {
    expect(names.ko).toHaveLength(names.en.length);
    for (const list of [names.en, names.ko]) expect(new Set(list).size).toBe(list.length);
    for (const name of names.en) expect(name.length).toBeLessThanOrEqual(8);
    for (const name of names.ko) expect(name.length).toBeLessThanOrEqual(4);
  });
});
