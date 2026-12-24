import { describe, expect, it } from 'vitest';
import { dailyBoard } from '@/lib/board';
import { levelOf } from '@/lib/game';
import { createRng, hash32 } from '@/lib/rng';
import type { Load, Truck } from './floor';
import {
  cellsLoaded,
  cellsOf,
  has,
  holesOf,
  inTheWay,
  isPacked,
  landingOn,
  landingUnder,
  leftOut,
  placesFor,
  reachOf,
  sizeOf,
  swapOn,
  swapUnder,
  takenBy,
  turnedInPlace,
} from './floor';
import { OBVIOUS_GAP, carefulGap, fillsInRows, obviousGaps } from './generate';
import type { LoadUpAnswer } from './model';
import { model, putBox, takeOff } from './model';

const { evaluate, readAnswer } = model;
/** Boards of every size, for the tests that need many of them. */
const boardsOf = (count: number): Truck[] =>
  Array.from({ length: count }, (_, k) => {
    const level = model.levels[k % model.levels.length]!;
    return model.generate(`${level.id}/${k}`, level);
  });
const empty: LoadUpAnswer = { loaded: [], closed: false };

/** A floor of 6 by 4 cells; the first four boxes cover it: 12 + 4 + 4 + 4 cells. */
const truck: Truck = {
  cols: 6,
  rows: 4,
  boxes: [
    [4, 3],
    [4, 1],
    [2, 2],
    [2, 2],
    [3, 3],
    [2, 1],
  ],
};
const full: Load[] = [
  [0, 0, 0, 0],
  [1, 0, 3, 0],
  [2, 4, 0, 0],
  [3, 4, 2, 0],
];

/** The cells a box lies on, one by one. */
function cellsUnder(board: Truck, [box, x, y, turned]: Load): string[] {
  const [long, short] = board.boxes[box]!;
  const cells: string[] = [];
  for (let a = 0; a < long; a++) {
    for (let b = 0; b < short; b++) cells.push(`${x + (turned ? b : a)},${y + (turned ? a : b)}`);
  }
  return cells;
}

/** What the rules say about a load, cell by cell and without a single function of the game. */
function counted(board: Truck, loaded: readonly Load[]): { cells: number; broken: string[] } {
  const broken = new Set<string>();
  const taken = new Set<string>();
  const seen = new Set<number>();
  const isOutside = (cell: string): boolean => {
    const [col, row] = cell.split(',').map(Number) as [number, number];
    return col < 0 || row < 0 || col >= board.cols || row >= board.rows;
  };
  for (const load of loaded) {
    if (seen.has(load[0])) broken.add('once');
    seen.add(load[0]);
    const cells = cellsUnder(board, load);
    if (cells.some(isOutside)) broken.add('inside');
    else if (cells.some((cell) => taken.has(cell))) broken.add('overlap');
    // Only a box that stands properly takes its cells, as in the game.
    else for (const cell of cells) taken.add(cell);
  }
  return { cells: taken.size, broken: [...broken].sort() };
}

/**
 * Whether some of the boxes cover the whole floor: a search of its own that fills cell after cell. It begins again
 * in another order when it has been at it for long, and says no only after it has tried everything.
 */
function canBeFilled({ cols, rows, boxes }: Truck): boolean {
  const rng = createRng('fill the floor');
  for (let round = 0; round < 1000; round++) {
    const kinds = rng.shuffle([...new Set(boxes.map((box) => box.join('x')))]).map((name) => {
      const [long, short] = name.split('x').map(Number) as [number, number];
      const lying: [number, number] = [long, short];
      return {
        ways: long === short ? [lying] : rng.shuffle([lying, [short, long] as [number, number]]),
        left: boxes.filter((box) => box.join('x') === name).length,
      };
    });
    const taken = new Array<boolean>(cols * rows).fill(false);
    let steps = 0;
    const fill = (from: number): boolean => {
      steps++;
      const at = taken.indexOf(false, from);
      if (at < 0) return true;
      for (const kind of kinds) {
        for (const [dx, dy] of kind.left > 0 ? kind.ways : []) {
          if ((at % cols) + dx > cols || Math.floor(at / cols) + dy > rows) continue;
          const cells = Array.from({ length: dx * dy }, (_, i) => at + (i % dx) + Math.floor(i / dx) * cols);
          if (cells.some((cell) => taken[cell])) continue;
          for (const cell of cells) taken[cell] = true;
          kind.left--;
          if (fill(at)) return true;
          if (steps > 2000) return false;
          kind.left++;
          for (const cell of cells) taken[cell] = false;
        }
      }
      return false;
    };
    if (fill(0)) return true;
    if (steps <= 2000) return false;
  }
  return false;
}

