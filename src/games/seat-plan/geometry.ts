// Where everything on the board stands, in pixels of its box: rooms, tiles, the lobby in front of them, and the lines
// between two teams. Board.tsx turns this into elements and paint.ts into a picture, so the two agree.
//
// Three rooms in a row are three points on one line, so a straight line from the first to the third would look like two
// lines, one to each neighbour. A line therefore goes around the tiles in between: `route` tries a few bends and takes
// the least bent one that keeps clear of them.
import type { Point } from '@/lib/geometry';
import { distanceToSegment2 } from '@/lib/geometry';
import { COLUMNS } from './plan';

/** A place a team can be in: a room, or the lobby, where it waits for one. */
export type Place = number;
export const LOBBY: Place = -1;

/** How far the two control points of a line are from where they would be on a straight one: x, y, x, y. */
export type Bend = readonly [number, number, number, number];
const STRAIGHT: Bend = [0, 0, 0, 0];

export interface BoardLayout {
  width: number;
  height: number;
  rows: number;
  /** The height of the strip on top. */
  head: number;
  /** The size of a room, walls included. */
  roomWidth: number;
  roomHeight: number;
  tileWidth: number;
  tileHeight: number;
  /** The size of a team's name, and of the small numbers. */
  font: number;
  small: number;
  /** The width of a line of one walk a day. */
  stroke: number;
}

const clamp = (value: number, least: number, most: number): number => Math.max(least, Math.min(most, value));

export function layoutBoard(width: number, height: number, rows: number): BoardLayout {
  const head = Math.round(clamp(height * 0.15, 40, 78));
  const roomWidth = width / COLUMNS;
  const roomHeight = (height - head) / rows;
  const tileWidth = Math.round(clamp(roomWidth * 0.68, 60, 150));
  const tileHeight = Math.round(clamp(roomHeight * 0.45, 34, Math.min(66, head - 8)));
  const font = clamp(Math.min(tileHeight * 0.31, tileWidth * 0.158), 11.5, 18);
  return {
    width,
    height,
    rows,
    head,
    roomWidth,
    roomHeight,
    tileWidth,
    tileHeight,
    font,
    small: clamp(font * 0.88, 11, 15),
    stroke: clamp(Math.min(roomWidth, roomHeight * 1.2) * 0.0078, 0.65, 1.35),
  };
}

export function centreOf(layout: BoardLayout, place: Place): Point {
  if (place === LOBBY) return { x: layout.width / 2, y: layout.head / 2 };
  return {
    x: ((place % COLUMNS) + 0.5) * layout.roomWidth,
    y: layout.head + (Math.floor(place / COLUMNS) + 0.5) * layout.roomHeight,
  };
}

/** How far below the middle of a room the tag stands that says whom the player had there. */
export const tagDrop = (layout: BoardLayout): number => layout.tileHeight / 2 + layout.small * 1.2;

/** The room at a point of the board; null outside of the rooms. */
export function roomAt(layout: BoardLayout, x: number, y: number): number | null {
  const column = Math.floor(x / layout.roomWidth);
  const row = Math.floor((y - layout.head) / layout.roomHeight);
  return column < 0 || column >= COLUMNS || row < 0 || row >= layout.rows ? null : row * COLUMNS + column;
}

// ---------------------------------------------------------------------------------------------------------
// Lines

/** The four points of a line as a cubic curve. */
export type Curve = readonly [Point, Point, Point, Point];

export function curveOf(from: Point, to: Point, bend: Bend): Curve {
  const dx = (to.x - from.x) / 3;
  const dy = (to.y - from.y) / 3;
  return [
    from,
    { x: from.x + dx + bend[0], y: from.y + dy + bend[1] },
    { x: to.x - dx + bend[2], y: to.y - dy + bend[3] },
    to,
  ];
}

export function pointOn([a, b, c, d]: Curve, t: number): Point {
  const u = 1 - t;
  const [p, q, r, s] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return { x: p * a.x + q * b.x + r * c.x + s * d.x, y: p * a.y + q * b.y + r * c.y + s * d.y };
}

export function pathOf([a, b, c, d]: Curve): string {
  const at = ({ x, y }: Point): string => `${x.toFixed(1)} ${y.toFixed(1)}`;
  return `M${at(a)}C${at(b)} ${at(c)} ${at(d)}`;
}

/** How far a line keeps from a tile it has nothing to do with, and from the edge of the floor. */
const CLEAR = 5;

