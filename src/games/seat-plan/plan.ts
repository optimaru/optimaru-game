// Rooms, teams and plans: what Seat Plan is about, without the engine and without a word to show.
//
// Rooms stand in a grid, three to a row, and are numbered row by row. From a room one walks into the next one of the
// row or of the column, never across a corner, and that is 10 metres. A pair of teams costs its walks a day times the
// way between its two rooms, and every pair is counted once.

export const COLUMNS = 3;
/** From a room into the one beside it, in metres. */
export const METRES = 10;

/** Two teams, a < b, and how many times a day somebody walks from one to the other. */
export type Walk = readonly [a: number, b: number, times: number];

export interface SeatPlanInstance {
  /** Rows of three rooms. There are as many teams as rooms. */
  rows: number;
  /** The teams in the order in which they move in, as places in the list of names.ts. A team is its place here. */
  teams: readonly number[];
  walks: readonly Walk[];
  /**
   * The room of every team in a plan with a lot of walking, from which the engine begins. It never gives up a fairly
   * good plan that no single swap improves (engine/src/qap.cpp), so it must not begin with one.
   */
  begin: readonly number[];
}

/** The room of the first team that moved in, of the second, and so on; all of them when the plan is complete. */
export interface SeatPlanAnswer {
  rooms: readonly number[];
}

/** How many times one goes into the next room on the way from one room to another: along the row and the column. */
export function roomsApart(a: number, b: number): number {
  return Math.abs((a % COLUMNS) - (b % COLUMNS)) + Math.abs(Math.floor(a / COLUMNS) - Math.floor(b / COLUMNS));
}

/** What a pair walks in a day, in metres. */
export function metresOf([a, b, times]: Walk, rooms: readonly number[]): number {
  return times * METRES * roomsApart(rooms[a] as number, rooms[b] as number);
}

/** The walking of a day, in metres: every pair of which both teams have a room. */
export function walking(instance: SeatPlanInstance, rooms: readonly number[]): number {
  let total = 0;
  for (const walk of instance.walks) if (walk[1] < rooms.length) total += metresOf(walk, rooms);
  return total;
}

/** The plan with two teams in each other's room. */
export function swapped(rooms: readonly number[], a: number, b: number): number[] {
  const next = [...rooms];
  next[a] = rooms[b] as number;
  next[b] = rooms[a] as number;
  return next;
}

/** What a swap adds to the walking, in metres; negative when it saves some. */
export function swapChange(instance: SeatPlanInstance, rooms: readonly number[], a: number, b: number): number {
  return walking(instance, swapped(rooms, a, b)) - walking(instance, rooms);
}

/** True when no swap of two teams saves a metre. The best plan is one of these, but by far not the only one. */
export function isStuck(instance: SeatPlanInstance, rooms: readonly number[]): boolean {
  for (let a = 0; a < rooms.length; a++) {
    for (let b = a + 1; b < rooms.length; b++) if (swapChange(instance, rooms, a, b) < 0) return false;
  }
  return true;
}

/**
 * The ways to turn and mirror a floor onto itself, each as a list: room -> room. The walking of a plan does not notice
 * any of them. A floor of three rows has eight, the others four; the first one leaves everything where it is.
 */
export function turns(rows: number): number[][] {
  const right = COLUMNS - 1;
  const down = rows - 1;
  const ways: ((x: number, y: number) => [number, number])[] = [
    (x, y) => [x, y],
    (x, y) => [right - x, y],
    (x, y) => [x, down - y],
    (x, y) => [right - x, down - y],
  ];
  if (rows === COLUMNS) {
    ways.push(
      (x, y) => [y, x],
      (x, y) => [right - y, x],
      (x, y) => [y, down - x],
      (x, y) => [right - y, down - x]
    );
  }
  return ways.map((way) =>
    Array.from({ length: rows * COLUMNS }, (_, room) => {
      const [x, y] = way(room % COLUMNS, Math.floor(room / COLUMNS));
      return y * COLUMNS + x;
    })
  );
}

/**
 * `plan` turned and mirrored so that as many teams as possible sit where `other` has them. The first `kept` teams stay in
 * their rooms whatever it takes.
 */
export function turnedTowards(plan: readonly number[], other: readonly number[], rows: number, kept = 0): number[] {
  let best = [...plan];
  let most = -1;
  for (const turn of turns(rows)) {
    const turned = plan.map((room) => turn[room] as number);
    if (turned.slice(0, kept).some((room, team) => room !== plan[team])) continue;
    const same = turned.filter((room, team) => room === other[team]).length;
    if (same > most) {
      most = same;
      best = turned;
    }
  }
  return best;
}
