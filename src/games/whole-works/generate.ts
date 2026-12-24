// Whole Works, the boards: the company of a seed, and what makes it worth a player's time.
//
// A company is drawn, measured and drawn again until three things hold. A department that plans for itself, as
// well as anybody could, ends clearly behind the best week but not absurdly so, whichever department goes first;
// and so does the week that comes to mind first. The measures are exact (exact.ts), so the promise holds for every
// board that passes: of the companies as they are drawn 13 in 100 with three colours, 9 with four and 8 with five. On
// the others the departments lose less (with four colours production first 7 % and delivery first 4 % in the median), or
// the trucks' favourite days are ones the line cannot serve at all.
import { createRng } from '@/lib/rng';
import type { Rng } from '@/lib/rng';
import { ExactSolver } from './exact';
import type { Order, WholeWorksAnswer, WholeWorksInstance } from './week';
import { bookWeek, orderCost } from './week';

/** What a company is drawn from. */
export interface CompanyPlan {
  colours: number;
  regions: number;
  /** How many orders; at most one for a colour and a region. */
  orders: number;
  /** An order is 1..maxBoxes boxes. */
  maxBoxes: number;
  runsPerDay: number;
  tripsPerDay: number;
  runCost: number;
  /** Lowest and highest cost of a trip. */
  tripCost: readonly [number, number];
  /** How far behind the best week each department's week may end, in percent of the best; both ends included. */
  departmentLoss: readonly [number, number];
  /** The same for the obvious week. */
  obviousLoss: readonly [number, number];
}

/** Monday to Friday. */
export const DAYS = 5;
/** A night in store and a day too late, per box. */
export const STOCK_COST = 1;
export const LATE_COST = 3;

/** How many companies a seed may try, and how often each may be drawn again until its due days work out. */
const TRIES = 200;
const REDRAWS = 1000;

/** How much more than `best` a week costs, in percent of `best`. */
export function lossPercent(total: number, best: number): number {
  return ((total - best) * 100) / best;
}

function within(total: number, best: number, [low, high]: readonly [number, number]): boolean {
  const loss = (total - best) * 100;
  return loss >= low * best && loss <= high * best;
}

/** The orders of a company, or null when the draw did not work out. */
function drawOrders(rng: Rng, { colours, regions, orders: count, maxBoxes }: CompanyPlan): Order[] | null {
  const pairs = rng.shuffle(Array.from({ length: colours * regions }, (_, i) => i)).slice(0, count);
  const orders: Order[] = [];
  for (const pair of pairs) {
    const colour = Math.floor(pair / regions);
    const region = pair % regions;
    const boxes = rng.int(1, maxBoxes);
    const kin = orders.filter((order) => order.colour === colour || order.region === region);
    const free = Array.from({ length: DAYS }, (_, day) => day).filter((day) => kin.every(({ due }) => due !== day));
    if (free.length === 0) return null;
    orders.push({ colour, region, boxes, due: rng.pick(free) });
  }
  const sizes = (of: 'colour' | 'region', rows: number): number[] =>
    Array.from({ length: rows }, (_, row) => orders.filter((order) => order[of] === row).length);
  // A row with a single order has nothing to weigh up.
  if ([...sizes('colour', colours), ...sizes('region', regions)].some((size) => size < 2)) return null;
  return orders.sort((a, b) => a.due - b.due || a.colour - b.colour || a.region - b.region);
}

/**
 * One company. Every order has a colour and a region that no other order shares, and the orders of a colour are due
 * on different days, as are those of a region: no single run or trip suits all orders of its row.
 */
export function drawCompany(rng: Rng, plan: CompanyPlan): WholeWorksInstance {
  let orders: Order[] | null = null;
  for (let redraw = 0; redraw < REDRAWS && !orders; redraw++) orders = drawOrders(rng, plan);
  // Every size of the game works out within a few redraws.
  if (!orders) throw new RangeError('No orders can be drawn for a company of this shape.');
  const { colours, regions, runsPerDay, tripsPerDay, runCost } = plan;
  const tripCost = Array.from({ length: regions }, () => rng.int(plan.tripCost[0], plan.tripCost[1]));
  return {
    days: DAYS,
    colours,
    regions,
    runsPerDay,
    tripsPerDay,
    runCost,
    tripCost,
    stockCost: STOCK_COST,
    lateCost: LATE_COST,
    orders,
  };
}

/**
 * The week that comes to mind first: every colour runs once, on the day its first order is due (or the nearest day
 * before that with room on the line), and every region gets one truck, on the day that suits its orders best.
 */
