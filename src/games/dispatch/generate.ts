// How a board of Dispatch is made. A layout of doors; a hidden plan for it, a little longer than need be; promises
// that this plan keeps, so that every board can be solved; and then a judgement: is it worth solving? A board is
// taken only when its promises cost driving and when always driving to the nearest door goes wrong on it.
//
// Everything is drawn from the seed and worked out in integers, so a seed is one board in every browser.
import type { Point } from '@/lib/geometry';
import { distance2 } from '@/lib/geometry';
import type { Rng } from '@/lib/rng';
import { createRng } from '@/lib/rng';
import type { DispatchInstance } from './plan';
import { FIELD, UNITS_PER_MINUTE } from './plan';

/** Nothing is placed closer to the edges than this, so that no mark and no label is cut. */
const MARGIN = { left: 80, right: 80, top: 60, bottom: 90 } as const;

/** How many drafts a seed may take before the best one so far is good enough. */
const DRAFTS = 24;

const OPEN = 9 * 60;
const SERVICE = 5;

export interface Shape {
  orders: number;
  couriers: number;
  /** No two doors are closer than this, in units: far enough to tell apart with a finger. */
  spacing: number;
}

// ---------------------------------------------------------------------------------------------------------
// The layout

/** Whole minutes for a straight drive, rounded up, so that a detour is never quicker than the direct way. */
function minutes(a: Point, b: Point): number {
  const square = distance2(a, b);
  let time = Math.ceil(Math.sqrt(square) / UNITS_PER_MINUTE);
  // Exact, whatever the division rounded to.
  while (time > 0 && ((time - 1) * UNITS_PER_MINUTE) ** 2 >= square) time -= 1;
  while ((time * UNITS_PER_MINUTE) ** 2 < square) time += 1;
  return time;
}

function matrixOf(points: readonly Point[]): number[] {
  return points.flatMap((a) => points.map((b) => minutes(a, b)));
}

function clear(points: readonly Point[], candidate: Point, spacing: number): boolean {
  return points.every((point) => distance2(point, candidate) >= spacing * spacing);
}

/** The depot somewhere in the middle, doors partly around a few centres and partly anywhere. Null when crowded out. */
function layout(rng: Rng, shape: Shape): Point[] | null {
  const lo = { x: MARGIN.left, y: MARGIN.top };
  const hi = { x: FIELD.width - MARGIN.right, y: FIELD.height - MARGIN.bottom };
  const points: Point[] = [{ x: rng.int(380, 620), y: rng.int(300, 480) }];
  const centres: Array<Point & { reach: number }> = [];
  const wanted = rng.int(2, 4);
  for (let tries = 0; centres.length < wanted && tries < 100; tries++) {
    const centre = { x: rng.int(lo.x + 60, hi.x - 60), y: rng.int(lo.y + 60, hi.y - 60), reach: rng.int(130, 230) };
    if (clear(centres, centre, 280)) centres.push(centre);
  }
  const gathered = rng.int(40, 65);
  for (let order = 1; order <= shape.orders; order++) {
    let placed = false;
    for (let tries = 0; tries < 300 && !placed; tries++) {
      let at: Point;
      if (centres.length > 0 && rng.int(0, 99) < gathered) {
        const { x, y, reach } = rng.pick(centres);
        at = { x: x + rng.int(-reach, reach), y: y + rng.int(-reach, reach) };
      } else {
        at = { x: rng.int(lo.x, hi.x), y: rng.int(lo.y, hi.y) };
      }
      if (at.x < lo.x || at.x > hi.x || at.y < lo.y || at.y > hi.y) continue;
      if (!clear(points.slice(0, 1), at, Math.round(shape.spacing * 1.1)) || !clear(points, at, shape.spacing))
        continue;
      points.push(at);
      placed = true;
    }
    if (!placed) return null;
  }
  return points;
}

// ---------------------------------------------------------------------------------------------------------
// A quick search, for the generator's own judgement. It is not par: par is the engine's.

type Routes = number[][];

/** A route that keeps every promise, with what it takes to see at once whether one more order fits into it. */
interface Tour {
  stops: readonly number[];
  /** Per stop: when its delivery begins, and the latest it could begin without making a later stop late. */
  start: number[];
  latest: number[];
  drive: number;
  load: number;
}

