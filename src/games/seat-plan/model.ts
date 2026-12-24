// Seat Plan: teams move into the rooms of an office floor, one team to a room, and some pairs of teams walk to each
// other all day. The plan with the least walking wins (the quadratic assignment problem).
//
// plan.ts says what a plan is and how it is measured, generate.ts makes the boards; here they meet the engine.
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';
import type { EngineScore, QapProblem, QapSolution } from '@/lib/engine/types';
import type { Evaluation, GameModel, Level } from '@/lib/game';
import type { BoardRules } from './generate';
import { generate } from './generate';
import type { SeatPlanAnswer, SeatPlanInstance } from './plan';
import { COLUMNS, METRES, roomsApart, walking } from './plan';
import { text } from './text';

export interface SeatPlanLevel extends Level, BoardRules {}

// Par against the shortest plan of all, which generate.ts proves, on 300 boards of each size. 6 rooms: 2,000 steps find
// it on every board. 9 rooms: one seed misses it on 2 boards, with 10,000 steps as with 20,000, and two seeds on none.
// 12 rooms, 100,000 steps: one seed finds it on 247 boards, three on 297, five on all. CPU time 2, 36 and 300 ms.
const levels: readonly SeatPlanLevel[] = [
  {
    id: '6',
    rows: 2,
    walks: [9, 9, 5, 5, 5, 2, 2, 2],
    merits: { behind: [5, 30], bySwaps: [1, 75], byPairs: 75 },
    parSteps: 5_000,
    label: { en: '6 rooms', ko: '방 6개' },
  },
  {
    id: '9',
    rows: 3,
    walks: [9, 9, 9, 5, 5, 5, 5, 2, 2, 2, 2, 2],
    merits: { behind: [5, 25], bySwaps: [1, 50], byPairs: 50 },
    parSteps: 20_000,
    parSeeds: 3,
    label: { en: '9 rooms', ko: '방 9개' },
  },
  {
    id: '12',
    rows: 4,
    walks: [9, 9, 9, 9, 5, 5, 5, 5, 5, 5, 2, 2, 2, 2, 2, 2, 2],
    merits: { behind: [5, 30], bySwaps: [1, 50], byPairs: 25 },
    parSteps: 100_000,
    parSeeds: 5,
    label: { en: '12 rooms', ko: '방 12개' },
  },
];

// ---------------------------------------------------------------------------------------------------------
// Scoring and the engine

function evaluate(instance: SeatPlanInstance, { rooms }: SeatPlanAnswer): Evaluation {
  const total = instance.teams.length;
  const valid = isPlan(instance, rooms);
  if (!valid) {
    return {
      complete: false,
      valid: false,
      value: null,
      broken: [{ rule: 'taken', text: { en: 'Two teams are in one room.', ko: '한 방에 두 팀이 있습니다.' } }],
    };
  }
  return {
    complete: rooms.length === total,
    valid: true,
    value: walking(instance, rooms),
    broken: [],
    progress: { done: rooms.length, total },
  };
}

/** True for a list of different rooms of the floor, no more than there are teams. */
function isPlan(instance: SeatPlanInstance, rooms: readonly unknown[]): boolean {
  const total = instance.teams.length;
  if (rooms.length > total) return false;
  const taken = new Set<unknown>();
  // Not every(): it passes over the holes of a list.
  for (let team = 0; team < rooms.length; team++) {
    const room = rooms[team];
    if (typeof room !== 'number' || !Number.isInteger(room) || room < 0 || room >= total || taken.has(room)) {
      return false;
    }
    taken.add(room);
  }
  return true;
}

function readAnswer(instance: SeatPlanInstance, raw: unknown): SeatPlanAnswer | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const rooms = (raw as { rooms?: unknown }).rooms;
  return Array.isArray(rooms) && isPlan(instance, rooms) ? { rooms: [...(rooms as number[])] } : null;
}

/**
 * The engine's facility k is the team that is in room k in the plan `begin`, so that the layout it starts from
 * (facility k at location k) is that plan. It adds up flow times distance over the ordered pairs (k, l) and (l, k): the
 * half of the matrix below the diagonal is left empty, and a pair counts once, as it does here.
 *
 * The teams that have a room in `keep` stay there.
 */
function toProblem({ rows, walks, begin }: SeatPlanInstance, keep?: SeatPlanAnswer): QapProblem {
  const size = rows * COLUMNS;
  const flow = new Array<number>(size * size).fill(0);
  for (const [a, b, times] of walks) {
    const [k, l] = [begin[a] as number, begin[b] as number];
    flow[Math.min(k, l) * size + Math.max(k, l)] = times;
  }
  const distance: number[] = [];
  for (let a = 0; a < size; a++) for (let b = 0; b < size; b++) distance.push(METRES * roomsApart(a, b));
  if (!keep || keep.rooms.length === 0) return { size, flow, distance };
  const fixed = new Array<number>(size).fill(-1);
  keep.rooms.forEach((room, team) => {
    fixed[begin[team] as number] = room;
  });
  return { size, flow, distance, fixed };
}

function format(value: number, lang: Lang): string {
  return `${formatNumber(lang, value)} m`;
}

export const model: GameModel<SeatPlanInstance, SeatPlanAnswer, 'qap', SeatPlanLevel> = {
  id: 'seat-plan',
  module: 'qap',
  levels,
  dailyLevel: '9',
  generate,
  emptyAnswer: () => ({ rooms: [] }),
  readAnswer,
  evaluate,
  better: 'lower',
  format,
  toProblem,
  toSolution({ begin }, { rooms }): QapSolution {
    const location = new Array<number>(begin.length).fill(0);
    begin.forEach((facility, team) => {
      location[facility] = rooms[team] as number;
    });
    return { location };
  },
  fromSolution: ({ begin }, { location }): SeatPlanAnswer => ({
    rooms: begin.map((facility) => location[facility] as number),
  }),
  // The engine counts metres as a cost: its soft score is minus the walking.
  valueOf: (score: EngineScore) => (score.hard === 0 && score.medium === 0 ? 0 - score.soft : null),
  // Every team is one decision, in the order in which they move in.
  decisions: {
    count: (_instance, { rooms }) => rooms.length,
    first: (_instance, { rooms }, k) => ({ rooms: rooms.slice(0, k) }),
  },
  text,
};
