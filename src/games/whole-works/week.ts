// Whole Works, the week: what the company is, what two calendars cost it, and which way every order takes.
// Plain integer arithmetic, no React and no engine: the board, the generator, the exact method (exact.ts) and the
// simulation of five weeks all stand on this file.
//
// The company is a paint works. One line makes the paint, a colour at a time: a RUN is one colour on one day and
// costs a cleaning. Trucks bring it to the customers: a TRIP is one region on one day and costs the same full or
// empty. An ORDER is so many boxes of one colour for one region, due on one day.
//
// The one rule by which the orders move: each order takes the cheapest pair of a run and a later or same-day trip.
// A box costs `stockCost` for every night between its run and its due day, and `lateCost` for every day it arrives
// after its due day. (Why the night counts wherever the paint waits: the customer pays on the due day, so until
// then what was made early is the works' own money.) No order looks at another, so a switch in a calendar moves the
// orders of its own row and nothing else.

export interface Order {
  /** 0..colours - 1. */
  colour: number;
  /** 0..regions - 1. */
  region: number;
  /** How many boxes: a positive integer. */
  boxes: number;
  /** The day the customer wants them, 0..days - 1. */
  due: number;
}

export interface WholeWorksInstance {
  /** Days in the week; day 0 is Monday. */
  days: number;
  colours: number;
  regions: number;
  /** How many runs the line has time for on one day, and how many trips the trucks. */
  runsPerDay: number;
  tripsPerDay: number;
  /** What a run costs, whatever the colour and however little is made. */
  runCost: number;
  /** What a trip costs, by region. */
  tripCost: readonly number[];
  /** What a box costs for every night it was made before its due day. */
  stockCost: number;
  /** What a box costs for every day it arrives after its due day. */
  lateCost: number;
  /** By due day, then colour, then region. */
  orders: readonly Order[];
}

/** The two calendars: the player's only decisions. */
export interface WholeWorksAnswer {
  /** Row-major colours x days: runs[colour * days + day] is 1 when the colour is made on that day, else 0. */
  runs: readonly number[];
  /** Row-major regions x days: trips[region * days + day] is 1 when a truck goes there on that day, else 0. */
  trips: readonly number[];
}

/** The way an order takes through the week. */
export interface Way {
  /** The day it is made. */
  run: number;
  /** The day it is driven out, which is the day it arrives. Never before `run`. */
  trip: number;
  /** Nights between its run and its due day; 0 when it is made on the due day or later. */
  nights: number;
  /** Days it arrives after its due day; 0 when it is there in time. */
  daysLate: number;
  /** What the nights and the days late cost, all its boxes together. */
  stock: number;
  late: number;
}

/** What a week costs, department by department. */
export interface WeekBooks {
  /** The line: every run that is switched on, needed or not. */
  runs: number;
  /** The road: every trip that is switched on, needed or not. */
  trips: number;
  /** The store: the nights of the orders that have a way. */
  stock: number;
  /** The customers: the days late of the orders that have a way. */
  late: number;
  /** runs + trips + stock + late: the number of the game. */
  total: number;
  /** Per order, in the order of `instance.orders`: its way, or null when the calendars give it none. */
  ways: readonly (Way | null)[];
  /** How many orders have no way. */
  missing: number;
  /** Per day: how many runs, and how many trips, are above what the day has room for. */
  runsOver: readonly number[];
  tripsOver: readonly number[];
}

/** An answer with nothing switched on. */
export function emptyWeek(instance: WholeWorksInstance): WholeWorksAnswer {
  return {
    runs: new Array<number>(instance.colours * instance.days).fill(0),
    trips: new Array<number>(instance.regions * instance.days).fill(0),
  };
}

/** What the nights and the days late cost one box that is made on day `run` and arrives on day `trip`. */
function boxCost(instance: WholeWorksInstance, due: number, run: number, trip: number): number {
  return instance.stockCost * Math.max(0, due - run) + instance.lateCost * Math.max(0, trip - due);
}

/** What an order costs when it is made on day `run` and driven out on day `trip`; null when the truck leaves first. */
export function orderCost(instance: WholeWorksInstance, order: Order, run: number, trip: number): number | null {
  return run <= trip ? order.boxes * boxCost(instance, order.due, run, trip) : null;
}

/**
 * The way an order takes in two given calendars: the cheapest pair of a run of its colour and a later or same-day
 * trip to its region. Of equally cheap pairs it takes the one that is least late, then the latest run, then the
 * latest trip. Null when there is no such pair.
 */
export function wayOf(instance: WholeWorksInstance, answer: WholeWorksAnswer, order: Order): Way | null {
  const { days } = instance;
  let best: Way | null = null;
  let bestCost = Infinity;
  for (let run = days - 1; run >= 0; run--) {
    if (answer.runs[order.colour * days + run] !== 1) continue;
    for (let trip = days - 1; trip >= run; trip--) {
      if (answer.trips[order.region * days + trip] !== 1) continue;
      const cost = boxCost(instance, order.due, run, trip);
      const daysLate = Math.max(0, trip - order.due);
      if (cost > bestCost || (cost === bestCost && best !== null && daysLate >= best.daysLate)) continue;
      const nights = Math.max(0, order.due - run);
      best = {
        run,
        trip,
        nights,
        daysLate,
        stock: order.boxes * instance.stockCost * nights,
        late: order.boxes * instance.lateCost * daysLate,
      };
      bestCost = cost;
    }
  }
  return best;
}

function above(calendar: readonly number[], rows: number, days: number, limit: number): number[] {
  return Array.from({ length: days }, (_, day) => {
    let used = 0;
    for (let row = 0; row < rows; row++) used += calendar[row * days + day] as number;
    return Math.max(0, used - limit);
  });
}

/** The books of a week, finished or not. */
export function bookWeek(instance: WholeWorksInstance, answer: WholeWorksAnswer): WeekBooks {
  const { days } = instance;
  let runs = 0;
  for (const on of answer.runs) runs += on * instance.runCost;
  let trips = 0;
  answer.trips.forEach((on, i) => {
    trips += on * (instance.tripCost[Math.floor(i / days)] as number);
  });
  const ways = instance.orders.map((order) => wayOf(instance, answer, order));
  let stock = 0;
  let late = 0;
  let missing = 0;
  for (const way of ways) {
    if (way === null) {
      missing += 1;
    } else {
      stock += way.stock;
      late += way.late;
    }
  }
  return {
    runs,
    trips,
    stock,
    late,
    total: runs + trips + stock + late,
    ways,
    missing,
    runsOver: above(answer.runs, instance.colours, days, instance.runsPerDay),
    tripsOver: above(answer.trips, instance.regions, days, instance.tripsPerDay),
  };
}

/** The answer with one switch turned over: the run of a colour, or the trip to a region, on a day. */
export function flip(
  instance: WholeWorksInstance,
  answer: WholeWorksAnswer,
  calendar: 'runs' | 'trips',
  row: number,
  day: number
): WholeWorksAnswer {
  const next = [...answer[calendar]];
  const at = row * instance.days + day;
  next[at] = next[at] === 1 ? 0 : 1;
  return { ...answer, [calendar]: next };
}

/** In how many switches two answers differ. */
export function switchesBetween(a: WholeWorksAnswer, b: WholeWorksAnswer): number {
  let count = 0;
  a.runs.forEach((on, i) => (count += on === b.runs[i] ? 0 : 1));
  a.trips.forEach((on, i) => (count += on === b.trips[i] ? 0 : 1));
  return count;
}