/** Every way to cover a small floor to the last cell with some of the boxes, as [x, y, dx, dy] of each. */
function fullFloors({ cols, rows, boxes }: Truck): number[][][] {
  const floors: number[][][] = [];
  const taken = new Array<boolean>(cols * rows).fill(false);
  const down: number[][] = [];
  const left = new Set(boxes.keys());
  const fill = (): void => {
    const at = taken.indexOf(false);
    if (at < 0) {
      floors.push([...down]);
      return;
    }
    const [x, y] = [at % cols, Math.floor(at / cols)];
    const tried = new Set<string>();
    for (const box of [...left]) {
      const [long, short] = boxes[box]!;
      for (const [dx, dy] of [
        [long, short],
        [short, long],
      ] as const) {
        const cells = Array.from({ length: dx * dy }, (_, i) => at + (i % dx) + Math.floor(i / dx) * cols);
        if (tried.has(`${dx}x${dy}`) || x + dx > cols || y + dy > rows || cells.some((cell) => taken[cell])) continue;
        tried.add(`${dx}x${dy}`);
        for (const cell of cells) taken[cell] = true;
        left.delete(box);
        down.push([x, y, dx, dy]);
        fill();
        down.pop();
        left.add(box);
        for (const cell of cells) taken[cell] = false;
      }
    }
  };
  fill();
  return floors;
}

