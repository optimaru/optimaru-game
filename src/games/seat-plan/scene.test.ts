import { describe, expect, it } from 'vitest';
import { LOBBY } from './geometry';
import type { SeatPlanInstance } from './plan';
import { endScene, fillScene, sceneOf, shareOf, verdictOf } from './scene';
import { boardText } from './words';

/** Six teams in two rows of rooms:  0 1 2 / 3 4 5. */
const office: SeatPlanInstance = {
  rows: 2,
  teams: [0, 1, 2, 3, 4, 5],
  walks: [
    [0, 1, 9],
    [0, 2, 5],
    [1, 3, 5],
    [2, 4, 2],
    [3, 5, 9],
  ],
  begin: [0, 1, 2, 3, 4, 5],
};
const none = [null, null, null, null, null];

describe('while teams move in', () => {
  it('shows who is there, and the walks of the one that waits', () => {
    const scene = sceneOf(office, [0, 5, LOBBY, null, null, null], 2);
    expect(scene.tiles).toEqual([
      { place: 0, look: 'near' },
      { place: 5, look: 'far' },
      { place: LOBBY, look: 'front' },
      null,
      null,
      null,
    ]);
    expect(scene.lines).toEqual([
      // Nine walks over three rooms: hot, but not what this moment is about.
      { walk: [0, 1, 9], strain: 1, tone: 'faint', note: null },
      // No distance yet: how often it is.
      { walk: [0, 2, 5], strain: null, tone: 'front', note: '5\u00d7' },
      null,
      null,
      null,
    ]);
  });

  it('measures the walks of the one that waits once it is held over a room', () => {
    const { lines } = sceneOf(office, [0, 5, 1, null, null, null], 2);
    expect(lines[1]).toEqual({ walk: [0, 2, 5], strain: 0, tone: 'front', note: '5\u00d7' });
    const far = sceneOf(office, [0, 5, 2, null, null, null], 2);
    expect(far.lines[1]!.strain).toBeCloseTo(5 / 9);
  });
});

describe('a whole plan', () => {
  it('marks the few worst lines with their metres', () => {
    // 9 walks x 3 rooms, 5 x 2, 5 x 2, 2 x 1, 9 x 2.
    const scene = sceneOf(office, [0, 5, 2, 3, 1, 4], null);
    expect(scene.tiles.every((tile) => tile?.look === 'plain')).toBe(true);
    expect(scene.lines.map((line) => line?.note)).toEqual(['270 m', '100 m', '100 m', null, null]);
    expect(scene.lines.map((line) => line?.strain)).toEqual([1, 5 / 9, 5 / 9, 0, 0]);
  });

  it('is calm where everybody sits next door', () => {
    // Every pair of this office side by side: 0-1, 0-2, 1-3, 2-4 and 3-5.
    const scene = sceneOf(office, [1, 2, 0, 5, 3, 4], null);
    expect(scene.lines.map((line) => line?.strain)).toEqual([0, 0, 0, 0, 0]);
    expect(scene.lines.map((line) => line?.note)).toEqual(none);
  });

  it('marks three lines at most', () => {
    const busy: SeatPlanInstance = {
      ...office,
      walks: [
        [0, 5, 9],
        [1, 3, 9],
        [2, 3, 9],
        [1, 5, 9],
        [2, 4, 9],
      ],
    };
    const { lines } = sceneOf(busy, [0, 1, 2, 3, 4, 5], null);
    expect(lines.map((line) => line?.note)).toEqual(['270 m', '180 m', '270 m', null, null]);
  });
});

describe('optimaru going on from here', () => {
  const nameOf = (team: number): string => 'ABCDEF'[team]!;
  const share = (scene: ReturnType<typeof fillScene>): string | null => shareOf(boardText.en, scene, nameOf);

  it('leaves the teams that have a room, and shows whose the others are', () => {
    // Three teams have moved in, and nobody has been anywhere else.
    const scene = fillScene(office, [0, 1, 2], 3, [0, 1, 2, 4, 5, 3]);
    expect(scene.tiles.map((tile) => tile?.place)).toEqual([0, 1, 2, 4, 5, 3]);
    expect(scene.tiles.map((tile) => tile?.look)).toEqual(['plain', 'plain', 'plain', 'theirs', 'theirs', 'theirs']);
    expect(scene).toMatchObject({ kept: 3, last: null, before: [null, null, null, null, null, null] });
    expect(scene.lines.every((line) => line?.tone === 'plain')).toBe(true);
    expect(share(scene)).toBe("Yours up to C, then optimaru's");
  });

  it('says where the player had the others, and which team is the last that stays', () => {
    const scene = fillScene(office, [0, 1, 2, 3, 4, 5], 3, [0, 1, 2, 4, 3, 5]);
    expect(scene.last).toBe(2);
    // Team 3 was in room 3, team 4 in room 4. Team 5 is optimaru's too, in the room it had.
    expect(scene.before).toEqual([null, null, null, 3, 4, null]);
    expect(scene.tiles[5]).toEqual({ place: 5, look: 'theirs' });
    expect(share(scene)).toBe("Yours up to C, then optimaru's \u00b7 dashed: before");
  });

  it('turns the plan towards the player\u2019s as long as nobody who stays has to move', () => {
    const mine = [0, 1, 2, 3, 4, 5];
    // The player's own plan mirrored: with nobody kept it is the same plan.
    const mirrored = [2, 1, 0, 5, 4, 3];
    const free = fillScene(office, mine, 0, mirrored);
    expect(free.tiles.map((tile) => tile?.place)).toEqual(mine);
    expect(free.before.every((team) => team === null)).toBe(true);
    expect(free.last).toBeNull();
    expect(share(free)).toBe("All of it is optimaru's");
    // With the first team in a corner no turn is left.
    const kept = fillScene(office, mine, 1, [0, 4, 5, 1, 2, 3]);
    expect(kept.tiles.map((tile) => tile?.place)).toEqual([0, 4, 5, 1, 2, 3]);
  });

  it('is the player\u2019s plan when all of it stays', () => {
    const mine = [0, 1, 2, 3, 4, 5];
    const scene = fillScene(office, mine, 6, mine);
    expect(scene.tiles).toEqual(sceneOf(office, mine, null).tiles);
    expect(scene).toMatchObject({ last: null, before: [null, null, null, null, null, null] });
    expect(share(scene)).toBeNull();
  });
});

