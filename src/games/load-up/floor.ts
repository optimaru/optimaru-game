// The floor of the truck as a grid of cells: what lies where, what still fits, and where a box would land.
// Integers only and no drawing, so the generator, the scorer and the board all ask the same questions here.
//
// x runs from the cab (the closed end) to the doors, y from one side wall to the other.

/** A box by its sides in cells, the long one first. */
export type Box = readonly [long: number, short: number];

/**
 * A box on the floor: its number, the corner nearest the cab and the first wall, and 1 when it was turned. A box that is
 * not turned lies with its long side along the truck. A square one is never turned.
 */
export type Load = readonly [box: number, x: number, y: number, turned: 0 | 1];

/** What a truck can take: the floor and every box there is. */
export interface Truck {
  /** Cells from the cab to the doors, at most 30: a row of the floor is one integer. */
  cols: number;
  /** Cells from one side wall to the other. */
  rows: number;
  boxes: readonly Box[];
}

/** The cells that are taken, a number per row: bit x of taken[y] is cell (x, y). */
export type Taken = number[];

/** A place for one certain box: its corner and whether it is turned there. */
export interface Place {
  x: number;
  y: number;
  turned: 0 | 1;
}

/** How far a box reaches along the truck and across it. */
export function sizeOf(box: Box, turned: 0 | 1): { dx: number; dy: number } {
  return turned === 1 ? { dx: box[1], dy: box[0] } : { dx: box[0], dy: box[1] };
}

export function cellsOf(box: Box): number {
  return box[0] * box[1];
}

/** The ways a box can lie, `first` before the other one. A square has one. */
export function waysOf(box: Box, first: 0 | 1 = 0): readonly (0 | 1)[] {
  return box[0] === box[1] ? [0] : first === 0 ? [0, 1] : [1, 0];
}

/** The bits of `dx` cells from x on. */
function span(x: number, dx: number): number {
  return ((1 << dx) - 1) << x;
}

/** Whether a rectangle lies within the floor on free cells. */
export function isFree(truck: Truck, taken: Taken, x: number, y: number, dx: number, dy: number): boolean {
  if (x < 0 || y < 0 || x + dx > truck.cols || y + dy > truck.rows) return false;
  const bits = span(x, dx);
  for (let row = y; row < y + dy; row++) if (((taken[row] as number) & bits) !== 0) return false;
  return true;
}

/** Marks a rectangle as taken, or as free again. */
export function mark(taken: Taken, x: number, y: number, dx: number, dy: number, on: boolean): void {
  const bits = span(x, dx);
  for (let row = y; row < y + dy; row++) {
    taken[row] = on ? (taken[row] as number) | bits : (taken[row] as number) & ~bits;
  }
}

/** The cells taken by a load that breaks no rule, as if the box `without` were not on the floor. */
export function takenBy(truck: Truck, loaded: readonly Load[], without = -1): Taken {
  const taken: Taken = new Array<number>(truck.rows).fill(0);
  for (const [box, x, y, turned] of loaded) {
    if (box === without) continue;
    const { dx, dy } = sizeOf(truck.boxes[box] as Box, turned);
    mark(taken, x, y, dx, dy, true);
  }
  return taken;
}

/** Every place on the floor where a box has room, as it is or turned. */
export function placesFor(truck: Truck, taken: Taken, box: Box): Place[] {
  const places: Place[] = [];
  for (const turned of waysOf(box)) {
    const { dx, dy } = sizeOf(box, turned);
    for (let x = 0; x + dx <= truck.cols; x++) {
      for (let y = 0; y + dy <= truck.rows; y++) {
        if (isFree(truck, taken, x, y, dx, dy)) places.push({ x, y, turned });
      }
    }
  }
  return places;
}

/** Whether a box has room anywhere, as it is or turned. */
export function hasRoom(truck: Truck, taken: Taken, box: Box): boolean {
  for (const turned of waysOf(box)) {
    const { dx, dy } = sizeOf(box, turned);
    for (let x = 0; x + dx <= truck.cols; x++) {
      for (let y = 0; y + dy <= truck.rows; y++) if (isFree(truck, taken, x, y, dx, dy)) return true;
    }
  }
  return false;
}

/** The boxes that are not on the floor, in the order of their numbers. */
export function leftOut(truck: Truck, loaded: readonly Load[]): number[] {
  const on = new Set(loaded.map(([box]) => box));
  return truck.boxes.flatMap((_, box) => (on.has(box) ? [] : [box]));
}

/** Whether no box that is left fits anywhere on the floor any more. */
export function isPacked(truck: Truck, loaded: readonly Load[]): boolean {
  const taken = takenBy(truck, loaded);
  return leftOut(truck, loaded).every((box) => !hasRoom(truck, taken, truck.boxes[box] as Box));
}

