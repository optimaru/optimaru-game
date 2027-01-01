// Load Up: boxes on the floor of a truck, more of them than it can take; the fullest floor wins (two-dimensional
// packing). The boards are made in generate.ts, the questions about the grid are answered in floor.ts.
//
// The engine and the player decide different things. The engine decides an order in which to load, and a rule of its
// own puts each box down: into the free corner nearest the cab. A player puts a box anywhere. So every load of the
// engine is a load of this game, but not the other way round: score() of the engine reads an order, and gives a
// player's load the number that its rule makes of the order. The two agree, as they have to, on every load that the
// rule can make (engine.test.ts), and `evaluate` is checked by a count of its own on the others (model.test.ts).
import { formatNumber } from '@/i18n';
import type { Lang } from '@/i18n';
import type { EngineScore, LoadingPlacement, LoadingProblem, LoadingSolution } from '@/lib/engine/types';
import type { BrokenRule, Evaluation, GameModel, Level } from '@/lib/game';
import type { Box, Load, Place, Truck } from './floor';
import { cellsOf, inTheWay, isFree, isPacked, leftOut, mark, sizeOf } from './floor';
import type { BoardSize } from './generate';
import { generateTruck } from './generate';
import { text } from './text';

export interface LoadUpLevel extends Level, BoardSize {}

export type LoadUpInstance = Truck;

export interface LoadUpAnswer {
  /** The boxes on the floor, in the order they were loaded. */
  loaded: readonly Load[];
  /**
   * Whether the doors have closed: once no box that was left fitted anywhere. It stays true for good. From then on the
   * load counts as a whole answer whatever is taken off again, so that polishing is measured move by move.
   */
  closed: boolean;
}

// How the par step limits are chosen: docs/adding-a-game.md, "Choosing the par step limit". engine.test.ts shows that
// par fills the floor on every level.
const levels: readonly LoadUpLevel[] = [
  {
    id: '8x5',
    cols: 8,
    rows: 5,
    pieces: [5, 9],
    share: [130, 185],
    same: 3,
    parSteps: 5_000,
    parSeeds: 3,
    label: size(8, 5),
  },
  {
    id: '10x6',
    cols: 10,
    rows: 6,
    pieces: [7, 11],
    share: [120, 140],
    same: 3,
    parSteps: 5_000,
    parSeeds: 3,
    label: size(10, 6),
  },
  {
    id: '12x8',
    cols: 12,
    rows: 8,
    pieces: [11, 15],
    share: [115, 135],
    same: 3,
    parSteps: 5_000,
    parSeeds: 3,
    label: size(12, 8),
  },
];

function size(cols: number, rows: number): Level['label'] {
  return { en: `${cols} \u00d7 ${rows} cells`, ko: `${cols}\u00d7${rows}칸` };
}

const boxAt = (instance: LoadUpInstance, box: number): Box => instance.boxes[box] as Box;

// ---------------------------------------------------------------------------------------------------------
// The moves

/**
 * The load with a box at a place. The boxes it would lie on come off. It joins at the end of the order, or keeps its
 * turn when it was on the floor.
 */
export function putBox(instance: LoadUpInstance, answer: LoadUpAnswer, box: number, place: Place): LoadUpAnswer {
  const load: Load = [box, place.x, place.y, place.turned];
  const off = inTheWay(instance, answer.loaded, box, place);
  const kept = answer.loaded.filter(([other]) => !off.includes(other));
  const on = kept.some(([other]) => other === box);
  const loaded = on ? kept.map((other) => (other[0] === box ? load : other)) : [...kept, load];
  return { loaded, closed: answer.closed || isPacked(instance, loaded) };
}

/** The load without a box. */
export function takeOff(answer: LoadUpAnswer, box: number): LoadUpAnswer {
  return { loaded: answer.loaded.filter(([other]) => other !== box), closed: answer.closed };
}

// ---------------------------------------------------------------------------------------------------------
// Scoring

const rules = {
  once: { en: 'A box is loaded twice.', ko: '같은 상자를 두 번 실었습니다.' },
  inside: { en: 'A box sticks out of the truck.', ko: '상자가 트럭 밖으로 나갔습니다.' },
  overlap: { en: 'Two boxes are in the same place.', ko: '상자 두 개가 겹쳤습니다.' },
} as const;

function evaluate(instance: LoadUpInstance, answer: LoadUpAnswer): Evaluation {
  const { cols, rows } = instance;
  const total = cols * rows;
  const taken = new Array<number>(rows).fill(0);
  const seen = new Set<number>();
  const broken = new Set<keyof typeof rules>();
  let cells = 0;
  for (const [box, x, y, turned] of answer.loaded) {
    const { dx, dy } = sizeOf(boxAt(instance, box), turned);
    if (seen.has(box)) broken.add('once');
    seen.add(box);
    if (x < 0 || y < 0 || x + dx > cols || y + dy > rows) {
      broken.add('inside');
    } else if (!isFree(instance, taken, x, y, dx, dy)) {
      broken.add('overlap');
    } else {
      mark(taken, x, y, dx, dy, true);
      cells += dx * dy;
    }
  }
  if (broken.size > 0) {
    return {
      complete: false,
      valid: false,
      value: null,
      broken: [...broken].map((rule): BrokenRule => ({ rule, text: rules[rule] })),
    };
  }
  return {
    complete: answer.closed || isPacked(instance, answer.loaded),
    valid: true,
    value: cells,
    broken: [],
    progress: { done: cells, total },
  };
}

