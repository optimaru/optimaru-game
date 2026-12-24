// Whole Works: one week of a paint works. Two calendars, the line's and the trucks', are the player's decisions;
// the orders find their way through them by themselves; the number is what the week costs the whole company.
//
// week.ts has the arithmetic, generate.ts the boards, exact.ts the exact answers. This file is the game as the site
// sees it: the sizes, the answers, the scorer and the way to the engine module.
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';
import type { EngineScore, WorksProblem, WorksSolution } from '@/lib/engine/types';
import type { BrokenRule, Decisions, Evaluation, GameModel, Level } from '@/lib/game';
import type { CompanyPlan } from './generate';
import { generateCompany } from './generate';
import { text, tooManyRuns, tooManyTrips } from './text';
import type { WholeWorksAnswer, WholeWorksInstance } from './week';
import { bookWeek, emptyWeek, orderCost } from './week';

export interface WholeWorksLevel extends Level {
  company: CompanyPlan;
}

const common = { maxBoxes: 3, runsPerDay: 2, tripsPerDay: 2, runCost: 5, tripCost: [4, 8] } as const;

// The companies: generate.ts says what the two windows are for. The prices make both departments lose something on
// most boards: a cheaper run or a flatter price of trips leaves fewer boards worth playing.
//
// Par: the module's answer against the exact best week (exact.ts), 300 boards of every size from two seeds each. With
// these steps 0, 0 and 1 of 600 runs missed the best week (the one by 0.8 %; from seed 0, the seed of par, none did);
// with 20,000, 50,000 and 100,000 steps 4, 4 and 21 did. A solve of 100,000 steps takes about 50 ms of CPU time under
// Node.
const levels: readonly WholeWorksLevel[] = [
  {
    id: '3x3',
    company: { ...common, colours: 3, regions: 3, orders: 7, departmentLoss: [5, 40], obviousLoss: [8, 50] },
    parSteps: 50_000,
    label: { en: '3 colours', ko: '3색' },
  },
  {
    id: '4x4',
    company: { ...common, colours: 4, regions: 4, orders: 12, departmentLoss: [8, 35], obviousLoss: [10, 45] },
    parSteps: 100_000,
    label: { en: '4 colours', ko: '4색' },
  },
  {
    id: '5x5',
    company: { ...common, colours: 5, regions: 5, orders: 15, departmentLoss: [8, 35], obviousLoss: [10, 45] },
    parSteps: 200_000,
    label: { en: '5 colours', ko: '5색' },
  },
];

/** The books of the week as the shell reads them. */
function evaluate(instance: WholeWorksInstance, answer: WholeWorksAnswer): Evaluation {
  const books = bookWeek(instance, answer);
  const total = instance.orders.length;
  const broken: BrokenRule[] = [];
  books.runsOver.forEach((over, day) => {
    if (over > 0) broken.push({ rule: 'runs-a-day', text: tooManyRuns(day, over, instance.runsPerDay) });
  });
  books.tripsOver.forEach((over, day) => {
    if (over > 0) broken.push({ rule: 'trips-a-day', text: tooManyTrips(day, over, instance.tripsPerDay) });
  });
  return {
    complete: books.missing === 0,
    valid: broken.length === 0,
    value: broken.length === 0 ? books.total : null,
    broken,
    progress: { done: total - books.missing, total },
  };
}

/** A calendar out of storage: exactly so many entries, each 0 or 1. */
function readCalendar(raw: unknown, length: number): number[] | null {
  if (!Array.isArray(raw) || raw.length !== length) return null;
  const calendar: number[] = [];
  for (let i = 0; i < length; i++) {
    const entry: unknown = raw[i];
    if (entry !== 0 && entry !== 1) return null;
    // A minus zero would pass the test above and come out of storage as another number than it went in.
    calendar.push(entry === 1 ? 1 : 0);
  }
  return calendar;
}