function tourOf(instance: DispatchInstance, stops: readonly number[]): Tour {
  const { matrix, ready, due, load, service } = instance;
  const size = instance.orders + 1;
  const tour: Tour = { stops, start: [], latest: new Array<number>(stops.length), drive: 0, load: 0 };
  let at = 0;
  let time = instance.open;
  for (const stop of stops) {
    const leg = matrix[at * size + stop] as number;
    const start = Math.max(time + leg, ready[stop] as number);
    tour.start.push(start);
    tour.drive += leg;
    tour.load += load[stop] as number;
    time = start + service;
    at = stop;
  }
  tour.drive += matrix[at * size] as number;
  let next = 0;
  let latest = instance.close;
  for (let i = stops.length - 1; i >= 0; i--) {
    const stop = stops[i] as number;
    latest = Math.min(due[stop] as number, latest - (matrix[stop * size + next] as number) - service);
    tour.latest[i] = latest;
    next = stop;
  }
  return tour;
}

interface Slot {
  place: number;
  /** The minutes of driving it adds. */
  more: number;
}

/** Where one more order adds the least driving to a tour without breaking anything; null when that is nowhere. */
function slotIn(instance: DispatchInstance, tour: Tour, order: number): Slot | null {
  const { matrix, ready, due, load, service, open, close, capacity } = instance;
  if (tour.load + (load[order] as number) > capacity) return null;
  const size = instance.orders + 1;
  const { stops } = tour;
  let place = -1;
  let least = Infinity;
  let from = 0;
  let leave = open;
  for (let i = 0; i <= stops.length; i++) {
    const to = i < stops.length ? (stops[i] as number) : 0;
    const there = matrix[from * size + order] as number;
    const start = Math.max(leave + there, ready[order] as number);
    // No later place is reached any earlier.
    if (start > (due[order] as number)) break;
    const on = matrix[order * size + to] as number;
    const more = there + on - (matrix[from * size + to] as number);
    if (more < least && start + service + on <= (i < stops.length ? (tour.latest[i] as number) : close)) {
      least = more;
      place = i;
    }
    if (i < stops.length) leave = (tour.start[i] as number) + service;
    from = to;
  }
  return place < 0 ? null : { place, more: least };
}

/** The tours with one more order in one of them, where it adds the least; null when it fits nowhere. */
function withOrder(instance: DispatchInstance, tours: readonly Tour[], order: number): Tour[] | null {
  let taker = -1;
  let best: Slot = { place: 0, more: Infinity };
  tours.forEach((tour, k) => {
    const slot = slotIn(instance, tour, order);
    if (slot !== null && slot.more < best.more) {
      best = slot;
      taker = k;
    }
  });
  if (taker < 0) return null;
  return tours.map((tour, k) => (k === taker ? tourOf(instance, inserted(tour.stops, best.place, order)) : tour));
}

function inserted(stops: readonly number[], place: number, order: number): number[] {
  return [...stops.slice(0, place), order, ...stops.slice(place)];
}

const totalOf = (tours: readonly Tour[]): number => tours.reduce((sum, tour) => sum + tour.drive, 0);

export interface Found {
  routes: Routes;
  /** Minutes of driving. */
  drive: number;
  /** Orders that found no place. */
  left: number[];
}

/**
 * Looks for a short plan: takes a few neighbouring orders out and puts each back where it adds the least driving, again
 * and again, and keeps what is not worse. `start` keeps every promise but may leave orders out.
 */
export function search(instance: DispatchInstance, start: Routes, rng: Rng, rounds: number): Found {
  const { orders, matrix } = instance;
  const size = orders + 1;
  const neighbours: number[][] = [[]];
  for (let order = 1; order <= orders; order++) {
    const others: number[] = [];
    for (let other = 1; other <= orders; other++) if (other !== order) others.push(other);
    others.sort((a, b) => (matrix[order * size + a] as number) - (matrix[order * size + b] as number) || a - b);
    neighbours.push(others);
  }

  let tours = start.map((route) => tourOf(instance, route));
  let left: number[] = [];
  const fill = (into: Tour[], waiting: readonly number[]): { tours: Tour[]; left: number[] } => {
    const out: number[] = [];
    for (const order of waiting) {
      const next = withOrder(instance, into, order);
      if (next === null) out.push(order);
      else into = next;
    }
    return { tours: into, left: out };
  };
  const placed = new Set(start.flat());
  for (let order = 1; order <= orders; order++) if (!placed.has(order)) left.push(order);
  if (left.length > 0) ({ tours, left } = fill(tours, left));

  let length = totalOf(tours);
  for (let round = 0; round < rounds; round++) {
    const seed = rng.int(1, orders);
    const out = [seed];
    const count = Math.min(orders, rng.int(2, 5));
    for (const other of neighbours[seed] as number[]) {
      if (out.length >= count) break;
      if (rng.int(0, 2) > 0) out.push(other);
    }
    const rest = tours.map((tour) =>
      tour.stops.some((stop) => out.includes(stop))
        ? tourOf(
            instance,
            tour.stops.filter((stop) => !out.includes(stop))
          )
        : tour
    );
    const next = fill(rest, rng.shuffle([...left, ...out.filter((order) => !left.includes(order))]));
    const nextLength = totalOf(next.tours);
    if (next.left.length < left.length || (next.left.length === left.length && nextLength <= length)) {
      ({ tours, left } = next);
      length = nextLength;
    }
  }
  return { routes: tours.map((tour) => [...tour.stops]), drive: length, left };
}