function readLoad(instance: LoadUpInstance, raw: unknown): Load | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const [box, x, y, turned] = raw as unknown[];
  if (![box, x, y, turned].every((value) => typeof value === 'number' && Number.isInteger(value))) return null;
  const sides = instance.boxes[box as number];
  // A square box is never turned: it would look the same.
  if (!sides || (turned !== 0 && (turned !== 1 || sides[0] === sides[1]))) return null;
  return [box as number, x as number, y as number, turned as 0 | 1];
}

function readAnswer(instance: LoadUpInstance, raw: unknown): LoadUpAnswer | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { loaded, closed } = raw as { loaded?: unknown; closed?: unknown };
  if (!Array.isArray(loaded) || loaded.length > instance.boxes.length || typeof closed !== 'boolean') return null;
  const loads: Load[] = [];
  for (const entry of loaded as unknown[]) {
    const load = readLoad(instance, entry);
    if (!load) return null;
    loads.push(load);
  }
  const answer: LoadUpAnswer = { loaded: loads, closed };
  // The board lets nothing overlap or stick out, so an answer in which something does was not made on it.
  return evaluate(instance, answer).valid ? answer : null;
}

// ---------------------------------------------------------------------------------------------------------
// The engine

/**
 * Every box may be left out and is worth its cells: the engine leaves out as few cells as it can. With `keep` the boxes on
 * the floor stay where they are, and the engine loads around them.
 */
function toProblem(instance: LoadUpInstance, keep?: LoadUpAnswer): LoadingProblem {
  return {
    length: instance.cols,
    width: instance.rows,
    items: instance.boxes.map((box) => ({
      length: box[0],
      width: box[1],
      value: cellsOf(box),
      rotatable: box[0] !== box[1],
    })),
    ...(keep && keep.loaded.length > 0 && { fixed: fixedBy(instance, keep) }),
  };
}

function fixedBy(instance: LoadUpInstance, { loaded }: LoadUpAnswer): (LoadingPlacement | null)[] {
  const fixed: (LoadingPlacement | null)[] = instance.boxes.map(() => null);
  for (const [box, x, y, turned] of loaded) {
    fixed[box] = { placed: true, x, y, ...sizeOf(boxAt(instance, box), turned) };
  }
  return fixed;
}

function toSolution(instance: LoadUpInstance, answer: LoadUpAnswer): LoadingSolution {
  const placements = instance.boxes.map(() => ({ placed: false, x: 0, y: 0, dx: 0, dy: 0 }));
  for (const [box, x, y, turned] of answer.loaded) {
    placements[box] = { placed: true, x, y, ...sizeOf(boxAt(instance, box), turned) };
  }
  // The engine wants to be told of every box: one that finds no room at its turn stays out.
  return { order: [...answer.loaded.map(([box]) => box), ...leftOut(instance, answer.loaded)], placements };
}

function fromSolution(instance: LoadUpInstance, solution: LoadingSolution, keep?: LoadUpAnswer): LoadUpAnswer {
  const kept = keep?.loaded ?? [];
  const added = solution.order.flatMap((box): Load[] => {
    const at = solution.placements[box];
    if (!at?.placed || kept.some(([other]) => other === box)) return [];
    return [[box, at.x, at.y, at.dx === boxAt(instance, box)[0] ? 0 : 1]];
  });
  // The engine is done when it is done, also where a box it left out would still fit at a place its rule never tries.
  return { loaded: [...kept, ...added], closed: true };
}

/** The engine counts what it leaves out: its soft score is minus the cells of the boxes that stay behind. */
function valueOf(score: EngineScore, instance: LoadUpInstance): number | null {
  if (score.hard !== 0 || score.medium !== 0) return null;
  return instance.boxes.reduce((sum, box) => sum + cellsOf(box), 0) + score.soft;
}

function format(value: number, lang: Lang): string {
  const count = formatNumber(lang, value);
  if (lang === 'ko') return `${count}칸`;
  return value === 1 ? `${count} cell` : `${count} cells`;
}

export const model: GameModel<LoadUpInstance, LoadUpAnswer, 'loading', LoadUpLevel> = {
  id: 'load-up',
  module: 'loading',
  levels,
  dailyLevel: '10x6',
  generate: generateTruck,
  emptyAnswer: () => ({ loaded: [], closed: false }),
  readAnswer,
  evaluate,
  better: 'higher',
  format,
  toProblem,
  toSolution,
  fromSolution,
  valueOf,
  // The boxes in the order they were loaded. No beginning of a load is packed: the next box went in.
  decisions: {
    count: (_instance, { loaded }) => loaded.length,
    first: (_instance, answer, k) =>
      k < answer.loaded.length ? { loaded: answer.loaded.slice(0, k), closed: false } : answer,
    // Once the doors have closed an answer counts as finished also while there is room for one of the others.
    isOpen: (instance, { loaded }) => !isPacked(instance, loaded),
  },
  text,
};
