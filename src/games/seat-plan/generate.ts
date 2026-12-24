// Seat Plan's boards: who walks to whom, how often, and in which order the teams move in.
//
// Most random boards are dull or hopeless, so a board has to show what it is worth before anybody gets it. Two obvious
// ways to play are tried on it: beside the busiest partner, and where the walking grows least. They should end behind
// the best plan, but within sight of it. Then those plans are polished as a person would, by swaps. One helpful swap
// after another should get to the best plan now and then but not as a rule, and looking at two swaps together should.
//
// Only whole numbers decide anything here, so a seed is the same board in every browser.
import type { Rng } from '@/lib/rng';
import { createRng } from '@/lib/rng';
import { names } from './names';
import type { SeatPlanInstance, Walk } from './plan';
import { COLUMNS, roomsApart } from './plan';

/** What a board must be like. The shares are out of 100 of the obvious ways to play. */
export interface Merits {
  /** How far behind the best plan they end, in percent: the middle one of them. */
  behind: readonly [least: number, most: number];
  /** How many get to the best plan by one helpful swap after another: some, but not many. */
  bySwaps: readonly [least: number, most: number];
  /** How many get there when two swaps are looked at together: at least this many. */
  byPairs: number;
}

export interface BoardRules {
  rows: number;
  /** How many times a day the pairs walk, one entry for each pair that does. */
  walks: readonly number[];
  merits: Merits;
}

/** Nobody walks to more teams than this: more lines at one tile cannot be told apart. */
const MOST_PARTNERS = 5;
/** How many boards a seed may try before the best one so far is taken. */
const TRIES = 300;

// ---------------------------------------------------------------------------------------------------------
// The office of a try: flat tables, because all of this runs before the board is on the screen

interface Office {
  /** Teams, and rooms. */
  size: number;
  /** size x size: walks a day between two teams, and rooms apart. */
  times: readonly number[];
  apart: readonly number[];
}

const tables = new Map<number, readonly number[]>();

function apartOf(size: number): readonly number[] {
  let table = tables.get(size);
  if (!table) {
    table = Array.from({ length: size * size }, (_, i) => roomsApart(Math.floor(i / size), i % size));
    tables.set(size, table);
  }
  return table;
}

/** The walking of a plan, in rooms: a tenth of the metres. */
function costOf({ size, times, apart }: Office, rooms: readonly number[]): number {
  let cost = 0;
  for (let a = 0; a < size; a++) {
    for (let b = a + 1; b < size; b++) {
      cost += (times[a * size + b] as number) * (apart[(rooms[a] as number) * size + (rooms[b] as number)] as number);
    }
  }
  return cost;
}

function swapCost({ size, times, apart }: Office, rooms: readonly number[], a: number, b: number): number {
  const from = (rooms[a] as number) * size;
  const to = (rooms[b] as number) * size;
  let change = 0;
  for (let c = 0; c < size; c++) {
    if (c === a || c === b) continue;
    const room = rooms[c] as number;
    change +=
      ((times[a * size + c] as number) - (times[b * size + c] as number)) *
      ((apart[to + room] as number) - (apart[from + room] as number));
  }
  return change;
}

function swap(rooms: number[], a: number, b: number): void {
  const room = rooms[a] as number;
  rooms[a] = rooms[b] as number;
  rooms[b] = room;
}

/** Makes the swap that saves the most (or, with `sign` -1, costs the most) until none does. Changes `rooms`. */
function swapOn(office: Office, rooms: number[], sign: 1 | -1 = 1): void {
  for (;;) {
    let best = 0;
    let pair: [number, number] | null = null;
    for (let a = 0; a < office.size; a++) {
      for (let b = a + 1; b < office.size; b++) {
        const change = sign * swapCost(office, rooms, a, b);
        if (change < best) {
          best = change;
          pair = [a, b];
        }
      }
    }
    if (!pair) return;
    swap(rooms, pair[0], pair[1]);
  }
}

/**
 * When no single swap helps: the two that save the most together, then single ones again, until nothing helps. This is
 * most of the generator's work, so it adds up what two swaps have in common instead of measuring every pair of them.
 */
