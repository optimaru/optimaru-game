// The boards of Load Up: a full floor cut into boxes, more boxes added, and a filter that keeps the boards worth
// solving. A seed and integer arithmetic only, so one seed is one board in every browser.
//
// Every board can be loaded without a gap, because its floor was cut into some of its boxes. The filter then plays
// the board the ways people begin with, and draws another one when any of them ends too well: the biggest box first, a
// careful look at every corner, and neat rows from wall to wall, which fill five boards of six when nobody looks. What is
// left is a board on which a first load leaves cells empty and a full floor is there to be found.
import { createRng } from '@/lib/rng';
import type { Rng } from '@/lib/rng';
import type { Box, Taken, Truck } from './floor';
import { cellsOf, isFree, mark, sizeOf, touching, waysOf } from './floor';

export interface BoardSize {
  cols: number;
  rows: number;
  /** How many boxes the floor is cut into, the fewest and the most. */
  pieces: readonly [number, number];
  /** What all boxes together would cover, in percent of the floor: the least and the most. */
  share: readonly [number, number];
  /** At most so many boxes of one shape. */
  same: number;
}

/**
 * The shapes: long side, short side, and how often one is drawn. No single cells and no slivers. Boxes two cells wide are
 * drawn less often than they could be, because they go together too well.
 */
const SHAPES = [
  [2, 1, 3],
  [3, 1, 4],
  [4, 1, 3],
  [2, 2, 3],
  [3, 2, 6],
  [4, 2, 5],
  [5, 2, 5],
  [6, 2, 2],
  [3, 3, 7],
  [4, 3, 9],
  [5, 3, 7],
  [6, 3, 3],
  [4, 4, 5],
  [5, 4, 4],
] as const satisfies readonly (readonly [number, number, number])[];
/** At most so many boxes that are one cell wide: in the cut floor, and in all. */
const THIN_IN_CUT = 1;
const THIN = 2;
/** After so many steps the search for a cut gives up, and the board is drawn anew. */
const CUT_STEPS = 250;

/** How many cuts a seed may draw, and how many times each of them gets other boxes added. That many are never needed. */
const CUTS = 2000;
const TRIES = 8;
/** What the obvious way to load must leave empty at least, in percent of the floor, whichever way round it is done. */
export const OBVIOUS_GAP = 5;
/** So many careful loaders try the board, and none of them may fill the floor. */
const LOADERS = 16;

/** How many boxes there are of each shape, by index, and how many of them are one cell wide. */
interface Stock {
  count: number[];
  thin: number;
}

const BOXES: readonly Box[] = SHAPES.map(([long, short]) => [long, short]);
const boxOf = (shape: number): Box => BOXES[shape] as Box;
const weightOf = (shape: number): number => (SHAPES[shape] as (typeof SHAPES)[number])[2];

function change(stock: Stock, shape: number, by: 1 | -1): void {
  stock.count[shape] = (stock.count[shape] as number) + by;
  if (boxOf(shape)[1] === 1) stock.thin += by;
}

/** The shapes of which there may be one more box. */
function openShapes(stock: Stock, { same }: BoardSize, thinLimit: number): number[] {
  const open: number[] = [];
  for (let shape = 0; shape < SHAPES.length; shape++) {
    if ((stock.count[shape] as number) >= same) continue;
    if (boxOf(shape)[1] === 1 && stock.thin >= thinLimit) continue;
    open.push(shape);
  }
  return open;
}

/** How many cells in a row are free from cell (x, y) on, along the truck or across it. */
function freeFrom({ cols, rows }: Truck, taken: Taken, x: number, y: number, along: boolean): number {
  let count = 0;
  while (along ? x + count < cols : y + count < rows) {
    const [col, row] = along ? [x + count, y] : [x, y + count];
    if (((taken[row] as number) >> col) & 1) break;
    count++;
  }
  return count;
}

/** Draws one of the given shapes by weight, and takes it from the list. */
function drawShape(rng: Rng, shapes: number[]): number {
  let total = 0;
  for (const shape of shapes) total += weightOf(shape);
  let at = rng.int(1, total);
  let index = 0;
  while (index < shapes.length - 1 && at > weightOf(shapes[index] as number)) {
    at -= weightOf(shapes[index] as number);
    index++;
  }
  return shapes.splice(index, 1)[0] as number;
}

/**
 * Cuts the whole floor into boxes: a random shape into the first free cell, the next one into the first that is still
 * free, and a step back where nothing goes. Adds the boxes to the stock; false when it took too many steps.
 */
