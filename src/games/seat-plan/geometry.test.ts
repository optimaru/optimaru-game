import { describe, expect, it } from 'vitest';
import type { Point } from '@/lib/geometry';
import { pathOf, pointOn } from '@/lib/geometry';
import { createRng } from '@/lib/rng';
import type { BoardLayout } from './geometry';
import { LOBBY, centreOf, curveOf, layoutBoard, noteSize, placeNotes, roomAt, routerOf, wallsOf } from './geometry';
import { model } from './model';
import { COLUMNS } from './plan';
import { sceneOf } from './scene';

/**
 * The boxes a board has to fit into. The game's page (a phone, a small phone, a desktop) shows every size, the home page
 * (its smallest box and its largest) the daily one.
 */
const boxes: [width: number, height: number, rows: number[]][] = [
  [356, 356, [2, 3, 4]],
  [326, 326, [2, 3, 4]],
  [608, 608, [2, 3, 4]],
  [304, 246, [3]],
  [467, 490, [3]],
];

const boards = boxes.flatMap(([width, height, sizes]) =>
  sizes.map((rows) => ({ layout: layoutBoard(width, height, rows), rooms: rows * COLUMNS }))
);

const roomsOf = (rooms: number): number[] => Array.from({ length: rooms }, (_, room) => room);

/** How far a point is inside a tile, in pixels; negative outside. */
function inside(layout: BoardLayout, room: number, { x, y }: Point): number {
  const centre = centreOf(layout, room);
  return Math.min(layout.tileWidth / 2 - Math.abs(x - centre.x), layout.tileHeight / 2 - Math.abs(y - centre.y));
}

describe('the floor', () => {
  it('fills its box with rooms a finger can hit, and tiles that fit into them', () => {
    for (const { layout, rooms } of boards) {
      expect(layout.head + layout.rows * layout.roomHeight).toBeCloseTo(layout.height, 6);
      expect(COLUMNS * layout.roomWidth).toBeCloseTo(layout.width, 6);
      expect(layout.roomWidth).toBeGreaterThanOrEqual(44);
      expect(layout.roomHeight).toBeGreaterThanOrEqual(44);
      expect(layout.tileWidth).toBeLessThan(layout.roomWidth - 8);
      expect(layout.tileHeight).toBeLessThan(layout.roomHeight - 8);
      expect(layout.tileHeight).toBeLessThanOrEqual(layout.head);
      // A name and a number under it.
      expect(layout.font + layout.small).toBeLessThan(layout.tileHeight - 4);
      for (const room of roomsOf(rooms)) {
        const { x, y } = centreOf(layout, room);
        expect(roomAt(layout, x, y)).toBe(room);
      }
    }
  });

  it('knows what is no room', () => {
    const layout = layoutBoard(356, 356, 3);
    const lobby = centreOf(layout, LOBBY);
    expect(roomAt(layout, lobby.x, lobby.y)).toBeNull();
    expect(roomAt(layout, -1, 200)).toBeNull();
    expect(roomAt(layout, 357, 200)).toBeNull();
    expect(roomAt(layout, 100, 357)).toBeNull();
  });

  it('has a door between any two rooms side by side, and one to the lobby', () => {
    const layout = layoutBoard(356, 356, 3);
    const walls = wallsOf(layout);
    const blocked = (from: Point, to: Point): boolean =>
      walls.some(([x1, y1, x2, y2]) =>
        x1 === x2
          ? (from.x - x1) * (to.x - x1) < 0 && from.y > y1 && from.y < y2
          : (from.y - y1) * (to.y - y1) < 0 && from.x > x1 && from.x < x2
      );
    const at = (place: number): Point => centreOf(layout, place);
    for (const [a, b] of [
      [0, 1],
      [1, 2],
      [3, 4],
      [0, 3],
      [4, 7],
      [5, 8],
    ] as const) {
      expect(blocked(at(a), at(b)), `${a} and ${b}`).toBe(false);
    }
    expect(blocked(at(LOBBY), at(1))).toBe(false);
    // Beside a door there is a wall.
    expect(blocked({ x: at(0).x, y: at(0).y - 30 }, { x: at(1).x, y: at(1).y - 30 })).toBe(true);
    expect(blocked({ x: at(0).x, y: 10 }, at(0))).toBe(true);
  });
});