/** How deep a point is inside a tile that has `margin` around it; 0 outside. */
function depthIn(layout: BoardLayout, room: number, { x, y }: Point, margin: number): number {
  const centre = centreOf(layout, room);
  const inX = layout.tileWidth / 2 + margin - Math.abs(x - centre.x);
  const inY = layout.tileHeight / 2 + margin - Math.abs(y - centre.y);
  return inX > 0 && inY > 0 ? Math.min(inX, inY) : 0;
}

/**
 * A shape to try: both control points moved by (x, y) steps, or the second one the opposite way (an S), and both drawn
 * towards each other by a share of the distance, which makes the bend more pointed: round a corner instead of over it.
 */
interface Shape {
  x: number;
  y: number;
  second: 1 | -1;
  pointed: number;
}

/** The shapes, the least bent first. */
const SHAPES: readonly Shape[] = (() => {
  const most = 15;
  const list: Shape[] = [];
  for (let x = -most; x <= most; x++) {
    for (let y = -most; y <= most; y++) {
      if (x * x + y * y > most * most) continue;
      for (const pointed of [0, 0.3, 0.6]) {
        list.push({ x, y, second: 1, pointed });
        if (x !== 0 || y !== 0) list.push({ x, y, second: -1, pointed });
      }
    }
  }
  // An S is harder to follow than a bow, and a pointed line harder than a round one.
  const cost = ({ x, y, second, pointed }: Shape): number => (x * x + y * y) * (second === 1 ? 1 : 1.6) + 60 * pointed;
  return list.sort((one, other) => cost(one) - cost(other));
})();

/**
 * The least bent line that keeps clear of the other tiles and never runs back on its way; where there is none, the one
 * that is the least trouble.
 */
function route(layout: BoardLayout, from: Place, to: Place): Bend {
  const a = centreOf(layout, from);
  const b = centreOf(layout, to);
  const step = Math.min(layout.roomWidth, layout.roomHeight) / 12;
  // Off the floor is as bad as into a tile; only a line from the lobby may cross the strip on top.
  const top = from === LOBBY || to === LOBBY ? 0 : layout.head;
  // Of two bows that are equally bent the shapes hold the one to the left or upwards first. Right of the middle and below
  // it the other one leads outwards, where there are fewer lines.
  const stepX = a.x + b.x > layout.width + 1 ? -step : step;
  const stepY = a.y + b.y > layout.head + layout.height + 1 ? -step : step;
  // Rounded: the lobby and the rooms under it are in one column, whatever the last digit says.
  const [wayX, wayY] = [Math.sign(Math.round(b.x - a.x)), Math.sign(Math.round(b.y - a.y))];
  let best = STRAIGHT;
  let least = Infinity;
  for (const { x, y, second, pointed } of SHAPES) {
    const [outX, outY] = [x * stepX, y * stepY];
    const [inX, inY] = [pointed * (b.x - a.x), pointed * (b.y - a.y)];
    const bend: Bend = [outX + inX, outY + inY, second * outX - inX, second * outY - inY];
    const curve = curveOf(a, b, bend);
    let trouble = 0;
    let last = a;
    for (let i = 1; i < 28 && trouble < least; i++) {
      const point = pointOn(curve, i / 28);
      trouble += Math.max(0, (last.x - point.x) * wayX) + Math.max(0, (last.y - point.y) * wayY);
      last = point;
      for (let room = 0; room < layout.rows * COLUMNS; room++) {
        // Squared: coming a little close to two tiles is better than cutting through the corner of one.
        if (room !== from && room !== to) trouble += depthIn(layout, room, point, CLEAR) ** 2;
      }
      trouble += Math.max(0, CLEAR - point.x, point.x + CLEAR - layout.width);
      trouble += Math.max(0, top + CLEAR - point.y, point.y + CLEAR - layout.height);
    }
    if (trouble >= least) continue;
    least = trouble;
    best = bend;
    if (trouble === 0) break;
  }
  return best;
}

export type Router = (from: Place, to: Place) => Bend;

/** The bend of the line between two places of a board, worked out once for each two. */
export function routerOf(layout: BoardLayout): Router {
  const known = new Map<number, Bend>();
  return (from, to) => {
    if (from === to) return STRAIGHT;
    const [a, b] = from < to ? [from, to] : [to, from];
    const key = (a + 1) * 100 + b;
    let bend = known.get(key);
    if (!bend) {
      bend = route(layout, a, b);
      known.set(key, bend);
    }
    return from < to ? bend : [bend[2], bend[3], bend[0], bend[1]];
  };
}

