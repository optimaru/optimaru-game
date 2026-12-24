// Where everything on the board is, in CSS pixels: one row per person in the order they are asked, a column for each
// team, the undecided in the middle. The component (Board.tsx) and the share picture (paint.ts) draw from the same
// numbers.
//
// A person has a place from -1 (left team) over 0 (undecided) to 1 (right team), and the places in between are what a
// switch goes through. So a rivalry is one curve at every moment: it crosses the middle when its two people are apart,
// it bulges out on their own side when they are together, and it swings from one to the other.
import type { PickSidesInstance, Rivalry } from './model';

export interface BoardLayout {
  width: number;
  height: number;
  /** The strip on top of the rows. */
  head: number;
  /** The height of a person's row. */
  row: number;
  chipWidth: number;
  chipHeight: number;
  /** The middle of the chips on the left team; the right team's mirror it. */
  left: number;
  /** The size of the names. */
  font: number;
  /** How far the longest arc reaches out from the chips. */
  reach: number;
  /** Half the height of the sign on an arc. */
  sign: number;
}

/** A sign is this many times as wide as it is high. */
export const SIGN_SHAPE = 1.35;

const between = (least: number, value: number, most: number): number => Math.min(most, Math.max(least, value));

export function layoutBoard(width: number, height: number, people: number): BoardLayout {
  const head = Math.round(between(22, height * 0.072, 42));
  const row = (height - head - 6) / people;
  const chipHeight = Math.round(Math.min(34, row - Math.max(3, row * 0.2)));
  const chipWidth = Math.round(between(50, width * 0.165, 88));
  const sign = between(6, row * 0.24, 9);
  const room = Math.round(width * 0.135);
  return {
    width,
    height,
    head,
    row,
    chipWidth,
    chipHeight,
    left: room + chipWidth / 2,
    font: between(10, chipHeight * 0.58, 15),
    reach: room - sign * SIGN_SHAPE - 3,
    sign,
  };
}

/** The middle of a person's row. */
export function rowY(layout: BoardLayout, person: number): number {
  return layout.head + (person + 0.5) * layout.row;
}

/** The middle of a chip at a place between -1 and 1. */
export function placeX(layout: BoardLayout, place: number): number {
  return layout.width / 2 + place * (layout.width / 2 - layout.left);
}

/** How thick a rivalry of 1, 2 or 3 points is drawn. */
export function thickness(layout: BoardLayout, strength: number): number {
  return (strength * 1.35 - 0.1) * between(0.85, layout.row / 34, 1.2);
}

export interface Point {
  x: number;
  y: number;
}

/** A cubic curve: from, two controls, to. */
export type Curve = readonly [Point, Point, Point, Point];

/**
 * Where on the edges of its two chips each rivalry ends, from -0.5 (top) to 0.5: the lines of a person lie beside each
 * other, in the order of the rows they lead to.
 */
export function endsOf(instance: PickSidesInstance): Array<readonly [number, number]> {
  const met = instance.people.map((_, person) =>
    instance.rivalries.filter(([a, b]) => a === person || b === person).map(([a, b]) => (a === person ? b : a))
  );
  const at = (person: number, other: number): number => {
    const rivals = met[person] as number[];
    return (rivals.filter((rival) => rival < other).length + 0.5) / rivals.length - 0.5;
  };
  return instance.rivalries.map(([a, b]) => [at(a, b), at(b, a)] as const);
}

/** How far out the innermost arc goes, as a share of the board's reach: as far as its sign needs beside a chip. */
const INNER = 0.36;

/** The same for an arc over so many rows that is alone: the longer, the further out. */
function ownBulge(rows: number, people: number): number {
  return INNER + ((1 - INNER) * (rows - 1)) / Math.max(1, people - 2);
}

/**
 * How far out each rivalry's arc goes, as a share of the board's reach: 1 for the outermost. Arcs that run beside each
 * other over some rows take lanes, the shorter one inside, so each of them can be followed from end to end.
 * `sides[i]` says on which side the i-th rivalry is an arc now, 0 when it is none.
 */