/** The minutes a route drives, whatever it breaks. */
function driveOf(instance: DispatchInstance, route: readonly number[]): number {
  let at = 0;
  let total = 0;
  for (const order of route) {
    total += instance.matrix[at * (instance.orders + 1) + order] as number;
    at = order;
  }
  return total + (instance.matrix[at * (instance.orders + 1)] as number);
}

// ---------------------------------------------------------------------------------------------------------
// The obvious way to play

/**
 * What comes of always driving to the nearest door that can still be served: on time, with room for the parcels and with
 * time to come back. One courier after the other ('one by one'), or whoever is free first drives next ('side by side').
 */
export function nearestFirst(instance: DispatchInstance, how: 'one by one' | 'side by side'): Found {
  const { orders, couriers, matrix, ready, due, load, service, open, close } = instance;
  const size = orders + 1;
  const routes: Routes = Array.from({ length: couriers }, () => []);
  const time = new Array<number>(couriers).fill(open);
  const room = new Array<number>(couriers).fill(instance.capacity);
  const at = new Array<number>(couriers).fill(0);
  const left = new Set<number>(Array.from({ length: orders }, (_, i) => i + 1));
  const finished = new Set<number>();
  while (left.size > 0 && finished.size < couriers) {
    let courier = -1;
    for (let k = 0; k < couriers; k++) {
      if (finished.has(k)) continue;
      if (courier < 0 || (how === 'side by side' && (time[k] as number) < (time[courier] as number))) courier = k;
    }
    let nearest = 0;
    let least = Infinity;
    for (const order of left) {
      if ((load[order] as number) > (room[courier] as number)) continue;
      const leg = matrix[(at[courier] as number) * size + order] as number;
      const arrive = (time[courier] as number) + leg;
      if (arrive > (due[order] as number)) continue;
      const leave = Math.max(arrive, ready[order] as number) + service;
      if (leave + (matrix[order * size] as number) > close) continue;
      if (leg < least) {
        least = leg;
        nearest = order;
      }
    }
    if (nearest === 0) {
      finished.add(courier);
      continue;
    }
    time[courier] = Math.max((time[courier] as number) + least, ready[nearest] as number) + service;
    room[courier] = (room[courier] as number) - (load[nearest] as number);
    at[courier] = nearest;
    (routes[courier] as number[]).push(nearest);
    left.delete(nearest);
  }
  return { routes, drive: routes.reduce((sum, route) => sum + driveOf(instance, route), 0), left: [...left] };
}

// ---------------------------------------------------------------------------------------------------------
// Promises

const ceilTo = (value: number, step: number): number => Math.ceil(value / step) * step;
const floorTo = (value: number, step: number): number => Math.floor(value / step) * step;

export interface Tuning {
  /** Out of 100 orders: how many get "by", "from" and "between"; the rest is promised nothing. */
  by: number;
  from: number;
  between: number;
  /** Minutes a "by" lies behind the hidden plan's arrival, at most (before rounding up to ten minutes). */
  slack: number;
  /** By how many percent the hidden plan is longer than the shortest without promises, at least and at most. */
  stretch: [number, number];
  rounds: number;
}

export const defaultTuning: Tuning = {
  by: 65,
  from: 10,
  between: 13,
  slack: 5,
  stretch: [25, 45],
  rounds: 250,
};

/** The same day without a promise: everybody may be served at any time. */
export function relaxed(instance: DispatchInstance): DispatchInstance {
  return {
    ...instance,
    ready: instance.ready.map(() => instance.open),
    due: instance.due.map(() => instance.close),
  };
}

