// A day of deliveries: the puzzle, a plan for it, and the clock arithmetic between the two. Everything the
// board shows, the generator filters by and `evaluate` scores is worked out here, in whole minutes, the way a
// person would do it: leave the depot when it opens, drive, wait when you are early, spend the service time at
// the door, drive on, be back before the depot closes.
import type { Point } from '@/lib/geometry';
import { distanceToSegment2 } from '@/lib/geometry';

/** The map, in field units: a little wider than high, so that the couriers' days fit under it. */
export const FIELD = { width: 1000, height: 800 } as const;
/** How far a courier drives in a minute, in field units: the map is an hour across. */
export const UNITS_PER_MINUTE = 16;

export interface DispatchInstance {
  /** How many orders there are: 1..orders. Node 0 is the depot. */
  orders: number;
  couriers: number;
  /** How many parcels a courier has room for. */
  capacity: number;
  /** Minutes after midnight: when the couriers leave the depot, and when they have to be back. */
  open: number;
  close: number;
  /** Minutes a courier spends at every door. */
  service: number;
  /** Per node, in field units (see FIELD), y down. */
  points: readonly Point[];
  /** Per node: parcels; load[0] is 0. */
  load: readonly number[];
  /**
   * Per node: the promise, in minutes after midnight. A delivery may not begin before `ready` (an early courier
   * waits) nor after `due`. An order with no promise has the whole day, open to close; so has the depot.
   */
  ready: readonly number[];
  due: readonly number[];
  /** Row-major (orders + 1) x (orders + 1): whole minutes from node to node, the same both ways. */
  matrix: readonly number[];
}

/** One route per courier: orders in the sequence they are delivered. An order that is in no route waits at the depot. */
export interface DispatchAnswer {
  routes: readonly (readonly number[])[];
}

/** The drive between two nodes, in minutes. */
export function drive(instance: DispatchInstance, from: number, to: number): number {
  return instance.matrix[from * (instance.orders + 1) + to] as number;
}

export type PromiseKind = 'none' | 'by' | 'from' | 'between';

/** What the customer was promised: nothing, "by 10:40", "from 11:00" or "10:30 to 11:00". */
export function promiseOf(instance: DispatchInstance, order: number): PromiseKind {
  const early = (instance.ready[order] as number) > instance.open;
  const late = (instance.due[order] as number) < instance.close;
  return early ? (late ? 'between' : 'from') : late ? 'by' : 'none';
}

/** What happens at one door. */
export interface Visit {
  order: number;
  /** Minutes after midnight: at the door, the delivery begins, the courier drives on. */
  arrive: number;
  start: number;
  leave: number;
  /** Minutes the delivery begins after its promise; 0 when it is on time. */
  late: number;
}

/** A courier's day. */
export interface Round {
  visits: Visit[];
  /** Minutes behind the wheel, the way back included. */
  drive: number;
  /** Parcels on board when leaving the depot, and how many of them there is no room for. */
  load: number;
  over: number;
  /** When the courier is back at the depot, and how many minutes after it closed. */
  back: number;
  overtime: number;
}

/** Works out a courier's day from the sequence of orders. */
export function roundOf(instance: DispatchInstance, route: readonly number[]): Round {
  const round: Round = { visits: [], drive: 0, load: 0, over: 0, back: instance.open, overtime: 0 };
  let at = 0;
  let time = instance.open;
  for (const order of route) {
    const leg = drive(instance, at, order);
    const arrive = time + leg;
    const start = Math.max(arrive, instance.ready[order] as number);
    time = start + instance.service;
    round.visits.push({
      order,
      arrive,
      start,
      leave: time,
      late: Math.max(0, start - (instance.due[order] as number)),
    });
    round.drive += leg;
    round.load += instance.load[order] as number;
    at = order;
  }
  const home = drive(instance, at, 0);
  round.drive += home;
  round.back = time + home;
  round.over = Math.max(0, round.load - instance.capacity);
  round.overtime = Math.max(0, round.back - instance.close);
  return round;
}

/** Nothing is late, too much or too long. */
export function isSound(round: Round): boolean {
  return trouble(round) === 0;
}

/**
 * How badly a round breaks its rules, in minutes: 0 for a sound one. A parcel without room counts like an hour, so
 * a place that only comes a little late is preferred to one with no room at all.
 */
function trouble(round: Round): number {
  return round.over * 60 + round.overtime + round.visits.reduce((sum, visit) => sum + visit.late, 0);
}

/**
 * The orders of a plan by the clock, all couriers together: in the sequence in which the deliveries begin, and by courier
 * where two begin in the same minute.
 */
export function byTheClock(instance: DispatchInstance, plan: DispatchAnswer): number[] {
  return plan.routes
    .flatMap((route) => roundOf(instance, route).visits)
    .sort((a, b) => a.start - b.start)
    .map((visit) => visit.order);
}

