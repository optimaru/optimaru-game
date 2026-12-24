// Whole Works, a plan in figures: what a WorksSolution costs in its WorksProblem (src/lib/engine/types.ts), who pays for what,
// how long everybody works, and the score the engine module gives it. week.ts keeps the books of the game's own week;
// this file reads any problem the module does, of either kind, so whoever poses one can check the engine's number
// and show where it comes from. It is written from the definition of the problem, not from the module.
import type { EngineScore, WorksOrder, WorksProblem, WorksSolution } from '@/lib/engine/types';

/** The two days of an order. */
export interface OrderDays {
  make: number;
  ship: number;
}

/** The minutes of a day on the line, or of a trip. */
export interface Shift {
  minutes: number;
  /** Those above the regular ones. */
  overtime: number;
  /** Those beyond the longest overtime there may be. */
  beyond: number;
}

export interface Trip extends Shift {
  region: number;
  day: number;
}

export interface PlanBooks {
  /** What the runs cost, and the trips. */
  runs: number;
  trips: number;
  /** The served orders' own prices for their days. */
  orders: number;
  /** The price of the orders that are left out. */
  leftOut: number;
  /** What the overtime costs on the line, and on the road. */
  lineOvertime: number;
  truckOvertime: number;
  /** All of the above. */
  total: number;
  /** Per order: its two days, or null when it has no way or is left out. */
  days: readonly (OrderDays | null)[];
  /** Per day: the line's minutes. Zeros when the problem has no `time`. */
  line: readonly Shift[];
  /** The trips, region by region, with their minutes. */
  road: readonly Trip[];
  /** Per day: the runs, and the trips, above what the day has room for. */
  runsOver: readonly number[];
  tripsOver: readonly number[];
  /** Orders without a way, or left out though they have to be served. */
  missing: number;
  /** The score as the engine module states it. */
  score: EngineScore;
}

/** The cheapest pair of a run and a trip that are switched on. Of equally cheap ones the latest run, then the latest trip. */
function cheapestDays(order: WorksOrder, days: number, runs: number[], trips: number[]): OrderDays | null {
  let best: OrderDays | null = null;
  let least = Infinity;
  for (let make = days - 1; make >= 0; make--) {
    for (let ship = days - 1; ship >= 0; ship--) {
      const cost = order.cost[make * days + ship] as number;
      if (runs[order.colour * days + make] !== 1 || trips[order.region * days + ship] !== 1) continue;
      if (cost < 0 || cost >= least) continue;
      best = { make, ship };
      least = cost;
    }
  }
  return best;
}

function shift(minutes: number, regular: number, longest: number): Shift {
  const overtime = Math.max(0, minutes - regular);
  return { minutes, overtime, beyond: Math.max(0, overtime - longest) };
}

const sum = (numbers: readonly number[]): number => numbers.reduce((total, number) => total + number, 0);

/** The books of a plan. With kind 'orders' the calendars are read off the orders, not off the solution. */
export function bookPlan(problem: WorksProblem, solution: WorksSolution): PlanBooks {
  const { days, colours, regions, orders, time } = problem;
  const planned = problem.kind === 'orders';
  const runs = planned ? new Array<number>(colours * days).fill(0) : [...solution.runs];
  const trips = planned ? new Array<number>(regions * days).fill(0) : [...solution.trips];
  const chosen = orders.map((order, i): OrderDays | null => {
    if (!planned) return cheapestDays(order, days, runs, trips);
    const [make, ship] = [solution.make[i] as number, solution.ship[i] as number];
    // Left out, or on a pair of days that cannot be (which the module refuses).
    if (make < 0 || ship < 0 || (order.cost[make * days + ship] as number) < 0) return null;
    runs[order.colour * days + make] = 1;
    trips[order.region * days + ship] = 1;
    return { make, ship };
  });

  const priceOf = (calendar: number[], price: ArrayLike<number>): number =>
    sum(calendar.map((on, i) => on * (price[Math.floor(i / days)] as number)));
  const above = (calendar: number[], room: ArrayLike<number>): number[] =>
    Array.from({ length: days }, (_, day) =>
      Math.max(0, sum(calendar.filter((_on, i) => i % days === day)) - (room[day] as number))
    );

  let served = 0;
  let leftOut = 0;
  let missing = 0;
  orders.forEach((order, i) => {
    const way = chosen[i];
    if (way) served += order.cost[way.make * days + way.ship] as number;
    else if (order.leftOutCost === undefined) missing += 1;
    else leftOut += order.leftOutCost;
  });

  // The line's clock runs through all the runs of a day; every trip has a clock of its own.
  const line = Array.from({ length: days }, (_, day): Shift => {
    if (!time) return shift(0, 0, 0);
    let minutes = 0;
    for (let colour = 0; colour < colours; colour++) {
      if (runs[colour * days + day] === 1) minutes += time.runMinutes[colour] as number;
    }
    orders.forEach((order, i) => (minutes += chosen[i]?.make === day ? (order.makeMinutes ?? 0) : 0));
    return shift(minutes, time.lineMinutes[day] as number, time.lineOvertimeMax);
  });
  const road: Trip[] = [];
  trips.forEach((on, i) => {
    if (on !== 1) return;
    const [region, day] = [Math.floor(i / days), i % days];
    if (!time) {
      road.push({ region, day, ...shift(0, 0, 0) });
      return;
    }
    let minutes = time.tripMinutes[region] as number;
    orders.forEach((order, k) => {
      if (order.region === region && chosen[k]?.ship === day) minutes += order.dropMinutes ?? 0;
    });
    road.push({ region, day, ...shift(minutes, time.truckMinutes[day] as number, time.truckOvertimeMax) });
  });

  const books = {
    runs: priceOf(runs, problem.runCost),
    trips: priceOf(trips, problem.tripCost),
    orders: served,
    leftOut,
    lineOvertime: (time?.lineOvertimeCost ?? 0) * sum(line.map((day) => day.overtime)),
    truckOvertime: (time?.truckOvertimeCost ?? 0) * sum(road.map((trip) => trip.overtime)),
  };
  const total = sum(Object.values(books));
  const runsOver = above(runs, problem.runsPerDay);
  const tripsOver = above(trips, problem.tripsPerDay);
  const over = sum([...runsOver, ...tripsOver, ...line.map((day) => day.beyond), ...road.map((trip) => trip.beyond)]);
  return {
    ...books,
    total,
    days: chosen,
    line,
    road,
    runsOver,
    tripsOver,
    missing,
    // 0 - x, as a negated zero would be another number than the engine's.
    score: { hard: 0 - over, medium: 0 - missing, soft: 0 - total },
  };
}
