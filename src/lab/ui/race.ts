// The race chart's geometry: how answers that get better over time are placed on one drawing, without React.
//
// THE VERTICAL AXIS. Two of the three sets rank by distance alone: one scale, shorter is lower. XTW ranks by the number
// of routes first and by distance second, and those two cannot be folded into one figure. So the axis is made of
// lanes, one per number of routes, fewer routes lower, and inside its lane an answer is placed by its distance. An
// answer that is better by the set's rules is then always lower, also when it saved a route and got longer, and of two
// lines the lower one leads. One unit of distance is the same height in every lane.
//
// The room goes where the time went. The scale is made for what a run stood at when it is looked at every hundredth of
// the time axis or so. A number of routes it only passed through in between gets no lane of its own but a place in a
// narrow band; and inside a lane, answers that were replaced at once do not stretch the scale: a line enters its lane
// from the top edge instead.
export interface RacePoint {
  /** Milliseconds since the run began. */
  ms: number;
  routes: number;
  /** In the unit of the rules. */
  distance: number;
}

export interface RaceLine {
  id: string;
  /** Better and better, in the order of time. */
  points: readonly RacePoint[];
  /** How long the run has been going: its last answer is drawn until here. */
  endMs: number;
}

export interface RaceInput {
  lines: readonly RaceLine[];
  /** The best known value, drawn as a level. */
  best: { routes: number; distance: number } | null;
  /** Lanes per number of routes ("fewest routes first"), or one scale of distance. */
  lanes: boolean;
  /** The length of the time axis. */
  spanMs: number;
  width: number;
  height: number;
  /** Room to leave under the best answer, for the names of lines that end there. */
  foot?: number;
}

export interface RaceLane {
  kind: 'lane';
  /** The number of routes of this lane; null when there is one scale for all. */
  routes: number | null;
  top: number;
  bottom: number;
  /** Where its scale ends: the last lane leaves the foot of the chart free. */
  floor: number;
  /** The distances at the bottom and at the top of the scale. */
  low: number;
  high: number;
  /**
   * Round distances worth a grid line, with their heights. Only in the lowest lane that has room for them: the scale is
   * the same in every lane, and the same distance written twice on one axis reads like a mistake.
   */
  ticks: { distance: number; y: number }[];
}

export interface RaceBand {
  /** 'passed': numbers of routes that were only passed through. 'empty': numbers no answer had. */
  kind: 'passed' | 'empty';
  /** The most and the fewest routes in it. */
  from: number;
  to: number;
  top: number;
  bottom: number;
}

export interface RacePath {
  id: string;
  /** '' for a line without a point. */
  d: string;
  /** Where it ends. */
  x: number;
  y: number;
  /** Its steps: along to `x`, then down to `y`. */
  corners: { x: number; y: number }[];
}

export interface RaceDrawing {
  /** From the top (worst) to the bottom (best). */
  rows: (RaceLane | RaceBand)[];
  /** One path per line, in the order given. */
  paths: RacePath[];
  /** The height of the best known value, or null. */
  bestY: number | null;
  ticks: { ms: number; x: number }[];
}

/** How often a run is looked at, as a share of the time axis: an answer in between is one it passed through. */
const LOOK = 0.012;
/** The least height of a lane: its name fits. */
export const LANE_HEIGHT = 22;
const BAND_HEIGHT = 16;
const EMPTY_HEIGHT = 12;
/** Between the edges of a lane and its scale. */
const PAD = 6;
/** Lanes beyond this many are too thin to read: the worst ones share a band then. */
const MOST_LANES = 6;

/** Round steps: 1, 2 or 5 times a power of ten. */
export function niceStep(range: number, most: number): number {
  if (!(range > 0) || most < 1) return 1;
  const raw = range / most;
  let power = 1;
  while (power * 10 <= raw) power *= 10;
  while (power > raw) power /= 10;
  for (const factor of [1, 2, 5]) if (factor * power >= raw) return factor * power;
  return 10 * power;
}

/** The marks of a time axis: whole steps from 0 to the end. */
export function timeTicks(spanMs: number): number[] {
  const steps = [100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 30_000, 60_000, 120_000, 300_000, 600_000];
  const step = steps.find((each) => spanMs / each <= 6) ?? 1_200_000;
  const ticks: number[] = [];
  for (let ms = 0; ms <= spanMs; ms += step) ticks.push(ms);
  return ticks;
}

interface Extent {
  low: number;
  high: number;
}

function widen(extent: Extent | undefined, distance: number): Extent {
  return extent === undefined
    ? { low: distance, high: distance }
    : { low: Math.min(extent.low, distance), high: Math.max(extent.high, distance) };
}