function swapInPairs(office: Office, rooms: number[]): void {
  const { size, times, apart } = office;
  const alone = new Array<number>(size * size).fill(0);
  for (;;) {
    let best = 0;
    let pairs: [number, number, number, number] | null = null;
    const look = (change: number, a: number, b: number, c: number, d: number): void => {
      if (change >= best) return;
      best = change;
      pairs = [a, b, c, d];
    };
    // Among three teams: a and b change places, then a third one with either of them.
    for (let a = 0; a < size; a++) {
      for (let b = a + 1; b < size; b++) {
        const first = swapCost(office, rooms, a, b);
        alone[a * size + b] = first;
        swap(rooms, a, b);
        for (let c = b + 1; c < size; c++) {
          look(first + swapCost(office, rooms, a, c), a, b, a, c);
          look(first + swapCost(office, rooms, b, c), a, b, b, c);
        }
        swap(rooms, a, b);
      }
    }
    // Among four: a with b and c with d. Each swap costs what it costs alone, but for the walks between the two pairs.
    for (let a = 0; a < size; a++) {
      const roomA = (rooms[a] as number) * size;
      for (let b = a + 1; b < size; b++) {
        const roomB = (rooms[b] as number) * size;
        for (let c = a + 1; c < size; c++) {
          if (c === b) continue;
          const roomC = rooms[c] as number;
          const nearer = (apart[roomB + roomC] as number) - (apart[roomA + roomC] as number);
          const walks = (times[c * size + a] as number) - (times[c * size + b] as number);
          for (let d = c + 1; d < size; d++) {
            if (d === b) continue;
            const roomD = rooms[d] as number;
            const between =
              (walks - (times[d * size + a] as number) + (times[d * size + b] as number)) *
              ((apart[roomB + roomD] as number) - (apart[roomA + roomD] as number) - nearer);
            look((alone[a * size + b] as number) + (alone[c * size + d] as number) + between, a, b, c, d);
          }
        }
      }
    }
    if (!pairs) return;
    const [a, b, c, d] = pairs as [number, number, number, number];
    swap(rooms, a, b);
    swap(rooms, c, d);
    swapOn(office, rooms);
  }
}

// ---------------------------------------------------------------------------------------------------------
// The obvious ways to play

/** A room of every kind the floor has: a corner, a room at a wall, one in the middle. */
function kindsOfRooms(size: number): number[] {
  const rows = size / COLUMNS;
  const kinds = [0, 1];
  if (rows > 3) kinds.push(COLUMNS);
  if (rows > 2) kinds.push(COLUMNS + 1);
  return kinds;
}

/**
 * Seats one team after the other. 'busiest': as near as possible to the partner it walks to the most among those who
 * are there, 'least': where it adds the least walking. The rest is settled by the walking added, then by the order of
 * the rooms, from the first or from the last.
 */
function seat({ size, times, apart }: Office, first: number, by: 'busiest' | 'least', backwards: boolean): number[] {
  const rooms = [first];
  for (let team = 1; team < size; team++) {
    let busiest = 0;
    for (let other = 1; other < team; other++) {
      if ((times[team * size + other] as number) > (times[team * size + busiest] as number)) busiest = other;
    }
    let pick = -1;
    let least = Infinity;
    for (let k = 0; k < size; k++) {
      const room = backwards ? size - 1 - k : k;
      if (rooms.includes(room)) continue;
      let added = 0;
      for (let other = 0; other < team; other++) {
        added += (times[team * size + other] as number) * (apart[room * size + (rooms[other] as number)] as number);
      }
      if (by === 'busiest') added += 1000 * (apart[room * size + (rooms[busiest] as number)] as number);
      if (added < least) {
        least = added;
        pick = room;
      }
    }
    rooms.push(pick);
  }
  return rooms;
}

/** Every obvious plan of a board: both rules, from every kind of room, with ties settled either way. */
function obviousPlans(office: Office): number[][] {
  return kindsOfRooms(office.size).flatMap((first) =>
    (['busiest', 'least'] as const).flatMap((by) =>
      [false, true].map((backwards) => seat(office, first, by, backwards))
    )
  );
}