function cutFloor(rng: Rng, size: BoardSize, stock: Stock): boolean {
  const { cols, rows, pieces } = size;
  const floor: Truck = { cols, rows, boxes: [] };
  const taken: Taken = new Array<number>(rows).fill(0);
  let down = 0;
  let steps = 0;

  const next = (from: number): boolean => {
    // Column by column, from the cab.
    let x = Math.floor(from / rows);
    let y = from % rows;
    while (x < cols && ((taken[y] as number) >> x) & 1) {
      if (++y === rows) {
        y = 0;
        x++;
      }
    }
    if (x === cols) return down >= pieces[0];
    if (down === pieces[1] || ++steps > CUT_STEPS) return false;
    // Only what could lie there at all is drawn.
    const along = freeFrom(floor, taken, x, y, true);
    const across = freeFrom(floor, taken, x, y, false);
    const shapes = openShapes(stock, size, THIN_IN_CUT).filter((shape) => {
      const [long, short] = boxOf(shape);
      return (long <= along && short <= across) || (short <= along && long <= across);
    });
    while (shapes.length > 0) {
      const shape = drawShape(rng, shapes);
      const box = boxOf(shape);
      for (const turned of waysOf(box, rng.int(0, 1) as 0 | 1)) {
        const { dx, dy } = sizeOf(box, turned);
        if (!isFree(floor, taken, x, y, dx, dy)) continue;
        mark(taken, x, y, dx, dy, true);
        change(stock, shape, 1);
        down++;
        if (next(x * rows + y)) return true;
        mark(taken, x, y, dx, dy, false);
        change(stock, shape, -1);
        down--;
        if (steps > CUT_STEPS) return false;
      }
    }
    return false;
  };
  return next(0);
}

/** Adds boxes that are too many, up to a share of the floor that is drawn as well. */
function addMore(rng: Rng, size: BoardSize, stock: Stock): boolean {
  const floor = size.cols * size.rows;
  const [least, most] = size.share;
  const goal = floor * rng.int(least, most);
  let cells = floor;
  for (let tries = 0; tries < 200 && cells * 100 < goal; tries++) {
    const shape = drawShape(rng, openShapes(stock, size, THIN));
    const more = cells + cellsOf(boxOf(shape));
    if (more * 100 > floor * most) continue;
    change(stock, shape, 1);
    cells = more;
  }
  return cells * 100 >= floor * least;
}

/** The boxes with the biggest first; of equally big ones the longer first. */
function biggestFirst(truck: Truck): Box[] {
  return [...truck.boxes].sort((a, b) => cellsOf(b) - cellsOf(a) || b[0] - a[0]);
}

/** The ways to look for the first corner that takes a box: along the truck or across it, the box lying or standing first. */
const obviousWays = [
  { along: true, first: 0 },
  { along: true, first: 1 },
  { along: false, first: 0 },
  { along: false, first: 1 },
] as const;

/** The obvious way to load, one of four: the biggest box first, each into the first corner that takes it. Cells left empty. */
function obviousGap(truck: Truck, { along, first }: (typeof obviousWays)[number]): number {
  const { cols, rows } = truck;
  const taken: Taken = new Array<number>(rows).fill(0);
  let empty = cols * rows;
  for (const box of biggestFirst(truck)) {
    search: for (let cell = 0; cell < cols * rows; cell++) {
      const x = along ? cell % cols : Math.floor(cell / rows);
      const y = along ? Math.floor(cell / cols) : cell % rows;
      for (const turned of waysOf(box, first)) {
        const { dx, dy } = sizeOf(box, turned);
        if (!isFree(truck, taken, x, y, dx, dy)) continue;
        mark(taken, x, y, dx, dy, true);
        empty -= dx * dy;
        break search;
      }
    }
  }
  return empty;
}

/** How many cells the obvious way leaves empty, for each of the four people who do it their own way round. */
export function obviousGaps(truck: Truck): number[] {
  return obviousWays.map((way) => obviousGap(truck, way));
}

/**
 * Whether neat rows fill the floor: every row reaches from wall to wall, along the truck or across it, and all boxes in
 * it are equally deep. Whoever has seen that trick once fills such a board at first sight.
 */