describe('the generator', () => {
  // Written out, not snapshots: a snapshot update must never be able to change a puzzle that people have played.
  it('is pinned: daily board #1', () => {
    const board = dailyBoard(model, '2026-12-24');
    expect(board.level).toBe('10x6');
    const instance = model.generate(board.seed, levelOf(model, board.level));
    expect(instance).toEqual({
      cols: 10,
      rows: 6,
      boxes: [
        [4, 1],
        [4, 4],
        [5, 2],
        [3, 2],
        [4, 3],
        [4, 1],
        [2, 2],
        [5, 3],
        [2, 2],
        [2, 2],
      ],
    });
    expect(hash32(JSON.stringify(instance))).toBe(772446205);
    expect(obviousGaps(instance)).toEqual([3, 3, 3, 3]);
  });

  it('is pinned: one board of every size', () => {
    expect(model.levels.map((level) => level.id)).toEqual(['8x5', '10x6', '12x8']);
    const boards = model.levels.map((level) => model.generate(`pin/${level.id}`, level));
    expect(boards.map(({ boxes }) => boxes.map((box) => box.join('x')).join(' '))).toEqual([
      '2x2 4x3 3x2 4x2 3x2 4x1 3x1 6x3',
      '2x2 5x2 3x1 2x2 4x2 6x3 3x2 5x2 3x2 3x3',
      '4x3 6x2 3x2 3x1 3x3 5x2 2x2 4x4 5x3 2x2 5x2 5x2',
    ]);
  });

  for (const level of model.levels) {
    describe(`level ${level.id}`, () => {
      const total = level.cols * level.rows;
      const boards = Array.from({ length: 120 }, (_, k) => model.generate(`many/${level.id}/${k}`, level));

      it('makes boxes one can hold, more of them than there is floor', () => {
        for (const { cols, rows, boxes } of boards) {
          expect([cols, rows]).toEqual([level.cols, level.rows]);
          const count = new Map<string, number>();
          for (const [long, short] of boxes) {
            expect(long).toBeGreaterThanOrEqual(short);
            expect(short).toBeGreaterThanOrEqual(1);
            expect(long * short).toBeGreaterThanOrEqual(2);
            expect(long).toBeLessThanOrEqual(6);
            count.set(`${long}x${short}`, (count.get(`${long}x${short}`) ?? 0) + 1);
          }
          expect(Math.max(...count.values())).toBeLessThanOrEqual(level.same);
          expect(boxes.filter((box) => box[1] === 1).length).toBeLessThanOrEqual(2);
          const share = (boxes.reduce((sum, box) => sum + cellsOf(box), 0) * 100) / total;
          expect(share).toBeGreaterThanOrEqual(level.share[0]);
          expect(share).toBeLessThanOrEqual(level.share[1]);
        }
      });

      it('makes boards on which the obvious ways fall short', () => {
        for (const board of boards) {
          expect(obviousGaps(board)).toHaveLength(4);
          expect(Math.min(...obviousGaps(board)) * 100).toBeGreaterThanOrEqual(OBVIOUS_GAP * total);
          expect(fillsInRows(board)).toBe(false);
        }
      });

      it('makes boards that can be filled to the last cell', () => {
        for (const board of boards.slice(0, 60)) expect(canBeFilled(board)).toBe(true);
      });

      it('makes different boards', () => {
        const sets = new Set(
          boards.map(({ boxes }) =>
            boxes
              .map((box) => box.join('x'))
              .sort()
              .join(' ')
          )
        );
        expect(sets.size).toBeGreaterThan(boards.length * 0.7);
      });
    });
  }

  it('is not fooled by its own check of what can be filled', () => {
    // Three squares have as many cells as a floor of 4 by 3, and still do not cover it.
    const squares: Truck['boxes'] = [
      [2, 2],
      [2, 2],
      [2, 2],
    ];
    expect(canBeFilled({ cols: 4, rows: 3, boxes: squares })).toBe(false);
    expect(canBeFilled({ cols: 6, rows: 2, boxes: squares })).toBe(true);
    expect(canBeFilled(truck)).toBe(true);
  });

  it('knows when neat rows from wall to wall fill the floor', () => {
    const inRows = (cols: number, rows: number, boxes: string): boolean =>
      fillsInRows({ cols, rows, boxes: boxes.split(' ').map((box) => box.split('x').map(Number) as [number, number]) });
    // Three rows, two deep each: 5 + 5, 5 + 5, and 3 + 3 + 3 with a 2x1 standing at the end.
    expect(inRows(10, 6, '4x3 5x2 5x2 5x2 5x2 3x2 3x2 3x2 2x1')).toBe(true);
    // Across the truck only: 3 + 2, and 4 with the 2x1 beside it.
    expect(inRows(4, 5, '3x2 2x2 4x2 2x1')).toBe(true);
    // As many cells, but beside the 3x2 and the 2x2 two rows of five are left, and 3, 3 and 4 do not make five.
    expect(inRows(4, 5, '3x2 2x2 3x1 3x1 4x1')).toBe(false);
    // The five boxes fill the floor, and each of them reaches past the next one: there is no line from wall to wall.
    expect(inRows(5, 5, '3x2 3x2 3x2 3x2 1x1')).toBe(false);
    expect(
      canBeFilled({
        cols: 5,
        rows: 5,
        boxes: [
          [3, 2],
          [3, 2],
          [3, 2],
          [3, 2],
          [1, 1],
        ],
      })
    ).toBe(true);
  });

  it('finds the rows that a look at every full floor finds, on 300 small trucks', () => {
    const rng = createRng('rows');
    const seen = { rows: 0, full: 0 };
    for (let k = 0; k < 300; k++) {
      const [cols, rows] = [rng.int(3, 6), rng.int(3, 5)];
      const kinds: Truck['boxes'] = [
        [2, 1],
        [3, 1],
        [2, 2],
        [3, 2],
        [4, 2],
        [3, 3],
      ];
      const board: Truck = { cols, rows, boxes: Array.from({ length: rng.int(4, 7) }, () => rng.pick(kinds)) };
      const floors = fullFloors(board);
      // In rows: along one of the sides any two boxes reach over the same cells, or over none in common.
      const apart = ([from, size]: readonly number[], [other, long]: readonly number[]): boolean =>
        from! + size! <= other! || other! + long! <= from! || (from === other && size === long);
      const truth = floors.some((boxes) =>
        [0, 1].some((side) => {
          const spans = boxes.map((box) => (side === 0 ? [box[0]!, box[2]!] : [box[1]!, box[3]!]));
          return spans.every((a) => spans.every((b) => apart(a, b)));
        })
      );
      expect(fillsInRows(board), JSON.stringify(board)).toBe(truth);
      if (truth) seen.rows++;
      if (floors.length > 0) seen.full++;
    }
    expect(seen.rows).toBeGreaterThan(20);
    expect(seen.full).toBeGreaterThan(seen.rows);
  });

  it('lets the obvious loaders lay the loads they are said to lay', () => {
    // Along the truck, lying first: 4x3 into the corner, no room for 3x3, 4x1 stands beside it and cuts the squares off,
    // 2x1 stands at the doors. Six cells stay empty. Across the truck the 4x1 goes under the 4x3, and all is full.
    // Standing first: 4x3, 3x3 beside it, 2x1 under that, and one cell is left.
    expect(obviousGaps(truck)).toEqual([6, 1, 0, 1]);
  });

  it('lets the careful loaders lay real loads', () => {
    const rng = createRng('careful');
    for (let k = 0; k < 50; k++) {
      const gap = carefulGap(truck, rng);
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThan(24);
    }
  });
});

