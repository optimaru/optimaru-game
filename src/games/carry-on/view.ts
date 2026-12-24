// What the board shows of an answer, or of two side by side, before anything is drawn: who took which thing, and
// where it lies in the bag. The board on the page and the share picture are both drawn from it.
import type { CarryOnInstance, TableThing } from './model';

/** Who took a thing. */
export type Owner = 'mine' | 'rival' | 'both';

export interface Block {
  thing: number;
  owner: Owner;
  /** Where it begins, from the left wall of the bag, and how long it is: both in steps of 100 g. */
  from: number;
  weight: number;
  /** As high as the bag, or, where two bags are compared, in the half of the one side that took it. */
  lane: 'whole' | 'upper' | 'lower';
}

export interface BagView {
  /** One entry per thing of the table; null for what nobody took. */
  owners: readonly (Owner | null)[];
  blocks: readonly Block[];
  /** Where the last block ends: beyond the limit when the bag is too heavy. */
  end: number;
}

function row(instance: CarryOnInstance, things: readonly number[], from: number, as: Pick<Block, 'owner' | 'lane'>) {
  let at = from;
  const blocks = things.map((thing): Block => {
    const { weight } = instance.things[thing] as TableThing;
    const block = { thing, from: at, weight, ...as };
    at += weight;
    return block;
  });
  return { blocks, end: at };
}

function viewOf(instance: CarryOnInstance, blocks: readonly Block[], end: number): BagView {
  const owners = new Array<Owner | null>(instance.things.length).fill(null);
  for (const { thing, owner } of blocks) owners[thing] = owner;
  return { owners, blocks, end };
}

/** One bag: its things from the left wall on, in this order. */
export function oneBag(instance: CarryOnInstance, taken: readonly number[], owner: Owner): BagView {
  const { blocks, end } = row(instance, taken, 0, { owner, lane: 'whole' });
  return viewOf(instance, blocks, end);
}

/** A bag that optimaru filled up: what stays of the player's lies at the wall, what came to it behind that. */
export function filledBag(instance: CarryOnInstance, kept: readonly number[], filled: readonly number[]): BagView {
  const added = filled.filter((thing) => !kept.includes(thing));
  const own = row(instance, kept, 0, { owner: 'mine', lane: 'whole' });
  const rest = row(instance, added, own.end, { owner: 'rival', lane: 'whole' });
  return viewOf(instance, [...own.blocks, ...rest.blocks], rest.end);
}

/** What both sides took and what only one of them did, each in the order it was packed. */
export function compareBags(
  mine: readonly number[],
  rival: readonly number[]
): { shared: number[]; onlyMine: number[]; onlyRival: number[] } {
  return {
    shared: mine.filter((thing) => rival.includes(thing)),
    onlyMine: mine.filter((thing) => !rival.includes(thing)),
    onlyRival: rival.filter((thing) => !mine.includes(thing)),
  };
}

/**
 * Two bags in one: what both sides took lies at the left wall, as high as the bag. After it the bag is divided:
 * what only the player took above, what only optimaru took below, so the two can be held against each other.
 */
export function twoBags(instance: CarryOnInstance, mine: readonly number[], rival: readonly number[]): BagView {
  const { shared, onlyMine, onlyRival } = compareBags(mine, rival);
  const both = row(instance, shared, 0, { owner: 'both', lane: 'whole' });
  const upper = row(instance, onlyMine, both.end, { owner: 'mine', lane: 'upper' });
  const lower = row(instance, onlyRival, both.end, { owner: 'rival', lane: 'lower' });
  return viewOf(instance, [...both.blocks, ...upper.blocks, ...lower.blocks], Math.max(upper.end, lower.end));
}

/** Whether two bags hold the same things. */
export function sameBag(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((thing) => b.includes(thing));
}