export function bulgesOf(instance: PickSidesInstance, sides: ReadonlyArray<-1 | 0 | 1>): number[] {
  const { rivalries, people } = instance;
  const bulges = rivalries.map(([a, b]) => ownBulge(b - a, people.length));
  for (const side of [-1, 1] as const) {
    const arcs = rivalries.flatMap(([a, b], i) => (sides[i] === side ? [{ i, a, b, lane: 0 }] : []));
    arcs.sort((p, q) => p.b - p.a - (q.b - q.a) || p.a - q.a);
    arcs.forEach((arc, k) => {
      for (const inner of arcs.slice(0, k))
        if (Math.max(arc.a, inner.a) < Math.min(arc.b, inner.b)) arc.lane = Math.max(arc.lane, inner.lane + 1);
    });
    const outermost = Math.max(0, ...arcs.map(({ lane }) => lane));
    // Lanes are at most a third of the reach apart, closer where there are many. An arc in the first lane has the room
    // up to the second one for itself, or the whole board where there is none.
    const step = outermost > 0 ? Math.min(0.32, (1 - INNER) / outermost) : 1;
    for (const { i, lane } of arcs)
      bulges[i] = lane > 0 ? INNER + lane * step : Math.min(bulges[i] as number, INNER + 0.4 * step);
  }
  return bulges;
}

/** The curve of a rivalry while its two people are at these places, and its arc goes out as far as `bulge` says. */
export function curveOf(
  layout: BoardLayout,
  [a, b]: Rivalry,
  placeA: number,
  placeB: number,
  ends: readonly [number, number],
  bulge: number
): Curve {
  // 1 when the two are apart (or one of them is still in the middle), 0 when they are in the same column.
  const apart = Math.min(1, Math.abs(placeA - placeB));
  // Apart, each end leaves towards the other person; together, both leave outwards. Two in the middle: to the right.
  const out = placeA + placeB < -0.001 ? -1 : 1;
  const wayA = apart * Math.sign(placeB - placeA) + (1 - apart) * out;
  const wayB = apart * Math.sign(placeA - placeB) + (1 - apart) * out;
  const half = layout.chipWidth / 2;
  const spread = layout.chipHeight * 0.6;
  const from: Point = { x: placeX(layout, placeA) + wayA * half, y: rowY(layout, a) + ends[0] * spread };
  const to: Point = { x: placeX(layout, placeB) + wayB * half, y: rowY(layout, b) + ends[1] * spread };
  // A curve reaches 3/4 of the way to its controls.
  const pull = apart * 0.45 * Math.abs(to.x - from.x) + ((1 - apart) * layout.reach * bulge) / 0.75;
  return [from, { x: from.x + wayA * pull, y: from.y }, { x: to.x + wayB * pull, y: to.y }, to];
}

export function pathOf([from, c1, c2, to]: Curve): string {
  const n = (value: number): string => value.toFixed(1);
  return `M${n(from.x)} ${n(from.y)}C${n(c1.x)} ${n(c1.y)} ${n(c2.x)} ${n(c2.y)} ${n(to.x)} ${n(to.y)}`;
}

export function pointOn([from, c1, c2, to]: Curve, t: number): Point {
  const u = 1 - t;
  const mix = (p0: number, p1: number, p2: number, p3: number): number =>
    u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
  return { x: mix(from.x, c1.x, c2.x, to.x), y: mix(from.y, c1.y, c2.y, to.y) };
}

/** Where along its arc a sign may stand: the middle first, then further and further towards the ends. */
const STATIONS = [0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73, 0.2, 0.8];

/**
 * One place for the sign of each arc: on the arc, clear of the other signs, and not under a chip. `places` says where
 * the people stand.
 */
export function placeSigns(layout: BoardLayout, arcs: readonly Curve[], places: readonly number[]): Point[] {
  const { sign } = layout;
  const wide = sign * SIGN_SHAPE;
  const placed: Point[] = [];
  /** How much room there is around a sign, at most 1 px more than it needs. */
  const room = (at: Point): number => {
    let least = 2 * sign + 1;
    for (const other of placed) {
      least = Math.min(least, Math.max(Math.abs(at.x - other.x) / SIGN_SHAPE, Math.abs(at.y - other.y)));
    }
    places.forEach((place, person) => {
      const beside = Math.abs(at.x - placeX(layout, place)) - layout.chipWidth / 2 - wide;
      const above = Math.abs(at.y - rowY(layout, person)) - layout.chipHeight / 2 - sign;
      least = Math.min(least, 2 * sign + Math.max(beside, above));
    });
    return least;
  };
  for (const arc of arcs) {
    let best = pointOn(arc, 0.5);
    let most = -Infinity;
    for (const station of STATIONS) {
      const at = pointOn(arc, station);
      const here = room(at);
      if (here > most + 0.01) {
        best = at;
        most = here;
      }
    }
    placed.push(best);
  }
  return placed;
}