describe('evaluate', () => {
  it('scores loads worked out by hand', () => {
    expect(evaluate(truck, empty)).toEqual({
      complete: false,
      valid: true,
      value: 0,
      broken: [],
      progress: { done: 0, total: 24 },
    });
    expect(evaluate(truck, { loaded: full.slice(0, 2), closed: false })).toMatchObject({ complete: false, value: 16 });
    expect(evaluate(truck, { loaded: full, closed: false })).toMatchObject({ complete: true, valid: true, value: 24 });
    // The 3x3 leaves an L of three cells across: only small boxes fit, and a truck that was closed once stays closed.
    const one: Load[] = [[4, 0, 0, 0]];
    expect(evaluate(truck, { loaded: one, closed: false })).toMatchObject({ complete: false, value: 9 });
    expect(evaluate(truck, { loaded: one, closed: true })).toMatchObject({ complete: true, value: 9 });
  });

  it('names every broken rule once, and gives a broken load no number', () => {
    const broken = (loaded: Load[]) => {
      const evaluation = evaluate(truck, { loaded, closed: true });
      expect(evaluation).toMatchObject({ complete: false, valid: false, value: null });
      return evaluation.broken.map(({ rule }) => rule).sort();
    };
    expect(broken([[0, 3, 0, 0]])).toEqual(['inside']);
    expect(broken([[0, 0, -1, 0]])).toEqual(['inside']);
    expect(broken([[0, 0, 1, 1]])).toEqual(['inside']);
    expect(broken([full[0]!, [2, 3, 2, 0]])).toEqual(['overlap']);
    expect(broken([full[2]!, full[2]!])).toEqual(['once', 'overlap']);
    expect(broken([full[2]!, [2, 0, 0, 0]])).toEqual(['once']);
    expect(broken([full[0]!, [2, 3, 2, 0], [3, 3, 1, 0], [4, 5, 0, 0]])).toEqual(['inside', 'overlap']);
  });

  it('agrees with a count cell by cell on 3,000 random heaps of boxes', () => {
    const rng = createRng('random placements');
    const boards = boardsOf(30);
    const seen = { valid: 0, inside: 0, overlap: 0, once: 0 };
    for (let k = 0; k < 3000; k++) {
      const board = boards[k % boards.length]!;
      const size = rng.int(1, 6);
      const loaded: Load[] = [];
      for (let i = 0; i < size; i++) {
        const box = rng.int(0, board.boxes.length - 1);
        const [long, short] = board.boxes[box]!;
        const turned = long === short || long > board.rows ? 0 : (rng.int(0, 1) as 0 | 1);
        const { dx, dy } = sizeOf([long, short], turned);
        // Mostly inside, so that overlaps and valid loads come up as well.
        const out = rng.int(0, 11) === 0 ? 1 : 0;
        loaded.push([box, rng.int(-out, board.cols - dx + out), rng.int(-out, board.rows - dy + out), turned]);
      }
      const truth = counted(board, loaded);
      const evaluation = evaluate(board, { loaded, closed: false });
      expect(evaluation.broken.map(({ rule }) => rule).sort()).toEqual(truth.broken);
      expect(evaluation.valid).toBe(truth.broken.length === 0);
      expect(evaluation.value).toBe(truth.broken.length === 0 ? truth.cells : null);
      expect(readAnswer(board, { loaded, closed: false })).toEqual(
        truth.broken.length === 0 ? { loaded, closed: false } : null
      );
      if (truth.broken.length === 0) seen.valid++;
      for (const rule of truth.broken) seen[rule as 'inside' | 'overlap' | 'once']++;
    }
    for (const count of Object.values(seen)) expect(count).toBeGreaterThan(150);
  });

  it('is complete exactly when nothing left fits anywhere', () => {
    const rng = createRng('until nothing fits');
    for (const board of boardsOf(60)) {
      let answer = empty;
      for (;;) {
        const taken = takenBy(board, answer.loaded);
        const moves = leftOut(board, answer.loaded).flatMap((box) =>
          placesFor(board, taken, board.boxes[box]!).map((place) => ({ box, place }))
        );
        const evaluation = evaluate(board, answer);
        expect(evaluation.complete).toBe(moves.length === 0);
        expect(answer.closed).toBe(moves.length === 0);
        expect(evaluation).toMatchObject({ valid: true, value: counted(board, answer.loaded).cells });
        if (moves.length === 0) break;
        const { box, place } = rng.pick(moves);
        answer = putBox(board, answer, box, place);
      }
    }
  });
});