/**
 * The plan as far as its first k deliveries go; the other orders wait at the depot again. A courier makes one delivery after
 * the other, so what is left of a route is its beginning, at the same times as before.
 */
export function firstOf(instance: DispatchInstance, plan: DispatchAnswer, k: number): DispatchAnswer {
  const stay = new Set(byTheClock(instance, plan).slice(0, k));
  return { routes: plan.routes.map((route) => route.filter((order) => stay.has(order))) };
}

// ---------------------------------------------------------------------------------------------------------
// The moves

/** Which courier has the order, or -1 when nobody has. */
export function courierOf(plan: DispatchAnswer, order: number): number {
  return plan.routes.findIndex((route) => route.includes(order));
}

/** The plan without the order: it waits at the depot again. */
export function without(plan: DispatchAnswer, order: number): DispatchAnswer {
  return { routes: plan.routes.map((route) => (route.includes(order) ? route.filter((o) => o !== order) : route)) };
}

/** The order at a place of a courier's route (0 is first), taken from wherever it was. */
export function placeAt(plan: DispatchAnswer, order: number, courier: number, place: number): DispatchAnswer {
  const rest = without(plan, order);
  return {
    routes: rest.routes.map((route, k) =>
      k === courier ? [...route.slice(0, place), order, ...route.slice(place)] : route
    ),
  };
}

export interface Placement {
  courier: number;
  /** The place in the route without the order. */
  place: number;
  /** What the courier's round is with the order in it. */
  round: Round;
  /** How much worse the round breaks its rules with the order in it, in minutes; 0 when the order fits. */
  harm: number;
}

/** The best of some places of one courier's route: one that breaks no promise if there is one, then the least driving. */
function bestOf(
  instance: DispatchInstance,
  route: readonly number[],
  order: number,
  courier: number,
  places: Iterable<number>
): Placement {
  const before = trouble(roundOf(instance, route));
  let best: Placement | null = null;
  for (const place of places) {
    const round = roundOf(instance, [...route.slice(0, place), order, ...route.slice(place)]);
    const harm = Math.max(0, trouble(round) - before);
    if (best === null || harm < best.harm || (harm === best.harm && round.drive < best.round.drive)) {
      best = { courier, place, round, harm };
    }
  }
  return best as Placement;
}

/** Where the order fits best into a courier's route. */
export function bestPlace(instance: DispatchInstance, plan: DispatchAnswer, order: number, courier: number): Placement {
  const route = without(plan, order).routes[courier] as readonly number[];
  return bestOf(instance, route, order, courier, Array(route.length + 1).keys());
}

/**
 * Where a courier takes an order they are simply given: as their next stop, or, when that would be too late, wherever in
 * the route it still fits. When it fits nowhere it is the next stop after all, and the board shows what that breaks.
 */
export function nextPlace(instance: DispatchInstance, plan: DispatchAnswer, order: number, courier: number): Placement {
  const route = without(plan, order).routes[courier] as readonly number[];
  const last = bestOf(instance, route, order, courier, [route.length]);
  if (last.harm === 0) return last;
  const best = bestPlace(instance, plan, order, courier);
  return best.harm === 0 ? best : last;
}

/** Next to another order of a route, before it or after it, whichever is better; null when the other is in no route. */
export function besidePlace(
  instance: DispatchInstance,
  plan: DispatchAnswer,
  order: number,
  target: number
): Placement | null {
  const rest = without(plan, order);
  const courier = courierOf(rest, target);
  if (courier < 0) return null;
  const route = rest.routes[courier] as readonly number[];
  const index = route.indexOf(target);
  return bestOf(instance, route, order, courier, [index, index + 1]);
}

/** In the leg nearest to a point of the map; null while nobody drives anywhere. */
export function placeNear(
  instance: DispatchInstance,
  plan: DispatchAnswer,
  order: number,
  point: Point
): Placement | null {
  const rest = without(plan, order);
  let nearest = Infinity;
  let found: { courier: number; place: number } | null = null;
  rest.routes.forEach((route, courier) => {
    if (route.length === 0) return;
    const path = [0, ...route, 0];
    for (let place = 0; place <= route.length; place++) {
      const from = instance.points[path[place] as number] as Point;
      const to = instance.points[path[place + 1] as number] as Point;
      const distance = distanceToSegment2(point, from, to);
      if (distance < nearest) {
        nearest = distance;
        found = { courier, place };
      }
    }
  });
  if (found === null) return null;
  const { courier, place } = found as { courier: number; place: number };
  return bestOf(instance, rest.routes[courier] as readonly number[], order, courier, [place]);
}

/** The minutes everybody together is behind the wheel. */
export function driving(instance: DispatchInstance, plan: DispatchAnswer): number {
  return plan.routes.reduce((sum, route) => sum + roundOf(instance, route).drive, 0);
}
