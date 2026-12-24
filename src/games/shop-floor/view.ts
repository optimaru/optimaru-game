// What the chart shows beside the blocks: how much time it spans, the chain that decides the end, where the marks
// stand, where two plans differ. Worked out here without a pixel, for the board and for the picture of a result.
import { plainBound } from './generate';
import type { Block, Plan, ShopFloorInstance } from './plan';

/**
 * How much time the chart shows, in units: enough for a plan that is a good deal longer than it has to be, and always
 * the same for a board, so that the finishing line is what moves. A plan that is longer still makes the chart longer.
 */
export function spanOf(instance: ShopFloorInstance, ...ends: readonly number[]): number {
  return Math.max(Math.ceil((plainBound(instance) * 8) / 5), ...ends.map((end) => end + 2));
}

/** This close to the middle of an hour's number nothing else may be written, in pixels. */
const CLEAR = 9;

/**
 * The hours to write over a chart this many pixels wide: those that stand clear of the flag, which covers the stretch
 * from one pixel to another.
 */
export function hoursClear(span: number, width: number, flag: readonly [number, number] | null): number[] {
  const hours = Array.from({ length: Math.floor((span - 1) / 6) }, (_, i) => i + 1);
  return hours.filter((hour) => {
    const at = (hour * 6 * width) / span;
    return !flag || at < flag[0] - CLEAR || at > flag[1] + CLEAR;
  });
}

/** A place where the chain that decides the end goes on in the same job on another machine: a line between two rows. */
export interface Link {
  from: Block;
  to: Block;
}

export function linksOf(plan: Plan, slack: ReadonlyMap<number, number>): Link[] {
  const links: Link[] = [];
  for (const to of plan.blocks) {
    const from = plan.blocks.find((block) => block.job === to.job && block.step === to.step - 1);
    if (from && from.end === to.start && slack.get(from.id) === 0 && slack.get(to.id) === 0) links.push({ from, to });
  }
  return links;
}

/** The size of the marks in rows this high, in pixels: so that two, one above the other, leave the letters free. */
export function markSize(row: number): number {
  return Math.max(20, Math.min(28, Math.floor((row - 30) / 2)));
}

/**
 * Marks stand side by side in a row, and where two would touch, one above the other: for each place (in pixels, from
 * left to right) the storey its mark gets, 0 for the lowest.
 */
export function storeys(places: readonly number[], room: number): number[] {
  const last: number[] = [];
  return places.map((place) => {
    let storey = last.findIndex((before) => place - before >= room);
    if (storey < 0) storey = last.length;
    last[storey] = place;
    return storey;
  });
}

/**
 * The place in its row of a step that is being dragged and would begin at `start` now. It has passed another step once
 * its leading edge is past the middle of that one. So a long step gets to either end of the row, however short the one
 * is that stands there.
 */
export function placeOfHeld(lane: readonly Block[], held: Block, start: number): number {
  const from = lane.indexOf(held);
  const end = start + held.end - held.start;
  return lane.filter((other, i) => other !== held && (other.start + other.end) / 2 < (i < from ? start : end)).length;
}

/** The length of the longest row that is part of both. */
function common(a: readonly number[], b: readonly number[]): number {
  let row = new Array<number>(b.length + 1).fill(0);
  for (const x of a) {
    const next = [0];
    b.forEach((y, i) =>
      next.push(x === y ? (row[i] as number) + 1 : Math.max(row[i + 1] as number, next[i] as number))
    );
    row = next;
  }
  return row[b.length] as number;
}

/**
 * The steps that have another place in one plan than in the other: on each machine, those that have to move to turn one
 * order into the other. Where either of two could be the one that moves, it is both. A step that one plan does not
 * have yet is not compared.
 */
export function movedSteps(a: Plan, b: Plan): Set<number> {
  const moved = new Set<number>();
  a.lanes.forEach((lane, machine) => {
    const other = (b.lanes[machine] ?? []).map((block) => block.id);
    const mine = lane.map((block) => block.id).filter((id) => other.includes(id));
    const theirs = other.filter((id) => mine.includes(id));
    const same = common(mine, theirs);
    const without = (ids: readonly number[], id: number): number[] => ids.filter((one) => one !== id);
    for (const id of mine) if (common(without(mine, id), without(theirs, id)) === same) moved.add(id);
  });
  return moved;
}

/** Whether two plans take the same steps in the same order on every machine, and end at the same time. */
export function samePlan(a: Plan, b: Plan): boolean {
  return (
    a.end === b.end &&
    a.lanes.every((lane, machine) => {
      const other = b.lanes[machine] ?? [];
      return lane.length === other.length && lane.every((block, i) => block.id === other[i]?.id);
    })
  );
}
