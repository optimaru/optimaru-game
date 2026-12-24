// Gangnam as the game sees it: its public places, how long each drive between two of them takes, and the shape of the
// way on the board. All of it is asked of OSRM once, when the game is opened (docs/road-map.md).
import type { Text } from '@/i18n';
import type { Point } from '@/lib/geometry';
import type { Places, Roads } from '@/lib/roads/open';
import type { MapGround } from '@/ui/routeMapPaint';
import data from './map.json' with { type: 'json' };

/** The board is FIELD x FIELD units; 5.8 km of Gangnam in each direction. */
export const FIELD = 1000;
/** How far to the right of the middle of the road a drive is drawn: there and back are then two lines, not one. */
const LANE = 5;

export interface Place {
  name: Text;
  /** A subway station: the loops begin at one. */
  station: boolean;
  /** Where a car stops for it, in whole units of the board, y down. */
  point: Point;
}

export interface City {
  places: readonly Place[];
  /** Whole seconds, row by row: seconds[a * places.length + b] is the drive from a to b. */
  seconds: readonly number[];
  /** The drive from a to b on the board, both ends included. */
  drive(a: number, b: number): readonly Point[];
}

export const ground: MapGround = { water: data.water, green: data.green, roads: data.roads };
/** The packed roads: public/osrm/<network>.roads. */
export const network = { name: 'gangnam', version: data.roadsFile.sha256 };
/** The day of the map. */
export const mapDate = data.date;

const [west, south, east, north] = data.board.map((v) => v / 1e6) as [number, number, number, number];

function project(lon: number, lat: number): Point {
  return { x: ((lon - west) / (east - west)) * FIELD, y: ((north - lat) / (north - south)) * FIELD };
}

/** The line moved to the right of the way it runs, in the units of the board. */
export function keepRight(line: readonly Point[], by: number): Point[] {
  const points = line.filter((p, i) => i === 0 || p.x !== line[i - 1]!.x || p.y !== line[i - 1]!.y);
  if (points.length < 2) return [...points];
  // Per stretch the unit vector to its right; y points down, so east (1, 0) has south (0, 1) on its right.
  const right = points.slice(1).map((p, i) => {
    const [dx, dy] = [p.x - points[i]!.x, p.y - points[i]!.y];
    const length = Math.hypot(dx, dy);
    return { x: -dy / length, y: dx / length };
  });
  return points.map((p, i) => {
    const a = right[Math.max(0, i - 1)]!;
    const b = right[Math.min(right.length - 1, i)]!;
    const sum = { x: a.x + b.x, y: a.y + b.y };
    // At a corner the two sides meet further out; a sharp one is cut off, and a turn on the spot has no side.
    const scale = Math.min(2, 2 / Math.max(0.5, sum.x * sum.x + sum.y * sum.y));
    return { x: p.x + sum.x * scale * by, y: p.y + sum.y * scale * by };
  });
}

/** Works out the city from its roads. */
export function surveyCity(roads: Roads): City {
  const at: Places = Int32Array.from(data.places.flatMap((place) => place.at));
  const count = data.places.length;
  const stops = roads.nearest(at, true);
  const places = data.places.map(({ ko, en, kind }, i): Place => {
    const point = project(stops[3 * i]!, stops[3 * i + 1]!);
    return {
      name: { en, ko },
      station: kind === 'station',
      point: { x: Math.round(point.x), y: Math.round(point.y) },
    };
  });
  const seconds = Array.from(roads.table(at, true), (s) => {
    if (s < 0) throw new Error('two places of the map have no way between them');
    return Math.round(s);
  });

  const drives = new Map<number, readonly Point[]>();
  return {
    places,
    seconds,
    drive(a, b) {
      const key = a * count + b;
      const known = drives.get(key);
      if (known) return known;
      const found = roads.route(Int32Array.of(at[2 * a]!, at[2 * a + 1]!, at[2 * b]!, at[2 * b + 1]!), true);
      const line: Point[] = [];
      for (let i = 0; found && i < found.line.length; i += 2) line.push(project(found.line[i]!, found.line[i + 1]!));
      const made = [places[a]!.point, ...keepRight(line, LANE), places[b]!.point];
      drives.set(key, made);
      return made;
    },
  };
}

let current: City | null = null;

/** The city, once the game was opened. */
export function city(): City {
  if (!current) throw new Error('Gangnam Run was asked for a board before its roads were there (Game.prepare)');
  return current;
}

let opening: Promise<void> | null = null;

/** Loads the roads, once; again after a failure. */
export function openCity(load: () => Promise<Roads>): Promise<void> {
  opening ??= load().then(
    (roads) => {
      current = surveyCity(roads);
    },
    (problem: unknown) => {
      opening = null;
      throw problem;
    }
  );
  return opening;
}