describe('the end', () => {
  const mine = [0, 1, 2, 3, 4, 5];

  it('shows the player\u2019s plan as long as there is no other', () => {
    const scene = endScene(office, mine, null, 'both');
    expect(scene).toMatchObject({ whose: 'mine', moved: null, before: [null, null, null, null, null, null] });
    expect(scene.tiles.map((tile) => tile?.place)).toEqual(mine);
  });

  it('turns optimaru\u2019s plan until it agrees with the player\u2019s, and marks who sits elsewhere', () => {
    // The player's plan mirrored, with teams 3 and 4 in each other's room.
    const rival = [2, 1, 0, 4, 5, 3];
    const scene = endScene(office, mine, rival, 'both');
    expect(scene.whose).toBe('theirs');
    expect(scene.tiles.map((tile) => tile?.place)).toEqual([0, 1, 2, 4, 3, 5]);
    expect(scene.tiles.map((tile) => tile?.look)).toEqual(['plain', 'plain', 'plain', 'theirs', 'theirs', 'plain']);
    expect(scene.moved).toBe(2);
    // In room 3 the player had team 3, in room 4 team 4.
    expect(scene.before).toEqual([null, null, null, 3, 4, null]);
  });

  it('shows one plan alone without the other one\u2019s marks', () => {
    const rival = [0, 1, 2, 4, 3, 5];
    const alone = endScene(office, mine, rival, 'rival');
    expect(alone.whose).toBe('theirs');
    expect(alone.tiles.every((tile) => tile?.look === 'plain')).toBe(true);
    expect(alone.before.every((team) => team === null)).toBe(true);
    const own = endScene(office, mine, rival, 'mine');
    expect(own.whose).toBe('mine');
    expect(own.moved).toBe(2);
    expect(own.tiles.map((tile) => tile?.place)).toEqual(mine);
  });

  it('compares only the teams of an unfinished plan that have a room', () => {
    const scene = endScene(office, [0, 1], [0, 2, 1, 3, 4, 5], 'both');
    expect(scene.moved).toBe(1);
    expect(scene.before).toEqual([null, 1, null, null, null, null]);
    expect(scene.tiles.map((tile) => tile?.look)).toEqual(['plain', 'theirs', 'plain', 'plain', 'plain', 'plain']);
    // The player's own side then shows the rooms it has, and no more.
    expect(endScene(office, [0, 1], [0, 2, 1, 3, 4, 5], 'mine').tiles.slice(2)).toEqual([null, null, null, null]);
  });

  it('says how the two plans compare', () => {
    const say = (theirs: number[] | null, show: 'both' | 'mine' | 'rival', own = mine): string | null =>
      verdictOf(boardText.en, endScene(office, own, theirs, show));
    // Teams 4 and 5 in each other's room: 110 m less.
    const better = [0, 1, 2, 3, 5, 4];
    expect(say(better, 'both')).toBe('2 teams sit elsewhere \u00b7 dashed: your plan');
    expect(say(better, 'rival')).toBe('2 teams sit elsewhere');
    expect(say(better, 'mine')).toBeNull();
    expect(say(null, 'both')).toBeNull();
    expect(say([2, 1, 0, 5, 4, 3], 'both')).toBe('The same plan');
    // To somebody who gets the picture it is not \u201cyour\u201d plan.
    expect(verdictOf(boardText.en, endScene(office, mine, better, 'both'), boardText.en.dashedMine)).toBe(
      '2 teams sit elsewhere \u00b7 dashed: my plan'
    );
    // Teams 1 and 3 in each other's room walk 510 m as well.
    expect(say([0, 3, 2, 1, 4, 5], 'both')).toBe('Another plan, just as short \u00b7 dashed: your plan');
    // Every pair next door: nothing can be shorter, and the page may say so once it has looked.
    const best = [1, 2, 0, 5, 3, 4];
    expect(say(best, 'both', best)).toBe('The same plan \u00b7 No plan is shorter');
    expect(say(best, 'mine', best)).toBe('No plan is shorter');
    expect(say(mine, 'both', best)).toMatch(/ \u00b7 No plan is shorter \u00b7 dashed: your plan$/);
    expect(endScene(office, best, null, 'both').shortest).toBe(false);
    // A plan that is not finished is not as good as anything.
    expect(endScene(office, [0, 1], [0, 1, 2, 3, 4, 5], 'both').asGood).toBe(false);
  });
});
