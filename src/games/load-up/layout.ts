// Where everything on the board stands, in CSS pixels: the truck, the boxes that wait beside it, and the two trucks of
// the comparison. Plain arithmetic, so the page, the picture for sharing and a test all get the same places.
//
// The box the board is given can have any shape (a phone's column, the home page's box), so nothing here is fixed: the
// truck stands above the waiting boxes or beside them, whichever makes the cells bigger.
import type { Box, Place, Truck } from './floor';
import { sizeOf } from './floor';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A truck seen from above, its cab on the left and its doors on the right. */
export interface TruckLayout {
  /** The side of a cell. */
  cell: number;
  /** The whole vehicle. */
  frame: Rect;
  /** The floor inside the walls. */
  floor: Rect;
  /** Length of the cab. */
  cab: number;
  /** Thickness of the walls and the doors. */
  wall: number;
}

export interface PlayLayout {
  truck: TruckLayout;
  /** Where the boxes wait that are not loaded, and the side of a cell there: at most that of the truck. */
  tray: { area: Rect; cell: number; slots: readonly Rect[] };
}

export interface PairLayout {
  mine: TruckLayout;
  rival: TruckLayout;
}

// ---------------------------------------------------------------------------------------------------------
// Rectangles

/** Where a box lies on the board when it stands at a place of a truck. */
export function rectOn({ cell, floor }: TruckLayout, box: Box, { x, y, turned }: Place): Rect {
  const { dx, dy } = sizeOf(box, turned);
  return { x: floor.x + x * cell, y: floor.y + y * cell, width: dx * cell, height: dy * cell };
}

/** A rectangle turned by a quarter around its middle. */
export function quarter({ x, y, width, height }: Rect): Rect {
  return { x: x + (width - height) / 2, y: y + (height - width) / 2, width: height, height: width };
}

/** How the size is written on a box: how big, and from bottom to top where the box is too narrow for a line. */
export interface Label {
  scale: 's' | 'm' | 'l';
  upward: boolean;
}

export function labelIn({ width, height }: Rect): Label {
  const upward = width < 27 && height > width;
  const [along, across] = upward ? [height, width] : [width, height];
  return { scale: along < 34 || across < 24 ? 's' : Math.min(along, across) < 44 ? 'm' : 'l', upward };
}

/** How far a point is from a rectangle; 0 inside it. */
export function distanceTo({ x, y, width, height }: Rect, point: { x: number; y: number }): number {
  const dx = Math.max(x - point.x, 0, point.x - x - width);
  const dy = Math.max(y - point.y, 0, point.y - y - height);
  return Math.hypot(dx, dy);
}

// ---------------------------------------------------------------------------------------------------------
// The trucks and the waiting boxes

/** Room between the board's edge and what stands on it, and between the truck and the waiting boxes. */
const PAD = 10;
const GAP = 12;
/** How far a dragged box floats above the finger that holds it. */
export const FINGER_GAP = 18;
/** The doors stand open along the outside of the walls: this much room for them. */
const LEAF = 5;
const WALL = 4;

/** What a truck takes beside its floor: along it and across it. */
function around(cell: number): { cab: number; along: number; across: number } {
  const cab = Math.round(Math.min(40, Math.max(18, cell * 0.8)));
  // The cab, the gap behind it, the front wall, and the closed doors.
  return { cab, along: cab + 2 + WALL + WALL + 2, across: 2 * (WALL + LEAF) };
}

/** The biggest cell, in quarters of a pixel, with which a truck fits into a box. */
function cellFor(width: number, height: number, truck: Truck): number {
  let cell = Math.floor(4 * Math.min(width / truck.cols, height / truck.rows)) / 4;
  const fits = (c: number): boolean => {
    const { along, across } = around(c);
    return c * truck.cols + along <= width && c * truck.rows + across <= height;
  };
  while (cell > 4 && !fits(cell)) cell -= 0.25;
  return Math.max(4, cell);
}

function truckAt(x: number, y: number, cell: number, truck: Truck): TruckLayout {
  const { cab, along, across } = around(cell);
  const floor = { width: cell * truck.cols, height: cell * truck.rows };
  return {
    cell,
    frame: { x, y, width: floor.width + along, height: floor.height + across },
    floor: { x: x + cab + 2 + WALL, y: y + WALL + LEAF, ...floor },
    cab,
    wall: WALL,
  };
}

/** The boxes in the order they wait in: the widest ones first, the long ones before the short ones. */
export function trayOrder(boxes: readonly Box[]): number[] {
  return boxes
    .map((_, box) => box)
    .sort((a, b) => {
      const [longA, shortA] = boxes[a] as Box;
      const [longB, shortB] = boxes[b] as Box;
      return shortB - shortA || longB - longA || a - b;
    });
}

/**
 * Puts all boxes into rows, each lying with its long side across the board: as few and as low rows as the width allows.
 * Null when they do not fit into the area at this size.
 */
