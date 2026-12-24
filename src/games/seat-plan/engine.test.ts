// Seat Plan against the real engine module: the shared contract, and how good its par is.
import { describe, expect, it } from 'vitest';
import { levelOf } from '@/lib/game';
import { createRng } from '@/lib/rng';
import { testGameContract } from '@/lib/testing/gameContract';
import { bestSolve, parSolves, parUnderNode } from '@/lib/testing/par';
import { worthOfBoard } from './generate';
import { model } from './model';
import type { SeatPlanInstance } from './plan';
import { METRES, roomsApart, walking } from './plan';

testGameContract(model, {
  randomAnswer: (instance, rng) => ({ rooms: rng.shuffle(instance.teams.map((_, room) => room)) }),
  // Several hundred random plans for every size.
  boards: 6,
  answers: 60,
  refused: (instance) => [
    { rooms: 'x' },
    { rooms: [0, 0] },
    { rooms: [instance.teams.length] },
    { rooms: [-1] },
    { rooms: [0.5] },
    { rooms: ['0'] },
    { rooms: instance.teams.map((_, room) => room).concat(0) },
  ],
  holds: (_instance, answer, keep) => keep.rooms.every((room, team) => answer.rooms[team] === room),
});

/**
 * The walking of the best plan that has the first teams in the rooms of `kept`, by trying every such plan, turned and
 * mirrored ones too: nothing left out, nothing clever.
 */
function shortest({ teams, walks }: SeatPlanInstance, kept: readonly number[] = []): number {
  const total = teams.length;
  const partners = teams.map((_, team) => walks.filter(([, b]) => b === team));
  const rooms = new Array<number>(total).fill(0);
  let best = Infinity;
  const seat = (team: number, taken: number, soFar: number): void => {
    if (team === total) {
      best = Math.min(best, soFar);
      return;
    }
    for (let room = 0; room < total; room++) {
      if (taken & (1 << room)) continue;
      if (team < kept.length && kept[team] !== room) continue;
      rooms[team] = room;
      let sum = soFar;
      for (const [other, , times] of partners[team]!) sum += times * METRES * roomsApart(rooms[other]!, room);
      seat(team + 1, taken | (1 << room), sum);
    }
  };
  seat(0, 0, 0);
  return best;
}

describe('par', () => {
  it('is the best plan of all, on small and on daily boards', async () => {
    for (const [id, boards] of [
      ['6', 20],
      ['9', 6],
    ] as const) {
      const level = levelOf(model, id);
      for (let k = 0; k < boards; k++) {
        const instance = model.generate(`exact/${k}`, level);
        const { value, answer } = await parUnderNode(model, instance, level);
        expect(value).toBe(walking(instance, answer.rooms));
        expect(value).toBe(shortest(instance));
      }
    }
  });

  it('is the best plan with twelve rooms too, from one of its five seeds', async () => {
    const level = levelOf(model, '12');
    for (let k = 0; k < 6; k++) {
      const instance = model.generate(`exact/${k}`, level);
      const solves = await parSolves(model, instance, level);
      expect(solves).toHaveLength(5);
      expect(bestSolve(solves, model.better).value).toBe(METRES * worthOfBoard(instance).best);
    }
  });

  it('is the best way on, too, from teams that stay where they are', async () => {
    const rng = createRng('from here');
    for (const [id, boards, least] of [
      ['6', 12, 1],
      ['9', 8, 1],
      // Trying out more than eight teams takes too long here.
      ['12', 5, 4],
    ] as const) {
      const level = levelOf(model, id);
      for (let k = 0; k < boards; k++) {
        const instance = model.generate(`exact/${k}`, level);
        const total = instance.teams.length;
        const rooms = rng.shuffle(instance.teams.map((_, room) => room)).slice(0, rng.int(least, total - 1));
        const { value, answer } = await parUnderNode(model, instance, level, undefined, { rooms });
        expect(answer.rooms.slice(0, rooms.length)).toEqual(rooms);
        expect(value, `${id} rooms, ${rooms.length} teams stay`).toBe(shortest(instance, rooms));
      }
    }
  });

  it('leaves the replay something to show', async () => {
    const level = levelOf(model, '9');
    for (let k = 0; k < 10; k++) {
      const [solve] = await parSolves(model, model.generate(`exact/${k}`, level), level);
      expect(solve!.result.bests.length).toBeGreaterThanOrEqual(5);
    }
  });
});