describe('a line', () => {
  it('goes around every tile between its two teams, and stays on the board', () => {
    const wrong: string[] = [];
    for (const { layout, rooms } of boards) {
      const route = routerOf(layout);
      for (const from of [LOBBY, ...roomsOf(rooms)]) {
        for (const to of roomsOf(rooms)) {
          if (to === from) continue;
          const curve = curveOf(centreOf(layout, from), centreOf(layout, to), route(from, to));
          const points = Array.from({ length: 41 }, (_, i) => pointOn(curve, i / 40));
          const others = roomsOf(rooms).filter((room) => room !== from && room !== to);
          const deepest = Math.max(...points.flatMap((point) => others.map((room) => inside(layout, room, point))));
          const off = points.some(({ x, y }) => x < 0 || y < 0 || x > layout.width || y > layout.height);
          // On the way from left to right it never goes left, and so on: that would look like a knot.
          const back = points.slice(1).reduce((sum, point, i) => {
            const [last, from, to] = [points[i]!, points[0]!, points[40]!];
            const turned = (was: number, is: number, way: number): number =>
              Math.abs(way) < 1 ? 0 : Math.max(0, (was - is) * Math.sign(way));
            return sum + turned(last.x, point.x, to.x - from.x) + turned(last.y, point.y, to.y - from.y);
          }, 0);
          // The border of a tile covers a pixel, and nobody sees 5 px on the longest lines of the smallest board.
          if (deepest > 1 || back > 5 || off) {
            wrong.push(`${from}-${to}, ${layout.width}x${layout.height}: ${deepest.toFixed(1)}, ${back.toFixed(1)}`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('is straight between rooms that see each other, and the same from both ends', () => {
    const layout = layoutBoard(356, 356, 3);
    const route = routerOf(layout);
    for (const [a, b] of [
      [0, 1],
      [4, 7],
      [0, 4],
      [2, 4],
    ] as const) {
      expect(route(a, b).every((value) => Math.abs(value) === 0)).toBe(true);
    }
    for (const [a, b] of [
      [0, 2],
      [0, 8],
      [1, 6],
    ] as const) {
      const there = curveOf(centreOf(layout, a), centreOf(layout, b), route(a, b));
      const back = curveOf(centreOf(layout, b), centreOf(layout, a), route(b, a));
      for (const t of [0, 0.2, 0.5, 0.9]) {
        expect(pointOn(there, t).x).toBeCloseTo(pointOn(back, 1 - t).x, 6);
        expect(pointOn(there, t).y).toBeCloseTo(pointOn(back, 1 - t).y, 6);
      }
    }
    expect(route(3, 3)).toEqual([0, 0, 0, 0]);
  });

  it('is written as a path', () => {
    const curve = curveOf({ x: 0, y: 0 }, { x: 30, y: 60 }, [1, 2, 3, 4]);
    expect(pathOf(curve)).toBe('M0.0 0.0C11.0 22.0 23.0 44.0 30.0 60.0');
  });
});

describe('the numbers on the lines', () => {
  it('stand on their lines, clear of the tiles and of each other', () => {
    const rng = createRng('notes');
    let notes = 0;
    let crowded = 0;
    for (const level of model.levels) {
      const layout = layoutBoard(356, 356, level.rows);
      const route = routerOf(layout);
      for (let k = 0; k < 40; k++) {
        const instance = model.generate(`notes/${k % 8}`, level);
        const rooms = rng.shuffle(roomsOf(instance.teams.length));
        const lines = sceneOf(instance, rooms, k % 2 ? rng.int(0, rooms.length - 1) : null).lines.map((line) => line!);
        const curves = lines.map(({ walk: [one, other], tone }) => {
          const [a, b] = [rooms[one]!, rooms[other]!];
          return tone === 'faint' ? null : curveOf(centreOf(layout, a), centreOf(layout, b), route(a, b));
        });
        const noted = lines.flatMap(({ note }, i) => (note ? [{ line: i, text: note, at: 0.5 }] : []));
        const places = placeNotes(layout, curves, noted);
        expect(places).toHaveLength(noted.length);
        places.forEach((place, i) => {
          const { width, height } = noteSize(layout, noted[i]!.text);
          const near = (point: Point, wide: number, high: number): boolean =>
            Math.abs(point.x - place.x) < wide && Math.abs(point.y - place.y) < high;
          const onTile = roomsOf(rooms.length).some((room) =>
            near(centreOf(layout, room), (layout.tileWidth + width) / 2 - 3, (layout.tileHeight + height) / 2 - 3)
          );
          const onNote = places.slice(0, i).some((other) => near(other, width - 3, height - 3));
          notes += 1;
          if (onTile || onNote) crowded += 1;
        });
      }
    }
    expect(notes).toBeGreaterThan(200);
    // There are plans with more numbers than room for them; they are rare, and a number is readable all the same.
    expect(crowded / notes).toBeLessThan(0.03);
  });
});