function readAnswer(instance: WholeWorksInstance, raw: unknown): WholeWorksAnswer | null {
  if (typeof raw !== 'object' || raw === null) return null;
  try {
    const { runs, trips } = raw as { runs?: unknown; trips?: unknown };
    const line = readCalendar(runs, instance.colours * instance.days);
    const road = readCalendar(trips, instance.regions * instance.days);
    return line && road && { runs: line, trips: road };
  } catch {
    // An object can be made so that reading it throws.
    return null;
  }
}

/** With `keep`, the switches that are on in it stay on and all the others are the engine's to decide. */
function toProblem(instance: WholeWorksInstance, keep?: WholeWorksAnswer): WorksProblem {
  const { days, colours, regions } = instance;
  return {
    kind: 'calendars',
    days,
    colours,
    regions,
    runCost: new Array<number>(colours).fill(instance.runCost),
    tripCost: [...instance.tripCost],
    runsPerDay: new Array<number>(days).fill(instance.runsPerDay),
    tripsPerDay: new Array<number>(days).fill(instance.tripsPerDay),
    orders: instance.orders.map((order) => ({
      colour: order.colour,
      region: order.region,
      cost: Array.from(
        { length: days * days },
        (_, i) => orderCost(instance, order, Math.floor(i / days), i % days) ?? -1
      ),
    })),
    ...(keep?.runs.includes(1) && { keptRuns: [...keep.runs] }),
    ...(keep?.trips.includes(1) && { keptTrips: [...keep.trips] }),
  };
}

const switchesOn = (calendar: readonly number[]): number => calendar.reduce((count, on) => count + on, 0);

/**
 * The decisions of an answer are the switches that are on, in the order of the week: Monday's first, and on every day
 * the line before the road.
 */
const decisions: Decisions<WholeWorksInstance, WholeWorksAnswer> = {
  count: (_instance, answer) => switchesOn(answer.runs) + switchesOn(answer.trips),
  first(instance, answer, k) {
    const { runs, trips } = emptyWeek(instance) as { runs: number[]; trips: number[] };
    let left = k;
    for (let day = 0; day < instance.days; day++) {
      for (const [from, to] of [
        [answer.runs, runs],
        [answer.trips, trips],
      ] as const) {
        for (let at = day; at < from.length && left > 0; at += instance.days) {
          if (from[at] !== 1) continue;
          to[at] = 1;
          left -= 1;
        }
      }
    }
    return { runs, trips };
  },
  // Every order may have its way and another run still pay for itself. Only a week without room for one is closed.
  isOpen({ days, colours, regions, runsPerDay, tripsPerDay }, answer) {
    const room = (calendar: readonly number[], rows: number, limit: number): boolean =>
      Array.from({ length: days }, (_, day) => switchesOn(calendar.filter((_on, at) => at % days === day))).some(
        (used) => used < Math.min(rows, limit)
      );
    return room(answer.runs, colours, runsPerDay) || room(answer.trips, regions, tripsPerDay);
  },
};

const toSolution = (_instance: WholeWorksInstance, answer: WholeWorksAnswer): WorksSolution => ({
  runs: [...answer.runs],
  trips: [...answer.trips],
  make: [],
  ship: [],
});

const fromSolution = (_instance: WholeWorksInstance, solution: WorksSolution): WholeWorksAnswer => ({
  runs: [...solution.runs],
  trips: [...solution.trips],
});

/** The cost of the week; a small whole number, without a unit: the company is made up, and so is its money. */
const format = (value: number, lang: Lang): string => formatNumber(lang, value);

export const model: GameModel<WholeWorksInstance, WholeWorksAnswer, 'works', WholeWorksLevel> = {
  id: 'whole-works',
  module: 'works',
  levels,
  dailyLevel: '4x4',
  generate: (seed, level) => generateCompany(seed, level.company),
  emptyAnswer: emptyWeek,
  readAnswer,
  evaluate,
  better: 'lower',
  format,
  toProblem,
  toSolution,
  fromSolution,
  // hard: a day with too many runs or trips. medium: an order without a way. soft: minus the cost of the week.
  valueOf: (score: EngineScore) => (score.hard === 0 && score.medium === 0 ? 0 - score.soft : null),
  decisions,
  text,
};
