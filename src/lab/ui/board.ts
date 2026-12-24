// The bridge from the Dispatch game: ?board=<level>:<seed> opens the board the visitor has just played. It is the same
// problem as every other instance here, only small: the least driving with at most so many vehicles.
//
// A drive of the game is a whole number of minutes that no formula of a benchmark set gives, so a board brings its own
// matrix. It is scored like Solomon's set (distance only, a limit on the vehicles); times and drives are counted in
// tenths there, so ten of them are a minute, and the page shows the minutes.
import type { BoardData } from '@/games/dispatch/model';
import { baseline, rulesById, tenthsRules } from '@/lab';
import type { Instance, Problem, Rules } from '@/lab';
import type { ReadBoard } from './lab';
import type { Ready } from './prepare';
import { notLoaded } from './problems';

const { unit } = tenthsRules;

/** The rules a board is scored by: Solomon's, written in whole minutes. */
export const boardRules: Rules = Object.freeze({
  ...tenthsRules,
  decimals: 0 as const,
  formatDistance: (units: number) => String(units / unit),
  formatOutcome: ({ distance }: { distance: number }) => String(distance / unit),
});

/** The rules an open instance is scored by. */
export function rulesOf({ rules, reason }: Pick<Ready, 'rules' | 'reason'>): Rules {
  return reason === 'board' ? boardRules : rulesById(rules);
}

/** A board as an instance that can run. */
export function boardReady(board: BoardData, name: string): Ready {
  const { n, x, y, demand, ready, due, service, capacity, vehicles } = board;
  // The game's map has its y axis downwards, a benchmark file upwards; the map draws the latter.
  const north = y.map((value) => -value);
  const instance: Instance = {
    name,
    set: null,
    format: 'solomon-text',
    n,
    x,
    y: north,
    demand,
    ready,
    due,
    service,
    capacity,
    vehicles,
    horizon: due[0] as number,
    comment: '',
    fingerprint: '',
    warnings: [],
  };
  const inUnits = (minutes: number): number => minutes * unit;
  const problem: Problem = {
    name,
    rules: tenthsRules.id,
    unit,
    objective: tenthsRules.objective,
    n,
    matrix: Int32Array.from(board.matrix, inUnits),
    demand,
    ready: ready.map(inUnits),
    due: due.map(inUnits),
    service: service.map(inUnits),
    capacity,
    vehicles,
    x,
    y: north,
  };
  return { instance, rules: tenthsRules.id, reason: 'board', problem, baseline: baseline(problem) };
}

/** A seed as part of a file name: "dispatch:2026-12-24" and "k3x9qf" both make one. */
export function boardName(level: string, seed: string): string {
  const tidy = `${level}-${seed.replace(/^dispatch:/, '')}`.replace(/[^\p{L}\p{N}-]+/gu, '-');
  return `dispatch-${tidy}`.slice(0, 60);
}

/** The game is loaded when an address asks for one of its boards, and not before. */
export const readBoard: ReadBoard = async (level, seed) => {
  const { readBoardData } = await import('@/games/dispatch/model').catch(notLoaded);
  const board = readBoardData(level, seed);
  return board === null ? null : boardReady(board, boardName(level, seed));
};
