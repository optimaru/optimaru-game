// The practice instances: what the Lab opens with, made here from a seed, so the page is ready to run without a
// download. They follow the recipe the XTW set was published with (its document is linked from the page): places on a
// 1,000 x 1,000 square, some in clusters and some anywhere; a day that is a multiple of the longest trip; time windows
// for a share of the customers; and they are scored by the XTW rules.
//
// A practice instance is written as a file in the layout of the XTW set and read back by the Lab's own parser, so what
// the page runs on and what a visitor downloads are the same thing.
//
// The generator is pinned by practice.test.ts: "practice-100-1" has to stay the same instance for everybody. It uses
// whole numbers and the square root only, which are the same in every browser. A change to it is a new version (the
// first part of the seed below) and new pinned values.
import { parseInstance, roundedDistance } from '@/lab';
import type { Instance } from '@/lab';
import { createRng } from '@/lib/rng';
import type { Rng } from '@/lib/rng';

export const PRACTICE_SIZES = [25, 100, 200, 400] as const;
export type PracticeSize = (typeof PRACTICE_SIZES)[number];
/** Seeds are 1 to this. */
export const PRACTICE_SEEDS = 9999;

export interface Practice {
  size: PracticeSize;
  seed: number;
}

/** What the page opens with. */
export const firstPractice: Practice = { size: 100, seed: 1 };

export function practiceName({ size, seed }: Practice): string {
  return `practice-${size}-${seed}`;
}

/** The practice instance a name stands for ("practice-100-1"), or null. */
export function readPracticeName(name: string): Practice | null {
  const match = /^practice-(\d{1,4})-([1-9]\d{0,3})$/i.exec(name.trim());
  if (match === null) return null;
  const size = PRACTICE_SIZES.find((known) => known === Number(match[1]));
  return size === undefined ? null : { size, seed: Number(match[2]) };
}

/** The next practice instance of the same size; after the last seed comes the first. */
export function nextPractice({ size, seed }: Practice): Practice {
  return { size, seed: (seed % PRACTICE_SEEDS) + 1 };
}

interface Place {
  x: number;
  y: number;
}

interface Node extends Place {
  demand: number;
  ready: number;
  due: number;
  service: number;
}

const FIELD = 1000;

function awayFrom(places: readonly Place[], x: number, y: number, least: number): boolean {
  return places.every((place) => (place.x - x) ** 2 + (place.y - y) ** 2 >= least * least);
}

/** The depot first, then the customers: a share of them in clusters, the rest anywhere, never on top of each other. */
function placesOf(rng: Rng, customers: number): Place[] {
  const depot = rng.chance(0.5)
    ? { x: FIELD / 2, y: FIELD / 2 }
    : { x: rng.int(150, FIELD - 150), y: rng.int(150, FIELD - 150) };
  // Close enough to look like a town, far enough apart that every mark on the map can be told from the next.
  const apart = customers <= 100 ? 22 : customers <= 200 ? 15 : 11;

  const centres: Place[] = [];
  const clusters = rng.int(3, 6) + (customers > 100 ? rng.int(1, 3) : 0);
  for (let tries = 0; centres.length < clusters && tries < 400; tries++) {
    const x = rng.int(90, FIELD - 90);
    const y = rng.int(90, FIELD - 90);
    if (awayFrom([depot, ...centres], x, y, 210)) centres.push({ x, y });
  }
  const spread = customers <= 100 ? 45 : customers <= 200 ? 55 : 65;
  const clustered = rng.pick([40, 55, 70]);

  const places: Place[] = [depot];
  while (places.length <= customers) {
    const centre = rng.int(1, 100) <= clustered ? rng.pick(centres) : null;
    let x = rng.int(0, FIELD);
    let y = rng.int(0, FIELD);
    if (centre !== null) {
      // The sum of two uniform offsets: dense in the middle, thin at the rim.
      x = centre.x + rng.int(-spread, spread) + rng.int(-spread, spread);
      y = centre.y + rng.int(-spread, spread) + rng.int(-spread, spread);
    }
    if (x < 0 || y < 0 || x > FIELD || y > FIELD) continue;
    // The depot's mark is the biggest one: it keeps more room.
    if (awayFrom(places, x, y, apart) && awayFrom([depot], x, y, 2 * apart)) places.push({ x, y });
  }
  return places;
}