export function layOutRace(input: RaceInput): RaceDrawing {
  const { lines, best, lanes, width, height, foot = 0 } = input;
  const spanMs = Math.max(1, input.spanMs);
  const laneOf = (routes: number): number => (lanes ? routes : 0);

  // What was there at all, and what a run stood at when it was looked at.
  const seen = new Set<number>();
  const held = new Map<number, Extent>();
  const step = LOOK * spanMs;
  for (const { points } of lines) {
    const from = points[0]?.ms ?? 0;
    points.forEach((point, index) => {
      const next = points[index + 1];
      const lane = laneOf(point.routes);
      seen.add(lane);
      const look = from + step * Math.max(1, Math.ceil((point.ms - from) / step));
      if (next === undefined || look < next.ms) held.set(lane, widen(held.get(lane), point.distance));
    });
  }
  if (best !== null) {
    const lane = laneOf(best.routes);
    seen.add(lane);
    held.set(lane, widen(held.get(lane), best.distance));
  }

  // From the most routes down to the fewest: lanes, bands of numbers passed through, and gaps nobody was in.
  const counts = [...seen].sort((a, b) => b - a);
  const own = new Set([...held.keys()].sort((a, b) => a - b).slice(0, MOST_LANES));
  type Row = { kind: 'lane'; routes: number } | { kind: 'passed' | 'empty'; from: number; to: number };
  const rows: Row[] = [];
  counts.forEach((count, index) => {
    const before = counts[index - 1];
    if (before !== undefined && before - count > 1) {
      const last = rows.at(-1);
      // A number that was jumped over between two that were passed through belongs to their band.
      if (!(last?.kind === 'passed' && !own.has(count))) rows.push({ kind: 'empty', from: before - 1, to: count + 1 });
    }
    if (own.has(count)) {
      rows.push({ kind: 'lane', routes: count });
      return;
    }
    const last = rows.at(-1);
    if (last?.kind === 'passed') last.to = count;
    else rows.push({ kind: 'passed', from: count, to: count });
  });

  // The height that is left after everybody's least is shared by the lanes, by the distance each of them spans.
  const least = rows.reduce(
    (sum, row) => sum + (row.kind === 'lane' ? LANE_HEIGHT : row.kind === 'passed' ? BAND_HEIGHT : EMPTY_HEIGHT),
    0
  );
  const spanOf = (routes: number): number => {
    const extent = held.get(routes) as Extent;
    return extent.high - extent.low;
  };
  const laneRows = rows.filter((row) => row.kind === 'lane');
  const total = laneRows.reduce((sum, row) => sum + spanOf(row.routes), 0);
  const spare = Math.max(0, height - foot - least);
  const placed: (RaceLane | RaceBand)[] = [];
  let top = 0;
  for (const [index, row] of rows.entries()) {
    if (row.kind !== 'lane') {
      const bottom = top + (row.kind === 'passed' ? BAND_HEIGHT : EMPTY_HEIGHT);
      placed.push({ ...row, top, bottom });
      top = bottom;
      continue;
    }
    const share = total > 0 ? spanOf(row.routes) / total : 1 / laneRows.length;
    const floor = top + LANE_HEIGHT + spare * share;
    const bottom = index === rows.length - 1 ? floor + foot : floor;
    const { low, high } = held.get(row.routes) as Extent;
    placed.push({ kind: 'lane', routes: lanes ? row.routes : null, top, bottom, floor, low, high, ticks: [] });
    top = bottom;
  }

  const inside = (lane: RaceLane, distance: number): number => {
    const room = lane.floor - lane.top - 2 * PAD;
    if (lane.high === lane.low) return lane.top + PAD + room / 2;
    const share = Math.min(1, Math.max(0, (distance - lane.low) / (lane.high - lane.low)));
    return lane.floor - PAD - share * room;
  };
  const heightOf = (routes: number, distance: number): number => {
    for (const row of placed) {
      if (row.kind === 'lane') {
        if (row.routes === null || row.routes === routes) return inside(row, distance);
      } else if (routes <= row.from && routes >= row.to) {
        return row.top + ((row.from - routes + 0.5) / (row.from - row.to + 1)) * (row.bottom - row.top);
      }
    }
    return height;
  };
  for (const lane of [...placed].reverse()) {
    if (lane.kind !== 'lane' || lane.high === lane.low) continue;
    const room = lane.floor - lane.top - 2 * PAD;
    // Wide apart if that gives two of them, which is what makes a scale, or else as close as they can be read.
    for (const apart of [34, 18]) {
      const most = Math.min(5, Math.floor(room / apart));
      if (most < 1) break;
      const every = Math.max(1, niceStep(lane.high - lane.low, most));
      lane.ticks = [];
      for (let distance = Math.ceil(lane.low / every) * every; distance <= lane.high; distance += every) {
        lane.ticks.push({ distance, y: inside(lane, distance) });
      }
      if (lane.ticks.length > 1) break;
    }
    if (lane.ticks.length > 1) break;
    lane.ticks = [];
  }

  const across = (ms: number): number => (Math.min(spanMs, Math.max(0, ms)) / spanMs) * width;
  const round = (value: number): number => Math.round(value * 10) / 10;
  const paths = lines.map(({ id, points, endMs }): RacePath => {
    const corners: RacePath['corners'] = [];
    for (const { ms, routes, distance } of points) {
      const x = round(across(ms));
      const y = round(heightOf(routes, distance));
      const before = corners.at(-1);
      if (before === undefined || x - before.x >= 1) corners.push({ x, y });
      // Improvements that fall into the same pixel are one step down.
      else if (corners.length === 1) corners.push({ x: before.x, y });
      else before.y = y;
    }
    const last = corners.at(-1);
    if (last === undefined) return { id, d: '', x: 0, y: 0, corners };
    const end = round(across(endMs));
    if (end > last.x) corners.push({ x: end, y: last.y });
    const d = corners.map(({ x, y }, i) => {
      const before = corners[i - 1];
      if (before === undefined) return `M${x} ${y}`;
      return (x === before.x ? '' : `H${x}`) + (y === before.y ? '' : `V${y}`);
    });
    return { id, d: d.join(''), x: Math.max(end, last.x), y: last.y, corners };
  });

  return {
    rows: placed,
    paths,
    bestY: best === null ? null : heightOf(best.routes, best.distance),
    ticks: timeTicks(spanMs).map((ms) => ({ ms, x: across(ms) })),
  };
}