/** A plan that is a little longer than it has to be: single orders moved to another place at random. */
function detour(instance: DispatchInstance, short: Found, rng: Rng, percent: number): Routes {
  let routes = short.routes.map((route) => (rng.chance(0.5) ? [...route] : [...route].reverse()));
  let length = short.drive;
  const goal = short.drive * (100 + percent);
  for (let tries = 0; tries < 200 && length * 100 < goal; tries++) {
    const order = rng.int(1, instance.orders);
    const next = routes.map((route) => route.filter((other) => other !== order));
    const courier = rng.int(0, instance.couriers - 1);
    const route = next[courier] as number[];
    route.splice(rng.int(0, route.length), 0, order);
    const load = route.reduce((sum, other) => sum + (instance.load[other] as number), 0);
    if (load > instance.capacity || next.some((one) => one.length === 0)) continue;
    const longer = next.reduce((sum, one) => sum + driveOf(instance, one), 0);
    if (longer <= length || longer * 100 > goal + 6 * short.drive) continue;
    routes = next;
    length = longer;
  }
  return routes;
}

export interface Draft {
  instance: DispatchInstance;
  hidden: Routes;
  /** The shortest plan the quick search found without promises, and with them. */
  free: number;
  bound: number;
}

/** One draft of a board; null when the layout did not work out. */
export function draft(rng: Rng, shape: Shape, tuning: Tuning = defaultTuning): Draft | null {
  const points = layout(rng, shape);
  if (points === null) return null;
  const { orders, couriers } = shape;
  const load = [0];
  for (let order = 1; order <= orders; order++) load.push(rng.pick([1, 1, 1, 2, 2, 3]));
  const parcels = load.reduce((sum, parcel) => sum + parcel, 0);
  const day: DispatchInstance = {
    orders,
    couriers,
    capacity: Math.ceil(parcels / couriers) + 1,
    open: OPEN,
    close: OPEN + 24 * 60,
    service: SERVICE,
    points,
    load,
    ready: load.map(() => OPEN),
    due: load.map(() => OPEN + 24 * 60),
    matrix: matrixOf(points),
  };
  const short = search(
    day,
    Array.from({ length: couriers }, () => []),
    rng,
    tuning.rounds
  );
  if (short.left.length > 0) return null;
  const hidden = detour(day, short, rng, rng.int(tuning.stretch[0], tuning.stretch[1]));

  // The hidden plan's day decides what can be promised.
  const ready = [...day.ready];
  const due = [...day.due];
  let latest = OPEN;
  for (const route of hidden) {
    let at = 0;
    let time = OPEN;
    for (const order of route) {
      const arrive = time + (day.matrix[at * (orders + 1) + order] as number);
      const kind = rng.int(0, 99);
      if (kind < tuning.by) {
        due[order] = ceilTo(arrive + rng.int(0, tuning.slack), 10);
      } else if (kind < tuning.by + tuning.from) {
        ready[order] = Math.max(OPEN, floorTo(arrive + rng.int(0, 15), 10));
      } else if (kind < tuning.by + tuning.from + tuning.between) {
        ready[order] = Math.max(OPEN, floorTo(arrive + rng.int(-15, 10), 10));
        due[order] = (ready[order] as number) + rng.pick([30, 30, 40, 60]);
      }
      const start = Math.max(arrive, ready[order] as number);
      if (start > (due[order] as number)) due[order] = ceilTo(start, 10);
      time = start + SERVICE;
      at = order;
    }
    latest = Math.max(latest, time + (day.matrix[at * (orders + 1)] as number));
  }
  const close = ceilTo(latest + 5, 30);
  // A promise for the end of the day promises nothing.
  const instance: DispatchInstance = {
    ...day,
    close,
    ready,
    due: due.map((time, node) => (node === 0 || time + SERVICE + 10 >= close ? close : time)),
  };
  const bound = search(instance, hidden, rng, tuning.rounds);
  return { instance, hidden, free: short.drive, bound: bound.drive };
}

// ---------------------------------------------------------------------------------------------------------
// The judgement

/**
 * One try of a sensible person. One courier after the other gets about their share of the orders: the next is one that
 * is near, with an eye on the deadlines and without much waiting. An order that would come too late as the last stop slips
 * in where it still fits, as it does on the board, and what is left over goes to whoever can take it.
 */
