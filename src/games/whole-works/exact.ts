// Whole Works, solved exactly: the cheapest week there is, how many weeks cost that little, and the weeks of two
// departments that plan one after the other. No engine: these are the numbers the engine is measured against, and
// the generator uses them to tell a board worth playing from a dull one.
//
// How it works. A row of a calendar is a set of days, written as a bit mask. For a colour's runs x and a region's
// trips y, what the orders between the two cost is one number in a table, because every order takes its cheapest
// way by itself. So with one calendar given, every row of the other can be chosen for itself, but for the daily
// limit. The search therefore branches over the rows of one calendar only, and solves the other exactly at every
// leaf. Rows not yet decided are bounded from below: each costs at least one switch, and towards each row of the
// other calendar the best that any of its masks could do, with an equal share of the cost of its further switches.
import type { WholeWorksAnswer, WholeWorksInstance } from './week';

/** More than any week of the game costs: "no way", per box. Sums of it stay far inside 32 bits. */
const NONE = 100_000;

const bits = (mask: number): number => {
  let count = 0;
  for (let rest = mask; rest > 0; rest &= rest - 1) count += 1;
  return count;
};

/**
 * What one box costs: table[due][runs * masks + trips], for all sets of days its colour runs and all sets of days
 * its region gets a truck. NONE where no truck leaves on or after a run. The same for every board with these prices.
 */
function boxTables(days: number, stockCost: number, lateCost: number): Int32Array[] {
  const masks = 1 << days;
  return Array.from({ length: days }, (_, due) => {
    const table = new Int32Array(masks * masks).fill(NONE);
    for (let run = 0; run < days; run++) {
      for (let trip = run; trip < days; trip++) {
        const cost = stockCost * Math.max(0, due - run) + lateCost * Math.max(0, trip - due);
        for (let x = 0; x < masks; x++) {
          if (!((x >> run) & 1)) continue;
          for (let y = 0; y < masks; y++) {
            if (((y >> trip) & 1) === 1 && cost < (table[x * masks + y] as number)) table[x * masks + y] = cost;
          }
        }
      }
    }
    return table;
  });
}

const knownTables = new Map<string, Int32Array[]>();

function tablesFor({ days, stockCost, lateCost }: WholeWorksInstance): Int32Array[] {
  const key = `${days}/${stockCost}/${lateCost}`;
  let tables = knownTables.get(key);
  if (!tables) {
    tables = boxTables(days, stockCost, lateCost);
    knownTables.set(key, tables);
  }
  return tables;
}

const knownSteps = new Map<string, Int32Array>();

/**
 * The use of the days as one number, the switches of every day as digits in base limit + 1:
 * steps[state * masks + mask] is the state after one more row with these days, or -1 when a day has no room left.
 */
function stepsFor(days: number, limit: number): Int32Array {
  const key = `${days}/${limit}`;
  const known = knownSteps.get(key);
  if (known) return known;
  const masks = 1 << days;
  const states = (limit + 1) ** days;
  const steps = new Int32Array(states * masks);
  for (let state = 0; state < states; state++) {
    for (let mask = 0; mask < masks; mask++) {
      let to = state;
      let rest = state;
      for (let day = 0, unit = 1; day < days; day++, unit *= limit + 1) {
        if ((mask >> day) & 1) to = to < 0 || rest % (limit + 1) === limit ? -1 : to + unit;
        rest = Math.floor(rest / (limit + 1));
      }
      steps[state * masks + mask] = to;
    }
  }
  knownSteps.set(key, steps);
  return steps;
}

/** One calendar as the search sees it. */
interface Side {
  rows: number;
  /** Switches a day has room for. */
  limit: number;
  /** What a switch costs, by row. */
  price: number[];
}

/** Which department decides first. */
export type First = 'production' | 'delivery';

/** A week as two lists of masks: masks[row] has bit d set when the row is switched on on day d. */
interface Masks {
  runs: number[];
  trips: number[];
}

export interface ExactWeek {
  total: number;
  answer: WholeWorksAnswer;
}

export interface DepartmentWeek extends ExactWeek {
  /** What the first department's plan costs by its own books: its switches, and the nights and late days it causes. */
  own: number;
  /** How many plans are equally good by those books. The week is the one that turns out best for the whole. */
  ties: number;
}