/** Whether a line goes through a box. */
function crosses({ corners }: RacePath, left: number, right: number, top: number, bottom: number): boolean {
  return corners.some((to, i) => {
    const from = corners[i - 1] ?? to;
    const along = from.y >= top && from.y <= bottom && from.x <= right && to.x >= left;
    const down = to.x >= left && to.x <= right && from.y <= bottom && to.y >= top;
    return along || down;
  });
}

/** Between a line's end and its name. */
const NAME_GAP = 8;

/**
 * The height of the name of every line, written to the left of its end: over the line or under it, where neither another
 * name nor another line is. Those of `first` choose first; a line without room for its name goes without one (null).
 */
export function placeNames(
  paths: readonly RacePath[],
  { widthOf, first, height }: { widthOf: (index: number) => number; first: (index: number) => boolean; height: number }
): (number | null)[] {
  const heights = paths.map((): number | null => null);
  const taken: { left: number; right: number; top: number; bottom: number }[] = [];
  const order = paths.map((path, index) => ({ path, index })).filter(({ path }) => path.d !== '');
  order.sort((a, b) => Number(first(b.index)) - Number(first(a.index)) || a.path.y - b.path.y);
  for (const { path, index } of order) {
    const right = path.x - NAME_GAP;
    const left = right - widthOf(index);
    const free = [path.y - 7, path.y + 15, path.y - 18, path.y + 26].filter(
      (y) =>
        y >= 9 &&
        y <= height - 2 &&
        !taken.some((box) => box.left < right && left < box.right && box.top < y + 1 && y - 10 < box.bottom)
    );
    const y = free.find((each) => !paths.some((other) => crosses(other, left, right, each - 11, each + 2)));
    if (y === undefined) continue;
    heights[index] = y;
    taken.push({ left, right, top: y - 10, bottom: y + 1 });
  }
  return heights;
}

/** What a line stood at `ms` after its start: its last answer by then, or null when it had none yet or was over. */
export function answerAt(line: RaceLine, ms: number): RacePoint | null {
  let low = 0;
  let high = line.points.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((line.points[middle] as RacePoint).ms <= ms) low = middle + 1;
    else high = middle;
  }
  return low === 0 ? null : (line.points[low - 1] as RacePoint);
}

/** The moments the chart's table shows: 0.1 s, 0.3 s, 1 s and so on, and the end. */
export function tableTimes(spanMs: number): number[] {
  const times = [100, 300, 1000, 3000, 10_000, 30_000, 60_000, 120_000, 300_000, 600_000].filter((ms) => ms < spanMs);
  return [...times, spanMs];
}
