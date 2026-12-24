// What the board and the share picture have in common: how a time and a promise are written, where the labels of the
// doors stand, which of optimaru's routes stands beside which of the player's, and which legs the two plans share.
import type { Lang } from '@/i18n';
import type { MapColor, MapLayout } from '@/ui/routeMapPaint';
import type { DispatchAnswer, DispatchInstance } from './plan';
import { UNITS_PER_MINUTE, promiseOf } from './plan';

/** The couriers' colours. The first is the game's own; green is optimaru's and red is a broken rule, so neither is here. */
const COLORS: readonly MapColor[] = [2, 1, 4, 6, 5];

export function courierColor(courier: number): MapColor {
  return COLORS[courier % COLORS.length] as MapColor;
}

/** "9:05": minutes after midnight on a clock. */
export function clock(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * The promise as the label at a door says it; '' when nothing was promised. The short form leaves the word to the ring
 * around the door, which shows whether the time is the end of the promise or its beginning.
 */
export function promiseText(instance: DispatchInstance, order: number, lang: Lang, short = false): string {
  const ready = clock(instance.ready[order] as number);
  const due = clock(instance.due[order] as number);
  switch (promiseOf(instance, order)) {
    case 'by':
      return short ? `\u2013${due}` : lang === 'ko' ? `${due}까지` : `by ${due}`;
    case 'from':
      return short ? `${ready}\u2013` : lang === 'ko' ? `${ready}부터` : `from ${ready}`;
    case 'between':
      return `${ready}\u2013${due}`;
    case 'none':
      return '';
  }
}

/** Five minutes of driving, in field units: the side of a square of the map's grid. */
export const SCALE_UNITS = 5 * UNITS_PER_MINUTE;

/** Where a moment lies in the working day: 0 when the depot opens, 1 when it closes. */
export function share(instance: DispatchInstance, minutes: number): number {
  return (minutes - instance.open) / (instance.close - instance.open);
}

// ---------------------------------------------------------------------------------------------------------
// Labels

/** About how wide a text is at a font size of 1: digits and Latin letters are narrow, Hangul is nearly square. */
export function textWidth(text: string): number {
  let width = 0;
  for (const letter of text) width += /[:. il]/.test(letter) ? 0.3 : letter > '\u2fff' ? 0.92 : 0.6;
  return width;
}

/** With less room than a square of this side for every door, in pixels, everything at a door moves closer together. */
const CROWDED = 72;

function isCrowded(instance: DispatchInstance, layout: MapLayout): boolean {
  return layout.width * layout.height < CROWDED ** 2 * instance.orders;
}

/** The radius of the ring around a door, in pixels. */
export function ringOf(instance: DispatchInstance, layout: MapLayout): number {
  return layout.radius + (isCrowded(instance, layout) ? 3 : 4.5);
}

export interface Label {
  /** The middle of the text, in pixels of the map's box. */
  x: number;
  y: number;
  /** The promise; '' when nothing was promised. Something else may stand there in its place ("+10 min"). */
  text: string;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function overlap(a: Box, b: Box): number {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > 0 && height > 0 ? width * height : 0;
}

/** Where a label may stand under or above its door: how far to the side, as a share of the door, and how bad that is. */
const SHIFTS = [
  [0, 0],
  [-0.6, 5],
  [0.6, 5],
  [-1.2, 12],
  [1.2, 12],
] as const;

/** One place for a label: how much it takes from the doors around it, and what else speaks against it. */
interface Place {
  box: Box;
  covers: number;
  worse: number;
}

/** Closer than this to another door, in pixels, a label seems to belong to it. */
const NEAR = 6;

/** From how many starts the places are looked for, as long as some label is in the way of another door or label. */
const STARTS = 12;

/**
 * The promises under their doors, or above or beside them where that keeps clear of the other doors and labels. It all
 * depends on the board and the box alone, so no label moves while a plan is made.
 */
export function placeLabels(instance: DispatchInstance, layout: MapLayout, size: number, lang: Lang): Label[] {
  const crowded = isCrowded(instance, layout);
  const texts = instance.points.map((_, node) => (node === 0 ? '' : promiseText(instance, node, lang, crowded)));
  const height = size * 1.2;
  const doors = instance.points.map((point, node) => {
    const x = layout.offsetX + point.x * layout.scale;
    const y = layout.offsetY + point.y * layout.scale;
    // How far the door reaches: to its ring when something was promised, and the parcels stand on its right.
    const reach = texts[node] === '' ? layout.radius + 2 : ringOf(instance, layout) + 2.5;
    const box: Box = { left: x - reach, right: x + reach + (node === 0 ? 0 : 5), top: y - reach, bottom: y + reach };
    return { x, y, reach, box };
  });
  const places = doors.map(({ x, y, reach }, node): Place[] => {
    const half = (size * textWidth(texts[node] as string)) / 2 + 1;
    const wanted = [
      ...SHIFTS.map(([shift, worse]) => ({ x: x + shift * reach, y: y + reach + height / 2, worse })),
      ...SHIFTS.map(([shift, worse]) => ({ x: x + shift * reach, y: y - reach - height / 2, worse: worse + 8 })),
      { x: x + reach + 7 + half, y, worse: 24 },
      { x: x - reach - 1 - half, y, worse: 24 },
    ];
    return wanted.flatMap((place) => {
      // Nothing is cut by an edge: a little to the side is still the same place, and far from it is none.
      const at = {
        x: Math.min(layout.width - half - 2, Math.max(half + 2, place.x)),
        y: Math.min(layout.height - height / 2 - 1, Math.max(height / 2 + 1, place.y)),
      };
      const off = Math.abs(at.x - place.x) + 4 * Math.abs(at.y - place.y);
      if (off > reach) return [];
      const box: Box = { left: at.x - half, right: at.x + half, top: at.y - height / 2, bottom: at.y + height / 2 };
      let covers = 0;
      doors.forEach((door, i) => {
        if (i === node) return;
        covers += overlap(box, door.box);
        // Right beside another door it would be read as that one's.
        const dx = Math.max(box.left - door.x, 0, door.x - box.right);
        const dy = Math.max(box.top - door.y, 0, door.y - box.bottom);
        covers += 4 * Math.max(0, NEAR - (Math.hypot(dx, dy) - door.reach));
      });
      return [{ box, covers, worse: place.worse + off }];
    });
  });

  const labelled = texts.flatMap((text, node) => (text === '' ? [] : [node]));
  const placeOf = (chosen: readonly number[], node: number): Place =>
    (places[node] as Place[])[chosen[node] as number] as Place;
  /** What a label covers of the others where they stand now. */
  const clash = (chosen: readonly number[], node: number, { box }: Place): number =>
    labelled.reduce((sum, other) => sum + (other === node ? 0 : overlap(box, placeOf(chosen, other).box)), 0);

  let best: number[] = [];
  let least = Infinity;
  // Every label takes the best place given the others, until none moves. Where it is crowded that ends somewhere else from
  // every start.
  for (let start = 0; start < STARTS; start++) {
    const chosen = places.map((list, node) => (start * (node + 3)) % list.length);
    for (let round = 0, moved = true; moved && round < 10; round++) {
      moved = false;
      for (const node of labelled) {
        const costs = (places[node] as Place[]).map((one) => one.worse + one.covers + 2 * clash(chosen, node, one));
        const cheapest = costs.indexOf(Math.min(...costs));
        if ((costs[cheapest] as number) >= (costs[chosen[node] as number] as number)) continue;
        chosen[node] = cheapest;
        moved = true;
      }
    }
    let worse = 0;
    let covered = 0;
    for (const node of labelled) {
      const place = placeOf(chosen, node);
      worse += place.worse;
      covered += place.covers + clash(chosen, node, place);
    }
    if (worse + covered < least) {
      least = worse + covered;
      best = chosen;
    }
    if (covered === 0) break;
  }
  return texts.map((text, node) => {
    const { left, right, top, bottom } = placeOf(best, node).box;
    return { x: (left + right) / 2, y: (top + bottom) / 2, text };
  });
}

/** An arc of the ring around a door, as an SVG path; the day runs clockwise from the top. */
export function arc(x: number, y: number, radius: number, from: number, to: number): string {
  const point = (part: number): string => {
    const angle = 2 * Math.PI * part - Math.PI / 2;
    return `${(x + radius * Math.cos(angle)).toFixed(2)} ${(y + radius * Math.sin(angle)).toFixed(2)}`;
  };
  const end = Math.min(to, from + 0.9999);
  return `M${point(from)}A${radius} ${radius} 0 ${end - from > 0.5 ? 1 : 0} 1 ${point(end)}`;
}

// ---------------------------------------------------------------------------------------------------------
// Two plans side by side

/** Every order of the numbers 0..n-1. */
function permutations(n: number): number[][] {
  if (n === 0) return [[]];
  return permutations(n - 1).flatMap((rest) =>
    Array.from({ length: n }, (_, at) => [...rest.slice(0, at), n - 1, ...rest.slice(at)])
  );
}

/**
 * optimaru's plan with its routes dealt to the couriers so that as many orders as possible stay with the courier the
 * player gave them to. The couriers are alike, so it is the same plan; only what really differs then looks different. A
 * courier whose route begins with something the player has settled (`keep`) keeps that route.
 */
export function dealLike(mine: DispatchAnswer, theirs: DispatchAnswer, keep?: DispatchAnswer): DispatchAnswer {
  const same = mine.routes.map((route) =>
    theirs.routes.map((other) => other.filter((order) => route.includes(order)).length)
  );
  const kept = (deal: readonly number[]): number =>
    deal.reduce((sum, route, courier) => sum + (same[courier]?.[route] ?? 0), 0);
  let best: number[] = theirs.routes.map((_, k) => k);
  let most = kept(best);
  for (const deal of permutations(theirs.routes.length)) {
    if (keep?.routes.some((route, courier) => route.length > 0 && deal[courier] !== courier)) continue;
    if (kept(deal) > most) {
      most = kept(deal);
      best = deal;
    }
  }
  return { routes: best.map((route) => theirs.routes[route] as readonly number[]) };
}