export function obviousWeek(instance: WholeWorksInstance): WholeWorksAnswer {
  const { days, colours, regions, orders } = instance;
  const runs = new Array<number>(colours * days).fill(0);
  const trips = new Array<number>(regions * days).fill(0);
  const boxesOf = (of: 'colour' | 'region', row: number): number =>
    orders.reduce((sum, order) => sum + (order[of] === row ? order.boxes : 0), 0);
  const firstDue = (colour: number): number =>
    orders.reduce((day, order) => (order.colour === colour ? Math.min(day, order.due) : day), days - 1);

  const busy = new Array<number>(days).fill(0);
  const byDue = Array.from({ length: colours }, (_, colour) => colour).sort(
    (a, b) => firstDue(a) - firstDue(b) || boxesOf('colour', b) - boxesOf('colour', a) || a - b
  );
  const dayOf = new Array<number>(colours).fill(-1);
  for (const colour of byDue) {
    const wanted = firstDue(colour);
    const choices = [...Array(days).keys()].sort((a, b) => {
      // Days before the wanted one, nearest first; then the days after it.
      const rank = (day: number): number => (day <= wanted ? wanted - day : days + day);
      return rank(a) - rank(b);
    });
    const day = choices.find((choice) => busy[choice]! < instance.runsPerDay);
    if (day === undefined) continue;
    busy[day]! += 1;
    dayOf[colour] = day;
    runs[colour * days + day] = 1;
  }

  const away = new Array<number>(days).fill(0);
  const byBoxes = Array.from({ length: regions }, (_, region) => region).sort(
    (a, b) => boxesOf('region', b) - boxesOf('region', a) || a - b
  );
  for (const region of byBoxes) {
    let best = -1;
    let least = Infinity;
    for (let day = 0; day < days; day++) {
      if (away[day]! >= instance.tripsPerDay) continue;
      let cost = 0;
      for (const order of orders) {
        if (order.region !== region) continue;
        const made = dayOf[order.colour]!;
        // An order the truck would miss weighs more than any delay.
        cost += (made < 0 ? null : orderCost(instance, order, made, day)) ?? 10_000;
      }
      if (cost < least) {
        least = cost;
        best = day;
      }
    }
    if (best < 0) continue;
    away[best]! += 1;
    trips[region * days + best] = 1;
  }
  return { runs, trips };
}

/** How a company measures up. All weeks are exact but the obvious one. */
export interface Measures {
  best: number;
  production: number;
  delivery: number;
  obvious: number;
}

/** The highest cost of a week that leaves `total` at least `percent` percent behind it. */
function enoughBelow(total: number, percent: number): number {
  return Math.floor((total * 100) / (100 + percent));
}

/** The measures of a company that is worth playing, or null for one that is not. */
export function measureIfWorthPlaying(instance: WholeWorksInstance, plan: CompanyPlan): Measures | null {
  const { departmentLoss, obviousLoss } = plan;
  // The cheap measures first. The best week takes the longest, but it need not be found when it is not cheap
  // enough: the search is only asked for one that leaves all three weeks far enough behind.
  const obvious = bookWeek(instance, obviousWeek(instance));
  if (obvious.missing > 0) return null;
  const solver = new ExactSolver(instance);
  const production = solver.departments('production');
  const delivery = production && solver.departments('delivery');
  if (!production || !delivery) return null;
  const cheapEnough = Math.min(
    enoughBelow(production.total, departmentLoss[0]),
    enoughBelow(delivery.total, departmentLoss[0]),
    enoughBelow(obvious.total, obviousLoss[0])
  );
  const best = solver.best(cheapEnough + 1);
  if (!best) return null;
  if (!within(production.total, best.total, departmentLoss)) return null;
  if (!within(delivery.total, best.total, departmentLoss)) return null;
  if (!within(obvious.total, best.total, obviousLoss)) return null;
  return { best: best.total, production: production.total, delivery: delivery.total, obvious: obvious.total };
}

/** The company of a seed: the first one drawn that is worth playing. */
export function generateCompany(seed: string, plan: CompanyPlan): WholeWorksInstance {
  const draw = (attempt: number): WholeWorksInstance => drawCompany(createRng(`${seed}#${attempt}`), plan);
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const instance = draw(attempt);
    if (measureIfWorthPlaying(instance, plan)) return instance;
  }
  // Not seen in thousands of seeds (the tests look at hundreds): the first company, whatever it is worth.
  return draw(0);
}