/**
 * The walking of the best plan there is, in rooms. `known` is the walking of some plan: only better ones are looked for.
 * Every plan is tried, team by team, but a branch ends as soon as the teams that are seated walk too much already,
 * even if every other pair were to sit side by side. A plan turned or mirrored is the same plan, so the first team
 * needs one room of every kind only.
 */
function leastWalking(office: Office, known: number): number {
  const { size, times, apart } = office;
  // Who walks the most to those who are seated goes next: a bad plan then shows early.
  const order: number[] = [];
  while (order.length < size) {
    let next = -1;
    let most = -1;
    for (let team = 0; team < size; team++) {
      if (order.includes(team)) continue;
      let sum = 0;
      for (let other = 0; other < size; other++) {
        sum += (times[team * size + other] as number) * (order.includes(other) ? 1000 : 1);
      }
      if (sum > most) {
        most = sum;
        next = team;
      }
    }
    order.push(next);
  }
  // still[k]: the walks of the pairs that are not both among the first k teams.
  const still = new Array<number>(size + 1).fill(0);
  for (let i = 0; i < size; i++) {
    for (let j = i + 1; j < size; j++) {
      const count = times[(order[i] as number) * size + (order[j] as number)] as number;
      for (let k = 0; k <= j; k++) still[k] = (still[k] as number) + count;
    }
  }
  const rooms = new Array<number>(size).fill(0);
  const taken = new Array<boolean>(size).fill(false);
  let best = known;
  const seatNext = (k: number, soFar: number): void => {
    if (k === size) {
      best = soFar;
      return;
    }
    const team = (order[k] as number) * size;
    for (const room of k === 0 ? kindsOfRooms(size) : order.keys()) {
      if (taken[room]) continue;
      let cost = soFar;
      for (let i = 0; i < k; i++) {
        const other = order[i] as number;
        cost += (times[team + other] as number) * (apart[room * size + (rooms[other] as number)] as number);
      }
      if (cost + (still[k + 1] as number) >= best) continue;
      taken[room] = true;
      rooms[order[k] as number] = room;
      seatNext(k + 1, cost);
      taken[room] = false;
    }
  };
  seatNext(0, 0);
  return best;
}

export interface Worth {
  /** The walking of the best plan there is, in rooms. */
  best: number;
  /** How far behind it the obvious plans end, in percent: the best, the middle and the worst of them. */
  behind: readonly [number, number, number];
  /** Out of 100 of them, how many reach it by single swaps, and by swaps looked at in pairs. */
  bySwaps: number;
  byPairs: number;
}

/**
 * What a board is worth, or null as soon as it lacks one of `merits`, when they are given: most boards do, and the
 * cheap questions come first.
 */
function worthOf(office: Office, merits: Merits | null): Worth | null {
  const plans = obviousPlans(office);
  const costs = plans.map((plan) => costOf(office, plan)).sort((a, b) => a - b);
  const polished = (polish: typeof swapOn): number[] =>
    plans.map((plan) => {
      polish(office, plan);
      return costOf(office, plan);
    });
  const worth = (best: number, afterSwaps: readonly number[], afterPairs: readonly number[]): Worth => {
    const share = (list: readonly number[]): number =>
      Math.floor((100 * list.filter((cost) => cost === best).length) / list.length);
    const behind = (at: number): number => Math.floor((100 * ((costs[at] as number) - best)) / best);
    return {
      best,
      behind: [behind(0), behind(costs.length >> 1), behind(costs.length - 1)],
      bySwaps: share(afterSwaps),
      byPairs: share(afterPairs),
    };
  };
  const within = (value: number, [least, most]: readonly [number, number]): boolean => value >= least && value <= most;

  const afterSwaps = polished(swapOn);
  // Single swaps are to find the best plan now and then, so what they found is the best plan or the board is out.
  const found = Math.min(...afterSwaps);
  if (merits) {
    const { behind, bySwaps } = worth(found, afterSwaps, afterSwaps);
    if (behind[0] === 0 || !within(behind[1], merits.behind) || !within(bySwaps, merits.bySwaps)) return null;
  }
  const afterPairs = polished(swapInPairs);
  const known = Math.min(...afterPairs);
  if (merits && (known < found || worth(known, afterSwaps, afterPairs).byPairs < merits.byPairs)) return null;
  const best = leastWalking(office, known);
  return merits && best < known ? null : worth(best, afterSwaps, afterPairs);
}