export function fillsInRows(truck: Truck): boolean {
  const stock: { box: Box; count: number }[] = [];
  for (const box of biggestFirst(truck)) {
    const same = stock.find((kind) => kind.box[0] === box[0] && kind.box[1] === box[1]);
    if (same) same.count++;
    else stock.push({ box, count: 1 });
  }
  /** Lays boxes of one depth side by side until the row is full, and goes on from there. */
  const row = (depth: number, length: number, from: number, then: () => boolean): boolean => {
    if (length === 0) return then();
    for (let k = from; k < stock.length; k++) {
      const kind = stock[k] as (typeof stock)[number];
      const [long, short] = kind.box;
      const side = long === depth ? short : short === depth ? long : 0;
      if (kind.count === 0 || side === 0 || side > length) continue;
      kind.count--;
      const filled = row(depth, length - side, k, then);
      kind.count++;
      if (filled) return true;
    }
    return false;
  };
  /** Rows one behind the other, the deepest first. */
  const rows = (length: number, depth: number, deepest: number): boolean => {
    if (depth === 0) return true;
    for (let deep = Math.min(depth, deepest); deep > 0; deep--) {
      if (row(deep, length, 0, () => rows(length, depth - deep, deep))) return true;
    }
    return false;
  };
  const longest = Math.max(...truck.boxes.map(([long]) => long));
  return rows(truck.cols, truck.rows, longest) || rows(truck.rows, truck.cols, longest);
}

/**
 * A careful first load: always one of the three biggest shapes that still fit, where it touches the walls and the
 * other boxes the most, with some luck in the choice. Returns how many cells stay empty.
 */
export function carefulGap(truck: Truck, rng: Rng): number {
  const { cols, rows } = truck;
  const taken: Taken = new Array<number>(rows).fill(0);
  const left = biggestFirst(truck);
  let empty = cols * rows;
  for (;;) {
    let best: { box: Box; x: number; y: number; dx: number; dy: number } | null = null;
    let bestScore = -1;
    let looked = 0;
    let previous: Box | null = null;
    for (const box of left) {
      // Boxes of one shape follow each other: one look at them is enough.
      if (previous && previous[0] === box[0] && previous[1] === box[1]) continue;
      previous = box;
      let fits = false;
      for (const turned of waysOf(box)) {
        const { dx, dy } = sizeOf(box, turned);
        for (let x = 0; x + dx <= cols; x++) {
          for (let y = 0; y + dy <= rows; y++) {
            if (!isFree(truck, taken, x, y, dx, dy)) continue;
            fits = true;
            const snug = Math.floor((touching(truck, taken, x, y, dx, dy) * 100) / (2 * (dx + dy)));
            const score = snug + rng.int(0, 20) - 5 * looked;
            if (score > bestScore) {
              bestScore = score;
              best = { box, x, y, dx, dy };
            }
          }
        }
      }
      if (fits && ++looked === 3) break;
    }
    if (!best) return empty;
    mark(taken, best.x, best.y, best.dx, best.dy, true);
    empty -= best.dx * best.dy;
    left.splice(left.indexOf(best.box), 1);
  }
}

/** Whether a board is worth solving: none of the ways people begin with may end too well. */
function isPuzzle(truck: Truck, rng: Rng): boolean {
  const floor = truck.cols * truck.rows;
  if (obviousWays.some((way) => obviousGap(truck, way) * 100 < OBVIOUS_GAP * floor)) return false;
  if (fillsInRows(truck)) return false;
  for (let k = 0; k < LOADERS; k++) if (carefulGap(truck, rng) === 0) return false;
  return true;
}

/** The board of a seed. */
export function generateTruck(seed: string, size: BoardSize): Truck {
  const { cols, rows } = size;
  const truckOf = ({ count }: Stock): Truck => ({
    cols,
    rows,
    boxes: count.flatMap((many, shape) => Array.from({ length: many }, () => boxOf(shape))),
  });
  for (let cut = 0; cut < CUTS; cut++) {
    const rng = createRng(`${seed}#${cut}`);
    const stock: Stock = { count: SHAPES.map(() => 0), thin: 0 };
    // A floor that was cut into rows can be filled in rows, whatever is added.
    if (!cutFloor(rng, size, stock) || fillsInRows(truckOf(stock))) continue;
    for (let k = 0; k < TRIES; k++) {
      const all: Stock = { count: [...stock.count], thin: stock.thin };
      if (!addMore(rng, size, all)) continue;
      const { boxes } = truckOf(all);
      const truck: Truck = { cols, rows, boxes: rng.shuffle([...boxes]) };
      if (isPuzzle(truck, rng)) return truck;
    }
  }
  // Never reached with the sizes of the levels (a test makes hundreds of boards of each).
  throw new Error(`No board could be drawn from the seed "${seed}".`);
}