// ---------------------------------------------------------------------------------------------------------
// The numbers on the lines

/** A number on a line: which of the lines, its text, and how far along it it would like to stand (0 to 1). */
export interface Note {
  line: number;
  text: string;
  at: number;
}

/** The size of a number on a line, about as board.css and paint.ts draw it. */
export function noteSize(layout: BoardLayout, text: string): { width: number; height: number } {
  return { width: (text.length * 0.56 + 1.1) * layout.small, height: 1.55 * layout.small };
}

/** A line as a few straight pieces, near enough to say how far something is from it. */
const piecesOf = (curve: Curve): Point[] => Array.from({ length: 13 }, (_, i) => pointOn(curve, i / 12));

function distanceTo(pieces: readonly Point[], point: Point): number {
  let least = Infinity;
  for (let i = 1; i < pieces.length; i++) {
    least = Math.min(least, distanceToSegment2(point, pieces[i - 1] as Point, pieces[i] as Point));
  }
  return Math.sqrt(least);
}

/**
 * A place on its line for every number: near to where it would like to be, clear of the tiles and of each other, and
 * rather not where another line passes, because then it could be the number of either. `lines` are all lines that can be
 * seen well.
 */
export function placeNotes(layout: BoardLayout, lines: readonly (Curve | null)[], notes: readonly Note[]): Point[] {
  const placed: { at: Point; width: number; height: number }[] = [];
  const seen = lines.map((curve) => curve && piecesOf(curve));
  for (const note of notes) {
    const curve = lines[note.line] as Curve;
    const { width, height } = noteSize(layout, note.text);
    let best = pointOn(curve, note.at);
    let least = Infinity;
    for (let step = 0; step <= 24; step++) {
      const t = 0.14 + step * 0.03;
      const point = pointOn(curve, t);
      let trouble = Math.abs(t - note.at) * 6;
      seen.forEach((pieces, i) => {
        if (pieces && i !== note.line) trouble += 3 * Math.max(0, 1 - distanceTo(pieces, point) / height);
      });
      for (let room = 0; room < layout.rows * COLUMNS; room++) {
        const centre = centreOf(layout, room);
        const inX = (layout.tileWidth + width) / 2 + 2 - Math.abs(point.x - centre.x);
        const inY = (layout.tileHeight + height) / 2 + 2 - Math.abs(point.y - centre.y);
        if (inX > 0 && inY > 0) trouble += 4 * Math.min(inX, inY);
      }
      for (const other of placed) {
        const inX = (width + other.width) / 2 + 2 - Math.abs(point.x - other.at.x);
        const inY = (height + other.height) / 2 + 2 - Math.abs(point.y - other.at.y);
        if (inX > 0 && inY > 0) trouble += 4 * Math.min(inX, inY);
      }
      trouble += 4 * Math.max(0, width / 2 + 2 - point.x, point.x + width / 2 + 2 - layout.width);
      if (trouble < least) {
        least = trouble;
        best = point;
      }
    }
    placed.push({ at: best, width, height });
  }
  return placed.map(({ at }) => at);
}

// ---------------------------------------------------------------------------------------------------------
// The floor

/** A straight piece of wall: x1, y1, x2, y2. */
export type Wall = readonly [number, number, number, number];

/** The walls between the rooms and to the lobby, with a door in the middle of each. */
export function wallsOf(layout: BoardLayout): Wall[] {
  const { roomWidth, roomHeight, head, rows } = layout;
  const door = Math.round(Math.min(roomWidth, roomHeight) * 0.3);
  const walls: Wall[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      const [x, y] = [column * roomWidth, head + row * roomHeight];
      // Above: a wall to the room there, or to the lobby, which has its one door in the middle of the floor.
      if (row > 0 || column === 1) {
        walls.push([x, y, x + (roomWidth - door) / 2, y], [x + (roomWidth + door) / 2, y, x + roomWidth, y]);
      } else {
        walls.push([x, y, x + roomWidth, y]);
      }
      if (column > 0) {
        walls.push([x, y, x, y + (roomHeight - door) / 2], [x, y + (roomHeight + door) / 2, x, y + roomHeight]);
      }
    }
  }
  return walls;
}