/** How many cells of a rectangle's outline touch a wall or a taken cell: how snugly a box lies there. */
export function touching(truck: Truck, taken: Taken, x: number, y: number, dx: number, dy: number): number {
  const { cols, rows } = truck;
  let count = 0;
  for (let row = y; row < y + dy; row++) {
    const bits = taken[row] as number;
    if (x === 0 || (bits >> (x - 1)) & 1) count++;
    if (x + dx === cols || (bits >> (x + dx)) & 1) count++;
  }
  const above = y === 0 ? -1 : (taken[y - 1] as number);
  const below = y + dy === rows ? -1 : (taken[y + dy] as number);
  for (let col = x; col < x + dx; col++) {
    if ((above >> col) & 1) count++;
    if ((below >> col) & 1) count++;
  }
  return count;
}

// ---------------------------------------------------------------------------------------------------------
// Where a box lands

/** A point of the floor in cells, not rounded: (0.5, 0.5) is the middle of the first cell. */
export interface FloorPoint {
  x: number;
  y: number;
}

/**
 * Where a box goes when a cell is tapped: a place that covers the cell, and of those the snuggest one, which is what a
 * hand would do with it. Equally snug places are decided by the point that was tapped. The box is turned only when it
 * does not fit there as it is held.
 */
export function landingOn(truck: Truck, taken: Taken, box: Box, held: 0 | 1, point: FloorPoint): Place | null {
  const col = Math.floor(point.x);
  const row = Math.floor(point.y);
  for (const turned of waysOf(box, held)) {
    const { dx, dy } = sizeOf(box, turned);
    let best: Place | null = null;
    let bestTouch = -1;
    let bestDistance = Infinity;
    for (let x = col - dx + 1; x <= col; x++) {
      for (let y = row - dy + 1; y <= row; y++) {
        if (!isFree(truck, taken, x, y, dx, dy)) continue;
        const touch = touching(truck, taken, x, y, dx, dy);
        const distance = (x + dx / 2 - point.x) ** 2 + (y + dy / 2 - point.y) ** 2;
        if (touch > bestTouch || (touch === bestTouch && distance < bestDistance)) {
          best = { x, y, turned };
          bestTouch = touch;
          bestDistance = distance;
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/** How far a box that is dragged may be from the place it lands on, in cells along each side. */
const PULL = 1.2;

/**
 * Where a box lands that is held over the floor with its middle at a point: the nearest place with room for it, close
 * by. It is turned only when no place close by takes it as it is held.
 */
export function landingUnder(truck: Truck, taken: Taken, box: Box, held: 0 | 1, middle: FloorPoint): Place | null {
  for (const turned of waysOf(box, held)) {
    const { dx, dy } = sizeOf(box, turned);
    const left = middle.x - dx / 2;
    const top = middle.y - dy / 2;
    let best: Place | null = null;
    let bestDistance = Infinity;
    for (let x = Math.max(0, Math.ceil(left - PULL)); x <= left + PULL; x++) {
      for (let y = Math.max(0, Math.ceil(top - PULL)); y <= top + PULL; y++) {
        const distance = (x - left) ** 2 + (y - top) ** 2;
        if (distance < bestDistance && isFree(truck, taken, x, y, dx, dy)) {
          best = { x, y, turned };
          bestDistance = distance;
        }
      }
    }
    if (best) return best;
  }
  return null;
}

// Once the truck is packed, a box goes in only where others come off. The two functions below are the two above for that
// case: they look at the walls alone, and `inTheWay` says who has to go.

/** The boxes that a box would lie on at a place. */
export function inTheWay(truck: Truck, loaded: readonly Load[], box: number, { x, y, turned }: Place): number[] {
  const { dx, dy } = sizeOf(truck.boxes[box] as Box, turned);
  const others: number[] = [];
  for (const [other, left, top, way] of loaded) {
    const size = sizeOf(truck.boxes[other] as Box, way);
    if (other === box || left + size.dx <= x || x + dx <= left || top + size.dy <= y || y + dy <= top) continue;
    others.push(other);
  }
  return others;
}

/**
 * Where a box goes when a cell is tapped, whatever is there: the place that covers the cell and costs the fewest loaded
 * cells, and of those the one nearest to the tap.
 */
export function swapOn(
  truck: Truck,
  loaded: readonly Load[],
  box: number,
  held: 0 | 1,
  point: FloorPoint
): Place | null {
  const sides = truck.boxes[box] as Box;
  const col = Math.floor(point.x);
  const row = Math.floor(point.y);
  for (const turned of waysOf(sides, held)) {
    const { dx, dy } = sizeOf(sides, turned);
    let best: Place | null = null;
    let bestCost = Infinity;
    let bestDistance = Infinity;
    for (let x = Math.max(0, col - dx + 1); x <= Math.min(col, truck.cols - dx); x++) {
      for (let y = Math.max(0, row - dy + 1); y <= Math.min(row, truck.rows - dy); y++) {
        const place: Place = { x, y, turned };
        const cost = inTheWay(truck, loaded, box, place).reduce(
          (sum, other) => sum + cellsOf(truck.boxes[other] as Box),
          0
        );
        const distance = (x + dx / 2 - point.x) ** 2 + (y + dy / 2 - point.y) ** 2;
        if (cost < bestCost || (cost === bestCost && distance < bestDistance)) {
          best = place;
          bestCost = cost;
          bestDistance = distance;
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/** Where a box lands that is held over the floor with its middle at a point, whatever is there: right under it. */
export function swapUnder(truck: Truck, box: Box, held: 0 | 1, middle: FloorPoint): Place | null {
  for (const turned of waysOf(box, held)) {
    const { dx, dy } = sizeOf(box, turned);
    if (dx > truck.cols || dy > truck.rows) continue;
    const within = (at: number, last: number): number => Math.max(0, Math.min(last, Math.round(at)));
    return { x: within(middle.x - dx / 2, truck.cols - dx), y: within(middle.y - dy / 2, truck.rows - dy), turned };
  }
  return null;
}

/** The place a loaded box takes when it is turned where it lies: the nearest one that still covers some of its cells. */
export function turnedInPlace(truck: Truck, loaded: readonly Load[], box: number): Place | null {
  const load = loaded.find(([other]) => other === box);
  const sides = truck.boxes[box];
  if (!load || !sides || sides[0] === sides[1]) return null;
  const [, x, y, before] = load;
  const old = sizeOf(sides, before);
  const turned = (1 - before) as 0 | 1;
  const { dx, dy } = sizeOf(sides, turned);
  const taken = takenBy(truck, loaded, box);
  let best: Place | null = null;
  let bestDistance = Infinity;
  for (let col = x - dx + 1; col < x + old.dx; col++) {
    for (let row = y - dy + 1; row < y + old.dy; row++) {
      if (!isFree(truck, taken, col, row, dx, dy)) continue;
      const distance = (2 * col + dx - 2 * x - old.dx) ** 2 + (2 * row + dy - 2 * y - old.dy) ** 2;
      if (distance < bestDistance) {
        best = { x: col, y: row, turned };
        bestDistance = distance;
      }
    }
  }
  return best;
}

/** The cells that a box could cover somewhere on the floor, as rows of bits like Taken. */
export function reachOf(truck: Truck, taken: Taken, box: Box): Taken {
  const reach: Taken = new Array<number>(truck.rows).fill(0);
  for (const { x, y, turned } of placesFor(truck, taken, box)) {
    const { dx, dy } = sizeOf(box, turned);
    mark(reach, x, y, dx, dy, true);
  }
  return reach;
}

/** The free cells that no box still left could cover: the holes of a load, as rows of bits like Taken. */
export function holesOf(truck: Truck, loaded: readonly Load[]): Taken {
  const taken = takenBy(truck, loaded);
  const holes = emptyCells(truck, loaded);
  for (const box of leftOut(truck, loaded)) {
    reachOf(truck, taken, truck.boxes[box] as Box).forEach((bits, row) => {
      holes[row] = (holes[row] as number) & ~bits;
    });
  }
  return holes;
}

/** The empty cells of a load, as rows of bits like Taken. */
export function emptyCells(truck: Truck, loaded: readonly Load[]): Taken {
  return takenBy(truck, loaded).map((bits) => ~bits & span(0, truck.cols));
}

/** How many cells the boxes of a load cover that breaks no rule. */
export function cellsLoaded(truck: Truck, loaded: readonly Load[]): number {
  return loaded.reduce((sum, [box]) => sum + cellsOf(truck.boxes[box] as Box), 0);
}

/** How many cells are set in rows of bits. */
export function countCells(bits: Taken): number {
  let count = 0;
  for (const row of bits) for (let rest = row; rest !== 0; rest &= rest - 1) count++;
  return count;
}

export function placeOf([, x, y, turned]: Load): Place {
  return { x, y, turned };
}

/** Whether cell (x, y) is set in rows of bits. */
export function has(bits: Taken, x: number, y: number): boolean {
  return (((bits[y] ?? 0) >> x) & 1) === 1;
}