describe('readAnswer', () => {
  it('takes what the board stored, and makes it anew', () => {
    const stored = JSON.parse(JSON.stringify({ loaded: full, closed: true, extra: 1 })) as unknown;
    expect(readAnswer(truck, stored)).toEqual({ loaded: full, closed: true });
  });

  it('refuses whatever the board could not have made, without a throw', () => {
    const trap = { loaded: [], closed: false };
    Object.setPrototypeOf(trap, { loaded: full });
    expect(readAnswer(truck, trap)).toEqual(empty);
    const sparse = new Array(3) as unknown[];
    for (const raw of [
      { loaded: sparse, closed: false },
      { loaded: [null], closed: false },
      { loaded: [{ 0: 0, 1: 0, 2: 0, 3: 0, length: 4 }], closed: false },
      { loaded: [[0, 0, 0, 0, 0]], closed: false },
      { loaded: [[Number.NaN, 0, 0, 0]], closed: false },
      { loaded: [[0, Infinity, 0, 0]], closed: false },
      { loaded: [[0, 1e9, 0, 0]], closed: false },
      { loaded: [['__proto__', 0, 0, 0]], closed: false },
      { loaded: [['length', 0, 0, 0]], closed: false },
      { loaded: [[2, 0, 0, 1]], closed: false },
      { loaded: [[0, 0, 0, true]], closed: false },
      { loaded: full, closed: null },
      { loaded: { length: 1 }, closed: false },
      { loaded: [...full, ...full], closed: true },
      [full, true],
    ]) {
      expect(readAnswer(truck, raw), JSON.stringify(raw)).toBeNull();
    }
  });
});

