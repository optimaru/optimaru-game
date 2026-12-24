// What the board of Whole Works shows, worked out once for the page (Board.tsx) and for the picture (paint.ts).
import type { WeekBooks, WholeWorksAnswer, WholeWorksInstance } from './week';
import { bookWeek, wayOf } from './week';

/** The paints, by the number of a series colour. Never series 3: green is optimaru's. */
export const paints = [1, 2, 4, 6, 5] as const;
export const colourName = (colour: number): string => 'ABCDE'[colour] ?? '?';

/**
 * Whose switch it is: the player's, optimaru's, in both weeks, or in a week of neither.
 * 'gone' is a switch of the player's that the week on show does not have.
 */
export type Owner = 'mine' | 'theirs' | 'both' | 'none' | 'gone';

export interface Cell {
  on: boolean;
  by: Owner;
  /** The day has no room for another switch. */
  full: boolean;
}

export interface RunCell extends Cell {
  /** Boxes of the colour that are due on the day. */
  due: number;
  /** Boxes made on the day, also those that no truck takes yet. */
  boxes: number;
}

/**
 * An order on the road. 'open': nobody makes it yet; 'made': no truck takes it yet; 'sent': it is on a trip;
 * 'due': the empty place on its due day when the truck comes on another.
 */
export interface Chip {
  order: number;
  colour: number;
  boxes: number;
  look: 'open' | 'made' | 'sent' | 'due';
  daysLate: number;
}

export interface TripCell extends Cell {
  chips: Chip[];
}

export interface WeekView {
  books: WeekBooks;
  /** By colour, then day. */
  line: RunCell[][];
  /** By region, then day. */
  road: TripCell[][];
  /** For every night of the week, the colours of the boxes that were made early: one entry a box. */
  nights: number[][];
}

/** The week `shown`; `ownerOf` says whose a switch is, on or off ('gone' counts only for one that is off). */
export function viewOf(
  instance: WholeWorksInstance,
  shown: WholeWorksAnswer,
  ownerOf: (calendar: 'runs' | 'trips', at: number, on: boolean) => Owner
): WeekView {
  const { days, colours, regions, orders } = instance;
  const books = bookWeek(instance, shown);
  const everyDay: WholeWorksAnswer = { runs: shown.runs, trips: shown.trips.map(() => 1) };
  /** The day an order is made, whether or not a truck takes it. */
  const madeOn = orders.map((order, i) => (books.ways[i] ?? wayOf(instance, everyDay, order))?.run ?? null);

  const used = (calendar: readonly number[], day: number): number =>
    calendar.reduce((count, on, at) => count + (at % days === day ? on : 0), 0);
  const cell = (calendar: 'runs' | 'trips', row: number, day: number): Cell => {
    const at = row * days + day;
    const on = shown[calendar][at] === 1;
    const limit = calendar === 'runs' ? instance.runsPerDay : instance.tripsPerDay;
    return { on, by: ownerOf(calendar, at, on), full: used(shown[calendar], day) >= limit };
  };
  const table = <T>(rows: number, make: (row: number, day: number) => T): T[][] =>
    Array.from({ length: rows }, (_r, row) => Array.from({ length: days }, (_d, day) => make(row, day)));

  const line = table(colours, (colour, day): RunCell => {
    let [due, boxes] = [0, 0];
    orders.forEach((order, i) => {
      if (order.colour !== colour) return;
      if (order.due === day) due += order.boxes;
      if (madeOn[i] === day) boxes += order.boxes;
    });
    return { ...cell('runs', colour, day), due, boxes };
  });
  const road = table(regions, (region, day): TripCell => {
    const chips = orders.flatMap((order, i): Chip[] => {
      if (order.region !== region) return [];
      const way = books.ways[i];
      const chip = { order: i, colour: order.colour, boxes: order.boxes, daysLate: 0 };
      if (way && way.trip === day) return [{ ...chip, look: 'sent', daysLate: way.daysLate }];
      // The empty place is worth its room only where no truck stands.
      if (order.due !== day || (way && shown.trips[region * days + day] === 1)) return [];
      return [{ ...chip, look: way ? 'due' : madeOn[i] === null ? 'open' : 'made' }];
    });
    return { ...cell('trips', region, day), chips };
  });
  const nights = Array.from({ length: days - 1 }, (_, night) =>
    orders
      .flatMap((order, i) => {
        const way = books.ways[i];
        return way && way.run <= night && night < order.due ? new Array<number>(order.boxes).fill(order.colour) : [];
      })
      .sort((a, b) => a - b)
  );
  return { books, line, road, nights };
}

/** Owners for a week that stands beside another: what both have, what only this one has, and what it lacks. */
export const besides =
  (own: Owner, other: WholeWorksAnswer) =>
  (calendar: 'runs' | 'trips', at: number, on: boolean): Owner => {
    if (other[calendar][at] === 1) return on ? 'both' : 'gone';
    return on ? own : 'none';
  };

export const allBy = (owner: Owner) => (): Owner => owner;

/** What each department pays, in the order of the board. */
export const departmentsOf = (books: WeekBooks): readonly number[] => [
  books.runs,
  books.stock,
  books.trips,
  books.late,
];