export function sensibleTry(instance: DispatchInstance, rng: Rng): Found {
  const { orders, couriers, matrix, ready, due, load, service, open, close, capacity } = instance;
  const size = orders + 1;
  let tours = Array.from({ length: couriers }, () => tourOf(instance, []));
  const left = new Set<number>(Array.from({ length: orders }, (_, i) => i + 1));
  // How much a minute of a deadline weighs against a minute of driving, in tenths.
  const care = rng.pick([0, 2, 3, 5, 8]);
  for (let courier = 0; courier < couriers; courier++) {
    const quota = courier === couriers - 1 ? orders : Math.ceil(orders / couriers) + rng.pick([-1, 0, 0, 1]);
    for (;;) {
      const tour = tours[courier] as Tour;
      const count = tour.stops.length;
      if (count >= quota) break;
      const at = count === 0 ? 0 : (tour.stops[count - 1] as number);
      const time = count === 0 ? open : (tour.start[count - 1] as number) + service;
      let pick = 0;
      let where = 0;
      let least = Infinity;
      for (const order of left) {
        if (tour.load + (load[order] as number) > capacity) continue;
        let leg = matrix[at * size + order] as number;
        let place = count;
        let start = Math.max(time + leg, ready[order] as number);
        if (start > (due[order] as number) || start + service + (matrix[order * size] as number) > close) {
          const slot = slotIn(instance, tour, order);
          if (slot === null) continue;
          place = slot.place;
          leg = slot.more >> 1;
          start = time + leg;
        }
        const spare = Math.max(0, Math.min(90, (due[order] as number) - time - leg));
        const effort = 10 * leg + 7 * (start - time - leg) + care * spare + rng.int(0, 60);
        if (effort < least) {
          least = effort;
          pick = order;
          where = place;
        }
      }
      if (pick === 0) break;
      tours[courier] = tourOf(instance, inserted(tour.stops, where, pick));
      left.delete(pick);
    }
  }
  for (const order of [...left]) {
    const next = withOrder(instance, tours, order);
    if (next === null) continue;
    tours = next;
    left.delete(order);
  }
  return { routes: tours.map((tour) => [...tour.stops]), drive: totalOf(tours), left: [...left] };
}

/** How many tries a draft is judged by. */
const TRIES = 40;
/** Keeping every promise must cost at least this many percent of driving, or the promises are decoration. */
export const MIN_BITE = 8;
/** At least this many percent of the tries must serve everybody, or the board is a wall ... */
const MIN_DONE = 40;
/** ... and at most this many percent of those may find the shortest plan at once, or it is a gift. */
const MAX_TIES = 8;
/** The middle one of the tries must drive at least this many percent too much: there is something to polish. */
const MIN_WASTE = 9;

/** What is wrong with a draft, in points; 0 for a board worth solving. */
function faults({ instance, free, bound }: Draft, rng: Rng): number {
  const bite = ((bound - free) * 100) / free;
  const points = Math.max(0, MIN_BITE - bite);
  if (points > 4) return points;
  const drives: number[] = [];
  for (let k = 0; k < TRIES; k++) {
    const { drive, left } = sensibleTry(instance, rng);
    if (left.length === 0) drives.push(drive);
  }
  drives.sort((a, b) => a - b);
  const done = (drives.length * 100) / TRIES;
  if (drives.length === 0) return points + MIN_DONE;
  const ties = (drives.filter((drive) => drive <= bound).length * 100) / drives.length;
  const waste = (((drives[drives.length >> 1] as number) - bound) * 100) / bound;
  return points + Math.max(0, MIN_DONE - done) / 4 + Math.max(0, ties - MAX_TIES) / 2 + Math.max(0, MIN_WASTE - waste);
}

/** The board of a seed: the first draft that is worth solving, or the best of so many. */
export function makeBoard(seed: string, shape: Shape, tuning: Tuning = defaultTuning): DispatchInstance {
  let best: Draft | null = null;
  let least = Infinity;
  for (let attempt = 0; attempt < DRAFTS; attempt++) {
    const rng = createRng(`${seed}#${attempt}`);
    const made = draft(rng, shape, tuning);
    if (made === null) continue;
    const points = faults(made, rng);
    if (points < least) {
      best = made;
      least = points;
    }
    if (points === 0) break;
  }
  if (best === null) throw new Error(`No layout for ${shape.orders} orders ${shape.spacing} apart.`);
  return best.instance;
}