describe('the moves', () => {
  it('puts a box down, moves it without changing its turn, and takes it off', () => {
    let answer = putBox(truck, empty, 2, { x: 0, y: 0, turned: 0 });
    answer = putBox(truck, answer, 1, { x: 5, y: 0, turned: 1 });
    expect(answer).toEqual({
      loaded: [
        [2, 0, 0, 0],
        [1, 5, 0, 1],
      ],
      closed: false,
    });
    answer = putBox(truck, answer, 2, { x: 0, y: 2, turned: 0 });
    expect(answer.loaded).toEqual([
      [2, 0, 2, 0],
      [1, 5, 0, 1],
    ]);
    expect(takeOff(answer, 2)).toEqual({ loaded: [[1, 5, 0, 1]], closed: false });
  });

  it('closes the doors when nothing fits any more, and keeps them closed', () => {
    let answer = empty;
    for (const [box, x, y, turned] of full) {
      expect(answer.closed).toBe(false);
      answer = putBox(truck, answer, box, { x, y, turned });
    }
    expect(answer).toEqual({ loaded: full, closed: true });
    const less = takeOff(answer, 3);
    expect(less.closed).toBe(true);
    expect(isPacked(truck, less.loaded)).toBe(false);
    expect(evaluate(truck, less)).toMatchObject({ complete: true, value: 20 });
  });

  it('lands a box over the cell that was tapped, snug against walls and boxes', () => {
    const nothing = takenBy(truck, []);
    // Tapped beside the corner: it goes into the corner.
    expect(landingOn(truck, nothing, [3, 3], 0, { x: 1.2, y: 0.7 })).toEqual({ x: 0, y: 0, turned: 0 });
    expect(landingOn(truck, nothing, [2, 1], 0, { x: 5.9, y: 3.9 })).toEqual({ x: 4, y: 3, turned: 0 });
    // Against the 4x3, not one cell away from it.
    const taken = takenBy(truck, [full[0]!]);
    expect(landingOn(truck, taken, [2, 2], 0, { x: 4.5, y: 1.5 })).toEqual({ x: 4, y: 0, turned: 0 });
    // As it is held, when that fits; turned when only that does; nowhere on a cell it cannot cover.
    expect(landingOn(truck, taken, [2, 1], 1, { x: 5.5, y: 0.5 })).toEqual({ x: 5, y: 0, turned: 1 });
    expect(landingOn(truck, taken, [4, 1], 0, { x: 5.5, y: 0.5 })).toEqual({ x: 5, y: 0, turned: 1 });
    expect(landingOn(truck, taken, [3, 3], 0, { x: 5.5, y: 0.5 })).toBeNull();
    expect(landingOn(truck, taken, [2, 1], 0, { x: 0.5, y: 0.5 })).toBeNull();
  });

  it('pulls a dragged box to the nearest place that takes it', () => {
    const taken = takenBy(truck, [full[0]!]);
    // Its middle at (4.6, 1.3): the square lies between the columns 3.6 and 5.6.
    expect(landingUnder(truck, taken, [2, 2], 0, { x: 4.6, y: 1.3 })).toEqual({ x: 4, y: 0, turned: 0 });
    // Beyond the wall it is pulled in, far beyond it is not.
    expect(landingUnder(truck, taken, [2, 2], 0, { x: 5.9, y: 3.6 })).toEqual({ x: 4, y: 2, turned: 0 });
    expect(landingUnder(truck, taken, [2, 2], 0, { x: 6.6, y: 1 })).toBeNull();
    // The 4x1 has no place lying at the doors, but it has one standing.
    expect(landingUnder(truck, taken, [4, 1], 0, { x: 5.4, y: 1.8 })).toEqual({ x: 5, y: 0, turned: 1 });
    expect(landingUnder(truck, taken, [3, 3], 0, { x: 1.5, y: 1.5 })).toBeNull();
  });

  it('lets a box take the place of those it is put on, in one step', () => {
    const packed: LoadUpAnswer = { loaded: full, closed: true };
    // The 2x1 standing at the doors, half on one square and half on the other.
    const place = { x: 5, y: 1, turned: 1 } as const;
    expect(inTheWay(truck, full, 5, place)).toEqual([2, 3]);
    const swapped = putBox(truck, packed, 5, place);
    expect(swapped).toEqual({ loaded: [full[0], full[1], [5, 5, 1, 1]], closed: true });
    expect(cellsLoaded(truck, swapped.loaded)).toBe(18);
    // A box that is on the floor is never in its own way, and keeps its turn in the order.
    expect(inTheWay(truck, full, 1, { x: 1, y: 3, turned: 0 })).toEqual([3]);
    expect(putBox(truck, packed, 1, { x: 2, y: 1, turned: 0 }).loaded).toEqual([[1, 2, 1, 0], full[3]]);
  });

  it('never leaves two boxes in one place, whatever is put where', () => {
    const rng = createRng('any box anywhere');
    let swaps = 0;
    for (const board of boardsOf(60)) {
      let answer = empty;
      for (let k = 0; k < 40; k++) {
        const box = rng.int(0, board.boxes.length - 1);
        const [long, short] = board.boxes[box]!;
        const turned = long === short || long > board.rows ? 0 : (rng.int(0, 1) as 0 | 1);
        const { dx, dy } = sizeOf([long, short], turned);
        const load: Load = [box, rng.int(0, board.cols - dx), rng.int(0, board.rows - dy), turned];
        const next = putBox(board, answer, box, { x: load[1], y: load[2], turned });

        // The boxes that share a cell with it are gone, all others lie where they lay, and it lies where it was put.
        const under = new Set(cellsUnder(board, load));
        const stay = answer.loaded.filter(
          (other) => other[0] !== box && !cellsUnder(board, other).some((cell) => under.has(cell))
        );
        expect(next.loaded.filter(([other]) => other !== box)).toEqual(stay);
        expect(next.loaded).toContainEqual(load);
        const { cells, broken } = counted(board, next.loaded);
        expect(broken).toEqual([]);
        expect(evaluate(board, next)).toMatchObject({ valid: true, value: cells, complete: next.closed });
        expect(cellsLoaded(board, next.loaded)).toBe(cells);
        expect(readAnswer(board, next)).toEqual(next);
        if (stay.length < answer.loaded.filter(([other]) => other !== box).length) swaps++;
        answer = next;
      }
    }
    expect(swaps).toBeGreaterThan(1000);
  });

  it('puts a box where it costs the least when a cell is tapped and there is no room', () => {
    // On the upper square the 2x1 costs that square; one cell to the left it would cost the big box as well.
    expect(swapOn(truck, full, 5, 0, { x: 4.2, y: 1.5 })).toEqual({ x: 4, y: 1, turned: 0 });
    // Two cells of the last row are empty: there the 4x1 costs the 2x1 rather than the square.
    const holed: Load[] = [full[0]!, full[2]!, full[3]!, [5, 0, 3, 0]];
    expect(swapOn(truck, holed, 1, 0, { x: 3.5, y: 3.5 })).toEqual({ x: 0, y: 3, turned: 0 });
    // As it is held, as long as it can cover the cell at all that way.
    expect(swapOn(truck, holed, 1, 1, { x: 3.5, y: 3.5 })).toEqual({ x: 3, y: 0, turned: 1 });
  });

  it('drops a dragged box right under the pointer when there is no room, inside the walls', () => {
    expect(swapUnder(truck, [3, 3], 0, { x: 3.1, y: 2.2 })).toEqual({ x: 2, y: 1, turned: 0 });
    expect(swapUnder(truck, [3, 3], 0, { x: 6.4, y: -0.3 })).toEqual({ x: 3, y: 0, turned: 0 });
    expect(swapUnder(truck, [4, 1], 1, { x: 5.4, y: 1 })).toEqual({ x: 5, y: 0, turned: 1 });
    // A box that is too long to stand lies down.
    expect(swapUnder(truck, [5, 2], 1, { x: 2.4, y: 2 })).toEqual({ x: 0, y: 1, turned: 0 });
  });

  it('turns a loaded box where it lies, when there is room', () => {
    // A 2x1 in the corner stands up in the same corner.
    expect(turnedInPlace(truck, [[5, 0, 0, 0]], 5)).toEqual({ x: 0, y: 0, turned: 1 });
    // The 4x1 under the 4x3 has no room to stand; a square has nothing to turn, and a box beside the truck neither.
    expect(turnedInPlace(truck, full.slice(0, 2), 1)).toBeNull();
    expect(turnedInPlace(truck, full, 2)).toBeNull();
    expect(turnedInPlace(truck, full, 5)).toBeNull();
    // Turned twice, a box lies over some of the cells it lay on.
    const once = turnedInPlace(truck, [[1, 0, 1, 0]], 1)!;
    expect(once.turned).toBe(1);
    expect(turnedInPlace(truck, [[1, once.x, once.y, 1]], 1)!.turned).toBe(0);
  });

  it('knows the cells a box can reach, and the holes that none can fill', () => {
    // Beside the 4x3 there is a strip of two columns and the last row.
    const taken = takenBy(truck, [full[0]!]);
    expect(reachOf(truck, taken, [2, 2])).toEqual([0b110000, 0b110000, 0b110000, 0b110000]);
    expect(reachOf(truck, taken, [4, 1])).toEqual([0b110000, 0b110000, 0b110000, 0b111111]);
    expect(reachOf(truck, taken, [3, 3])).toEqual([0, 0, 0, 0]);
    expect(holesOf(truck, [full[0]!])).toEqual([0, 0, 0, 0]);
    // With both squares and the 4x1 standing, one cell of the last row is lost to every box that is left.
    const loaded: Load[] = [full[0]!, [2, 4, 0, 0], [3, 4, 2, 0], [5, 0, 3, 0], [1, 0, 3, 0]];
    expect(holesOf(truck, loaded.slice(0, 4))).toEqual([0, 0, 0, 0b001100]);
    expect(has([0b100], 2, 0)).toBe(true);
    expect(has([0b100], 1, 0)).toBe(false);
    expect(has([0b100], 0, 5)).toBe(false);
  });
});

describe('format', () => {
  it('counts cells', () => {
    expect([model.format(54, 'en'), model.format(1, 'en'), model.format(0, 'en')]).toEqual([
      '54 cells',
      '1 cell',
      '0 cells',
    ]);
    expect(model.format(54, 'ko')).toBe('54칸');
  });
});