function rowsOf(boxes: readonly Box[], order: readonly number[], area: Rect, cell: number, gap: number): Rect[] | null {
  const long = (i: number): number => (boxes[order[i] as number] as Box)[0] * cell;
  const short = (i: number): number => (boxes[order[i] as number] as Box)[1] * cell;
  // best[i]: the lowest way to put the first i boxes into rows, and where the last of its rows begins.
  const best: { height: number; from: number }[] = [{ height: -gap, from: 0 }];
  for (let end = 1; end <= order.length; end++) {
    let width = -gap;
    let choice = { height: Infinity, from: end - 1 };
    for (let from = end - 1; from >= 0; from--) {
      width += long(from) + gap;
      if (width > area.width) break;
      // The boxes are sorted by width, so the first one of a row is as high as the row.
      const height = (best[from] as { height: number }).height + gap + short(from);
      if (height < choice.height) choice = { height, from };
    }
    best.push(choice);
  }
  const total = (best[order.length] as { height: number }).height;
  if (total > area.height) return null;

  const cuts = [order.length];
  while ((cuts[0] as number) > 0) cuts.unshift((best[cuts[0] as number] as { from: number }).from);
  const slots = new Array<Rect>(order.length);
  // What is left of the height goes between the rows, up to a point: the rest stays below them.
  const spare = Math.min(gap, (area.height - total) / Math.max(1, cuts.length - 1));
  let y = area.y + Math.max(0, (area.height - total - spare * Math.max(0, cuts.length - 2)) / 2);
  for (let r = 0; r + 1 < cuts.length; r++) {
    const from = cuts[r] as number;
    const end = cuts[r + 1] as number;
    let width = gap * (end - from - 1);
    for (let i = from; i < end; i++) width += long(i);
    let x = area.x + (area.width - width) / 2;
    const height = short(from);
    for (let i = from; i < end; i++) {
      slots[order[i] as number] = { x, y: y + (height - short(i)) / 2, width: long(i), height: short(i) };
      x += long(i) + gap;
    }
    y += height + gap + spare;
  }
  return slots;
}

function trayIn(area: Rect, truck: Truck, most: number): PlayLayout['tray'] {
  const order = trayOrder(truck.boxes);
  for (let cell = Math.floor(most * 4) / 4; cell > 4; cell -= 0.25) {
    const slots = rowsOf(truck.boxes, order, area, cell, Math.max(6, Math.min(12, cell * 0.4)));
    if (slots) return { area, cell, slots };
  }
  // A box too small for anything: everything at the smallest size, one over the other rather than nowhere.
  return { area, cell: 4, slots: truck.boxes.map(([l, s]) => ({ x: area.x, y: area.y, width: l * 4, height: s * 4 })) };
}

/** The board while it is played: the truck, and all boxes in their places beside it. */
export function layoutPlay(width: number, height: number, truck: Truck): PlayLayout {
  const inner = { width: width - 2 * PAD, height: height - 2 * PAD };

  // One over the other. The truck takes half of the height at most, so that a second one fits below it for the comparison.
  const over = cellFor(inner.width, (inner.height - GAP) / 2, truck);
  const size = truckAt(0, 0, over, truck).frame;
  const above = truckAt((width - size.width) / 2, PAD, over, truck);
  const top = above.frame.y + size.height + GAP;
  const below = trayIn({ x: PAD, y: top, width: inner.width, height: height - PAD - top }, truck, over);

  // Side by side.
  const beside = cellFor(inner.width * 0.58, inner.height, truck);
  const wide = truckAt(0, 0, beside, truck).frame;
  const left = truckAt(PAD, (height - wide.height) / 2, beside, truck);
  const start = PAD + wide.width + 2 * GAP;
  const right = trayIn({ x: start, y: PAD, width: width - PAD - start, height: inner.height }, truck, beside);

  // Both sizes matter: the cells one aims at, and the boxes one takes hold of.
  return beside * right.cell > over * below.cell ? { truck: left, tray: right } : { truck: above, tray: below };
}

/** The board of the comparison: the player's truck and optimaru's, equally big. */
export function layoutPair(width: number, height: number, truck: Truck): PairLayout {
  const inner = { width: width - 2 * PAD, height: height - 2 * PAD };
  const over = cellFor(inner.width, (inner.height - GAP) / 2, truck);
  const beside = cellFor((inner.width - GAP) / 2, inner.height, truck);
  if (beside > over) {
    const { width: long, height: tall } = truckAt(0, 0, beside, truck).frame;
    const x = (width - 2 * long - GAP) / 2;
    const y = (height - tall) / 2;
    return { mine: truckAt(x, y, beside, truck), rival: truckAt(x + long + GAP, y, beside, truck) };
  }
  const { width: long, height: tall } = truckAt(0, 0, over, truck).frame;
  const x = (width - long) / 2;
  // The first truck stands where it stood during the game.
  return { mine: truckAt(x, PAD, over, truck), rival: truckAt(x, height - PAD - tall, over, truck) };
}