// ---------------------------------------------------------------------------------------------------------
// The generator

/** Who walks to whom, or null when the draw leaves somebody alone or gives somebody too many partners. */
function drawWalks(rng: Rng, size: number, walks: readonly number[]): Walk[] | null {
  const pairs: [number, number][] = [];
  for (let a = 0; a < size; a++) for (let b = a + 1; b < size; b++) pairs.push([a, b]);
  const chosen = rng.shuffle(pairs).slice(0, walks.length);
  const partners = new Array<number>(size).fill(0);
  for (const team of chosen.flat()) partners[team] = (partners[team] as number) + 1;
  if (partners.some((count) => count > MOST_PARTNERS)) return null;
  // One office, not two: everybody can be reached from the first team.
  const reached = new Set([0]);
  for (let grown = true; grown;) {
    grown = false;
    for (const [a, b] of chosen) {
      if (reached.has(a) === reached.has(b)) continue;
      reached.add(a).add(b);
      grown = true;
    }
  }
  if (reached.size < size) return null;
  // In no order: which pair walks how often is a part of the draw already.
  return chosen.map(([a, b], i): Walk => [a, b, walks[i] as number]);
}

/** Somebody comes first, and then always the team that walks the most to those who are there. */
function orderOfArrival(rng: Rng, { size, times }: Office): number[] {
  const order = [rng.int(0, size - 1)];
  while (order.length < size) {
    let next: number[] = [];
    let most = 0;
    for (let team = 0; team < size; team++) {
      if (order.includes(team)) continue;
      const sum = order.reduce((total, other) => total + (times[team * size + other] as number), 0);
      if (sum > most) {
        most = sum;
        next = [team];
      } else if (sum === most) {
        next.push(team);
      }
    }
    order.push(rng.pick(next));
  }
  return order;
}

function officeOf(size: number, walks: readonly Walk[]): Office {
  const times = new Array<number>(size * size).fill(0);
  for (const [a, b, count] of walks) times[a * size + b] = times[b * size + a] = count;
  return { size, times, apart: apartOf(size) };
}

/** Whether no plan walks less than this one: by going through all that could, not by asking the engine. */
export function isShortest({ rows, walks }: SeatPlanInstance, rooms: readonly number[]): boolean {
  const office = officeOf(rows * COLUMNS, walks);
  const walked = costOf(office, rooms);
  return leastWalking(office, walked) === walked;
}

/** What a board is worth: the generator's own judgement, for the tests and for whoever changes the merits. */
export function worthOfBoard({ rows, walks }: SeatPlanInstance): Worth {
  return worthOf(officeOf(rows * COLUMNS, walks), null) as Worth;
}

export function generate(seed: string, { rows, walks: wanted, merits }: BoardRules): SeatPlanInstance {
  const size = rows * COLUMNS;
  let board: { walks: Walk[]; office: Office } | null = null;
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const rng = createRng(`${seed}#${attempt}`);
    const drawn = drawWalks(rng, size, wanted);
    if (!drawn) continue;
    // From here on a team is its place in the order of arrival.
    const order = orderOfArrival(rng, officeOf(size, drawn));
    const walks = drawn
      .map(([a, b, times]): Walk => {
        const [first, second] = [order.indexOf(a), order.indexOf(b)];
        return first < second ? [first, second, times] : [second, first, times];
      })
      .sort((p, q) => p[1] - q[1] || p[0] - q[0]);
    const office = officeOf(size, walks);
    // The first draw stands in until there is one with every merit.
    board ??= { walks, office };
    if (worthOf(office, merits)) {
      board = { walks, office };
      break;
    }
  }
  if (!board) throw new Error(`No board for the seed "${seed}".`);
  const begin = Array.from({ length: size }, (_, team) => team);
  swapOn(board.office, begin, -1);
  const everybody = createRng(`${seed}#names`).shuffle(names.en.map((_, i) => i));
  return { rows, teams: everybody.slice(0, size), walks: board.walks, begin };
}