/** The exact method for one company. Building it costs a few tables; every question after that uses them. */
export class ExactSolver {
  /** Nodes of the last search, for measurements. */
  nodes = 0;
  readonly #instance: WholeWorksInstance;
  readonly #days: number;
  readonly #masks: number;
  readonly #line: Side;
  readonly #road: Side;
  /** #pair[colour * regions + region]: what the orders between the two cost, by runs * masks + trips; or null. */
  readonly #pair: (Int32Array | null)[];
  /** A mask's days as four-bit counters, and what makes a counter above the limit overflow into its top bit. */
  readonly #spread: Int32Array;
  readonly #bits: Int32Array;
  readonly #tops: number;
  /** Room for the table of #cheapest: what a use of the days costs, and by which step it was reached. */
  #value = new Int32Array(0);
  #from = new Int32Array(0);

  constructor(instance: WholeWorksInstance) {
    const { days, colours, regions } = instance;
    if (days > 6 || colours > 7 || regions > 7) {
      throw new RangeError('The exact method takes weeks of up to 6 days, 7 colours and 7 regions.');
    }
    this.#instance = instance;
    this.#days = days;
    this.#masks = 1 << days;
    const colourPrice = new Array<number>(colours).fill(instance.runCost);
    this.#line = { rows: colours, limit: Math.min(colours, instance.runsPerDay), price: colourPrice };
    this.#road = { rows: regions, limit: Math.min(regions, instance.tripsPerDay), price: [...instance.tripCost] };
    this.#bits = Int32Array.from({ length: this.#masks }, (_, mask) => bits(mask));
    this.#spread = Int32Array.from({ length: this.#masks }, (_, mask) => {
      let spread = 0;
      for (let day = 0; day < days; day++) spread += ((mask >> day) & 1) << (4 * day);
      return spread;
    });
    let tops = 0;
    for (let day = 0; day < days; day++) tops += 8 << (4 * day);
    this.#tops = tops;

    const box = tablesFor(instance);
    this.#pair = new Array<Int32Array | null>(colours * regions).fill(null);
    for (const order of instance.orders) {
      const at = order.colour * regions + order.region;
      const table = (this.#pair[at] ??= new Int32Array(this.#masks * this.#masks));
      const perBox = box[order.due] as Int32Array;
      for (let i = 0; i < table.length; i++) table[i]! += order.boxes * perBox[i]!;
    }
  }

  /**
   * The cheapest week that costs less than `below`, or null when there is none. With `kept` only the weeks count in
   * which every switch that is on there is on as well.
   */
  best(below = Infinity, kept?: WholeWorksAnswer): ExactWeek | null {
    let found: Masks | null = null;
    const total = this.#search(Math.min(below, NONE), false, (week) => (found = week), kept);
    return found === null ? null : { total, answer: this.#answer(found) };
  }

  /** Every week that costs exactly `total`, which must be the cost of the cheapest one. */
  all(total: number): WholeWorksAnswer[] {
    const weeks: WholeWorksAnswer[] = [];
    this.#search(total, true, (week) => weeks.push(this.#answer(week)));
    return weeks;
  }

  /**
   * The week of two departments that plan one after the other, each perfectly.
   *
   * The first plans its own calendar at the lowest cost by its own books: its switches, and for each order the
   * nights and late days that its own choice of days causes, as if the other calendar were free and had room
   * everywhere. Where several plans are equally good for it, it picks the one that turns out best for the whole
   * week. The second then has the first one's calendar before it, and plans its own at the lowest cost of all
   * that is left: its switches, the nights and the days late. Null when the second finds no week in which every
   * order has a way.
   */
  departments(first: First): DepartmentWeek | null {
    const lineFirst = first === 'production';
    const [own, other] = lineFirst ? [this.#line, this.#road] : [this.#road, this.#line];
    const costs = this.#alone(lineFirst);
    const plan = new Array<number>(own.rows).fill(0);
    const least = this.#cheapest(costs, own, NONE, plan);
    if (least >= NONE) return null;

    let total = NONE;
    let week: Masks | null = null;
    let ties = 0;
    const reply = new Array<number>(other.rows).fill(0);
    this.#every(costs, own, least, plan, () => {
      ties += 1;
      let spent = 0;
      plan.forEach((mask, row) => (spent += own.price[row]! * this.#bits[mask]!));
      const answered = spent + this.#cheapest(this.#given(lineFirst, plan), other, total - spent, reply);
      if (answered >= total) return;
      total = answered;
      week = lineFirst ? { runs: [...plan], trips: [...reply] } : { runs: [...reply], trips: [...plan] };
    });
    return week === null ? null : { total, answer: this.#answer(week), own: least, ties };
  }

  #answer({ runs, trips }: Masks): WholeWorksAnswer {
    const spell = (masks: number[]): number[] =>
      masks.flatMap((mask) => Array.from({ length: this.#days }, (_, day) => (mask >> day) & 1));
    return { runs: spell(runs), trips: spell(trips) };
  }

  /** A calendar as one mask per row; without one, a mask of no days for each of the `rows`. */
  #rowsOf(calendar: readonly number[] | undefined, rows: number): number[] {
    return Array.from({ length: rows }, (_, row) => {
      let mask = 0;
      for (let day = 0; day < this.#days; day++) mask |= (calendar?.[row * this.#days + day] ?? 0) << day;
      return mask;
    });
  }

  /** The table between row i of the first side and row j of the second; its index is i's mask, then j's, or turned. */
  #between(lineFirst: boolean, i: number, j: number): Int32Array | null {
    return this.#pair[lineFirst ? i * this.#road.rows + j : j * this.#road.rows + i] as Int32Array | null;
  }

  /** The first department's own books: row by row, what each set of days costs it. */
  #alone(lineFirst: boolean): Int32Array {
    const side = lineFirst ? this.#line : this.#road;
    const masks = this.#masks;
    const costs = new Int32Array(side.rows * masks);
    const box = tablesFor(this.#instance);
    for (let row = 0; row < side.rows; row++) {
      for (let mask = 0; mask < masks; mask++) costs[row * masks + mask] = side.price[row]! * this.#bits[mask]!;
    }
    for (const order of this.#instance.orders) {
      const at = (lineFirst ? order.colour : order.region) * masks;
      const perBox = box[order.due] as Int32Array;
      for (let mask = 0; mask < masks; mask++) {
        // The other calendar with every day switched on.
        const free = lineFirst ? mask * masks + masks - 1 : (masks - 1) * masks + mask;
        costs[at + mask]! += order.boxes * perBox[free]!;
      }
    }
    return costs;
  }

  /** The second department's costs, row by row, once the first one's rows are given. */
  #given(lineFirst: boolean, plan: readonly number[]): Int32Array {
    const side = lineFirst ? this.#road : this.#line;
    const masks = this.#masks;
    const costs = new Int32Array(side.rows * masks);
    for (let row = 0; row < side.rows; row++) {
      for (let mask = 0; mask < masks; mask++) costs[row * masks + mask] = side.price[row]! * this.#bits[mask]!;
      plan.forEach((given, i) => {
        const table = this.#between(lineFirst, i, row);
        if (!table) return;
        for (let mask = 0; mask < masks; mask++) {
          costs[row * masks + mask]! += table[lineFirst ? given * masks + mask : mask * masks + given]!;
        }
      });
    }
    return costs;
  }

  /** The least that rows i, i + 1, ... can cost when the daily limit is forgotten: rest[i]. */
  #rest(costs: Int32Array, rows: number): number[] {
    const rest = new Array<number>(rows + 1).fill(0);
    for (let row = rows - 1; row >= 0; row--) {
      let least = NONE * 64;
      for (let mask = 0; mask < this.#masks; mask++) least = Math.min(least, costs[row * this.#masks + mask]!);
      rest[row] = rest[row + 1]! + least;
    }
    return rest;
  }

  /**
   * One calendar at the lowest cost when every set of days of every row has a price of its own: only the daily
   * limit ties the rows together. Writes the masks to `plan` and answers the cost, or `below` when nothing is
   * cheaper than that. When the rows' cheapest choices do not fit side by side, row after row is added to a table of
   * the cheapest way to every use of the days.
   */
  #cheapest(costs: Int32Array, side: Side, below: number, plan: number[]): number {
    const { rows, limit } = side;
    const masks = this.#masks;
    const rest = this.#rest(costs, rows);
    if (rest[0]! >= below) return below;
    const room = this.#room(limit);
    const pick: number[] = [];
    let used = 0;
    let fits = true;
    for (let row = 0; row < rows; row++) {
      let mask = 0;
      while (costs[row * masks + mask]! !== rest[row]! - rest[row + 1]!) mask += 1;
      pick.push(mask);
      used += this.#spread[mask]!;
      fits &&= ((used + room) & this.#tops) === 0;
      if (!fits) break;
    }
    if (fits) {
      pick.forEach((mask, row) => (plan[row] = mask));
      return rest[0]!;
    }

    const steps = stepsFor(this.#days, limit);
    const states = steps.length / masks;
    if (this.#value.length < (rows + 1) * states) {
      this.#value = new Int32Array((rows + 1) * states);
      this.#from = new Int32Array((rows + 1) * states);
    }
    const value = this.#value;
    const from = this.#from;
    value.fill(NONE * 64, 0, (rows + 1) * states);
    value[0] = 0;
    // A row's choices that cost too much more than its cheapest one can be in no week below `below`.
    const slack = below - rest[0]!;
    const choices = new Int32Array(masks);
    for (let row = 0; row < rows; row++) {
      const least = rest[row]! - rest[row + 1]!;
      let count = 0;
      for (let mask = 0; mask < masks; mask++) {
        if (costs[row * masks + mask]! - least < slack) choices[count++] = mask;
      }
      const [here, there] = [row * states, (row + 1) * states];
      for (let state = 0; state < states; state++) {
        const cost = value[here + state]!;
        if (cost + rest[row]! >= below) continue;
        for (let k = 0; k < count; k++) {
          const mask = choices[k]!;
          const to = steps[state * masks + mask]!;
          if (to < 0) continue;
          const now = cost + costs[row * masks + mask]!;
          if (now < value[there + to]!) {
            value[there + to] = now;
            from[there + to] = state * masks + mask;
          }
        }
      }
    }
    let best = below;
    let state = -1;
    for (let end = 0; end < states; end++) {
      const cost = value[rows * states + end]!;
      if (cost < best) {
        best = cost;
        state = end;
      }
    }
    if (state < 0) return below;
    for (let row = rows; row > 0; row--) {
      const step = from[row * states + state]!;
      plan[row - 1] = step % masks;
      state = Math.floor(step / masks);
    }
    return best;
  }

  /** Visits every calendar of cost exactly `target`, which must be the lowest cost there is; `plan` holds it. */
  #every(costs: Int32Array, side: Side, target: number, plan: number[], found: () => void): void {
    const { rows, limit } = side;
    const masks = this.#masks;
    const rest = this.#rest(costs, rows);
    const room = this.#room(limit);
    const visit = (row: number, cost: number, used: number): void => {
      if (row === rows) {
        found();
        return;
      }
      for (let mask = 0; mask < masks; mask++) {
        const now = cost + costs[row * masks + mask]!;
        if (now + rest[row + 1]! > target) continue;
        const next = used + this.#spread[mask]!;
        if (((next + room) & this.#tops) !== 0) continue;
        plan[row] = mask;
        visit(row + 1, now, next);
      }
    };
    visit(0, 0, 0);
  }

  /** Added to the day counters, this lifts a count above the limit into its top bit. */
  #room(limit: number): number {
    let room = 0;
    for (let day = 0; day < this.#days; day++) room += (7 - limit) << (4 * day);
    return room;
  }

  /**
   * Branch and bound. Reports weeks that cost less than `below`, each cheaper than the one before, and answers the
   * cost of the last one (or `below`). With `every` it reports all weeks that cost exactly `below` instead. The
   * switches of `kept` are on in all of them.
   */
  #search(below: number, every: boolean, found: (week: Masks) => void, kept?: WholeWorksAnswer): number {
    const masks = this.#masks;
    // Branch over the calendar whose switches weigh more against the room it has.
    const sum = (side: Side): number => side.price.reduce((total, price) => total + price, 0);
    const lineFirst = sum(this.#line) * this.#road.limit >= sum(this.#road) * this.#line.limit;
    const [own, other] = lineFirst ? [this.#line, this.#road] : [this.#road, this.#line];
    const room = this.#room(own.limit);
    const keptRuns = this.#rowsOf(kept?.runs, this.#line.rows);
    const keptTrips = this.#rowsOf(kept?.trips, this.#road.rows);
    const [mine, theirs] = lineFirst ? [keptRuns, keptTrips] : [keptTrips, keptRuns];

    // The heaviest rows first: they decide the most.
    const weight = new Array<number>(own.rows).fill(0);
    for (const order of this.#instance.orders) weight[lineFirst ? order.colour : order.region]! += order.boxes;
    const sequence = weight.map((_, row) => row).sort((a, b) => weight[b]! - weight[a]! || a - b);

    // table[i][j][x * masks + y]: what lies between row i (days x) and row j of the other calendar (days y).
    // bound[i][j][y]: the least of it over all x, further switches of row i shared out among its rows j.
    // fewest[i]: the fewest switches row i can do with: those it keeps, and 1 at least when anything is ordered of it.
    const table: (Int32Array | null)[][] = [];
    const bound: (Int32Array | null)[][] = [];
    const fewest: number[] = [];
    for (let i = 0; i < own.rows; i++) {
      const row = Array.from({ length: other.rows }, (_, j) => this.#between(lineFirst, i, j));
      const partners = row.filter((entry) => entry !== null).length;
      fewest.push(Math.max(partners > 0 ? 1 : 0, this.#bits[mine[i]!]!));
      table.push(
        row.map((entry) => {
          if (!entry || lineFirst) return entry;
          const turned = new Int32Array(entry.length);
          for (let x = 0; x < masks; x++) for (let y = 0; y < masks; y++) turned[x * masks + y] = entry[y * masks + x]!;
          return turned;
        })
      );
      bound.push(
        table[i]!.map((entry) => {
          if (!entry) return null;
          const least = new Int32Array(masks).fill(NONE * 64);
          for (let x = 1; x < masks; x++) {
            if ((x & mine[i]!) !== mine[i]!) continue;
            const share = Math.floor((own.price[i]! * (this.#bits[x]! - fewest[i]!)) / partners);
            for (let y = 0; y < masks; y++) {
              const cost = entry[x * masks + y]! + share;
              if (cost < least[y]!) least[y] = cost;
            }
          }
          return least;
        })
      );
    }

    let best = below;
    this.nodes = 0;
    const plan = new Array<number>(own.rows).fill(0);
    const reply = new Array<number>(other.rows).fill(0);
    const report = (): void => {
      const [first, second] = [[...plan], [...reply]];
      found(lineFirst ? { runs: first, trips: second } : { runs: second, trips: first });
    };
    // costs: the other calendar's costs so far, decided rows as they are and undecided ones by their bound.
    const visit = (depth: number, cost: number, used: number, costs: Int32Array): void => {
      this.nodes += 1;
      if (depth === own.rows) {
        if (every) {
          this.#every(costs, other, best - cost, reply, report);
          return;
        }
        const answered = this.#cheapest(costs, other, best - cost, reply);
        if (cost + answered >= best) return;
        best = cost + answered;
        report();
        return;
      }
      const row = sequence[depth]!;
      const price = own.price[row]!;
      let rest = 0;
      for (let k = depth + 1; k < own.rows; k++) rest += own.price[sequence[k]!]! * fewest[sequence[k]!]!;
      // Rows of the other calendar that share no order with this one stay as they are.
      for (let j = 0; j < other.rows; j++) {
        if (table[row]![j]) continue;
        let least = NONE * 64;
        for (let y = 0; y < masks; y++) least = Math.min(least, costs[j * masks + y]!);
        rest += least;
      }
      const children: { low: number; mask: number }[] = [];
      for (let x = 0; x < masks; x++) {
        if (this.#bits[x]! < fewest[row]! || (x & mine[row]!) !== mine[row]!) continue;
        if (((used + this.#spread[x]! + room) & this.#tops) !== 0) continue;
        let low = cost + price * this.#bits[x]! + rest;
        for (let j = 0; j < other.rows; j++) {
          const entry = table[row]![j];
          if (!entry) continue;
          const assumed = bound[row]![j]!;
          let least = NONE * 64;
          for (let y = 0; y < masks; y++) {
            const now = costs[j * masks + y]! - assumed[y]! + entry[x * masks + y]!;
            if (now < least) least = now;
          }
          low += least;
        }
        if (every ? low <= best : low < best) children.push({ low, mask: x });
      }
      children.sort((a, b) => a.low - b.low || a.mask - b.mask);
      for (const { low, mask } of children) {
        if (every ? low > best : low >= best) break;
        const next = Int32Array.from(costs);
        for (let j = 0; j < other.rows; j++) {
          const entry = table[row]![j];
          if (!entry) continue;
          const assumed = bound[row]![j]!;
          for (let y = 0; y < masks; y++) next[j * masks + y]! += entry[mask * masks + y]! - assumed[y]!;
        }
        plan[row] = mask;
        visit(depth + 1, cost + price * this.#bits[mask]!, used + this.#spread[mask]!, next);
      }
    };

    const start = new Int32Array(other.rows * masks);
    for (let j = 0; j < other.rows; j++) {
      for (let y = 0; y < masks; y++) {
        let cost = other.price[j]! * this.#bits[y]!;
        for (let i = 0; i < own.rows; i++) cost += bound[i]![j]?.[y] ?? 0;
        // A set without a day that is kept is dearer than any week.
        start[j * masks + y] = (y & theirs[j]!) === theirs[j]! ? cost : NONE * 64;
      }
    }
    visit(0, 0, 0, start);
    return best;
  }
}