/** The least and the greatest width of a time window, in thousandths of the day. */
const WIDTHS = {
  narrow: [50, 100],
  medium: [100, 300],
  wide: [300, 500],
} as const;
type Width = keyof typeof WIDTHS;

/** An instance file in the layout of the XTW set. Every customer can be served by a route of their own. */
export function practiceFile(practice: Practice): string {
  const { size, seed } = practice;
  const rng = createRng(`lab-practice-1/${size}/${seed}`);
  const places = placesOf(rng, size);
  const [depot] = places as [Place, ...Place[]];
  const away = places.map((place) => roundedDistance(place.x - depot.x, place.y - depot.y));

  // The day: a multiple of the longest trip there and back.
  const day = Math.floor((rng.pick([16, 20, 30]) * (2 * Math.max(...away) + 1) + 5) / 10);
  const share = rng.pick([60, 80, 100]);
  const widths = rng.pick<readonly Width[]>([['narrow'], ['medium'], ['wide'], ['narrow', 'medium', 'wide']]);
  const twoWaves = rng.chance(0.4);
  const [least, most] = rng.pick([
    [1, 10],
    [5, 10],
    [1, 100],
    [50, 100],
  ] as const);
  const [quick, slow] = rng.pick([
    [5, 10],
    [10, 20],
  ] as const);

  const nodes: Node[] = [{ ...depot, demand: 0, ready: 0, due: day, service: 0 }];
  for (let c = 1; c <= size; c++) {
    const { x, y } = places[c] as Place;
    const trip = away[c] as number;
    const demand = rng.int(least, most);
    const service = Math.max(1, Math.floor((day * rng.int(quick, slow)) / 1000));
    let ready = 0;
    let due = day;
    if (rng.int(1, 100) <= share) {
      const [low, high] = WIDTHS[rng.pick(widths)];
      const width = Math.max(2, Math.floor((day * rng.int(low, high)) / 1000));
      // The middle of the window is a moment at which a van can be here and still get home in time.
      const first = trip;
      const last = day - trip - service;
      let middle = rng.int(first, last);
      if (twoWaves) {
        const wave = Math.floor((day * (rng.chance(0.5) ? 25 : 75)) / 100) + rng.int(-1, 1) * Math.floor(day / 12);
        middle = Math.min(last, Math.max(first, wave + rng.int(-Math.floor(day / 16), Math.floor(day / 16))));
      }
      ready = Math.max(0, middle - Math.floor(width / 2));
      due = Math.min(day, middle + Math.ceil(width / 2));
    }
    nodes.push({ x, y, demand, ready, due, service });
  }

  // Room for so many customers of an average demand in one van.
  const perVan = size <= 25 ? rng.int(5, 8) : rng.int(8, 14);
  const total = nodes.reduce((sum, node) => sum + node.demand, 0);
  const capacity = Math.max(Math.ceil((total * perVan) / size), ...nodes.map((node) => node.demand));

  return layOut(practiceName(practice), capacity, nodes, `Practice instance of optimaru play, made from seed ${seed}`);
}

/** A file with the sections and the padded columns of the XTW set. */
export function layOut(name: string, capacity: number, nodes: readonly Node[], comment: string): string {
  const rows = (cells: (node: Node) => number[]): string[] =>
    nodes.map((node, i) =>
      [i + 1, ...cells(node)]
        .map((cell) => String(cell).padEnd(6))
        .join(' ')
        .trimEnd()
    );
  return [
    `NAME : ${name}`,
    `COMMENT : "${comment}"`,
    'TYPE : VRPTW',
    `DIMENSION : ${nodes.length}`,
    'EDGE_WEIGHT_TYPE : EUC_2D',
    `CAPACITY : ${capacity}`,
    'NODE_COORD_SECTION',
    ...rows((node) => [node.x, node.y]),
    'DEMAND_SECTION',
    ...rows((node) => [node.demand]),
    'SERVICE_TIME_SECTION',
    ...rows((node) => [node.service]),
    'TIME_WINDOW_SECTION',
    ...rows((node) => [node.ready, node.due]),
    'DEPOT_SECTION',
    '1',
    '-1',
    'EOF',
    '',
  ].join('\n');
}

export function practiceInstance(practice: Practice): Instance {
  return parseInstance(practiceFile(practice), { fileName: `${practiceName(practice)}.vrp` });
}
