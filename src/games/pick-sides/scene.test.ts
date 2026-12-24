import { describe, expect, it } from 'vitest';
import type { PickSidesInstance, Side } from './model';
import { LEFT, RIGHT, WAITING } from './model';
import type { Scene } from './scene';
import { endScene, fillScene, playScene, stripOf } from './scene';

const _ = WAITING;
const L = LEFT;
const R = RIGHT;

/** Five people, 14 points in all. The best split has 12: 0 and 2 against 1, 3 and 4. */
const five: PickSidesInstance = {
  people: [0, 1, 2, 3, 4],
  rivalries: [
    [0, 1, 3],
    [0, 2, 1],
    [0, 3, 2],
    [1, 2, 3],
    [2, 3, 2],
    [2, 4, 2],
    [3, 4, 1],
  ],
};
const best: Side[] = [L, R, L, R, R];
/** One point less: 4 is on the wrong team. */
const mine: Side[] = [L, R, L, R, L];
/** Three points less, and nobody can repair it alone: 0 and 3 have to change places. */
const stuck: Side[] = [L, L, R, R, L];

const looks = (scene: Scene): string => scene.chips.map(({ look }) => look).join(' ');
const line = (scene: Scene, a: number, b: number) =>
  scene.lines.find(({ rivalry }) => rivalry[0] === a && rivalry[1] === b);

describe('the board in play', () => {
  it('shows the rivalries of whoever is asked, and those that are settled behind them', () => {
    const scene = playScene(five, [L, R, _, _, _], 2, 2);
    expect(looks(scene)).toBe('mine mine asked waiting waiting');
    expect(line(scene, 0, 1)).toMatchObject({ kind: 'apart', tone: 'faint', by: 'mine' });
    expect(line(scene, 1, 2)).toMatchObject({ kind: 'open', tone: 'lit' });
    expect(line(scene, 2, 4)).toMatchObject({ kind: 'later', tone: 'lit' });
    // Neither of the two is asked: nothing to see yet.
    expect(line(scene, 0, 3)).toBeUndefined();
  });

  it('shows every rivalry once everybody has a team', () => {
    const scene = playScene(five, mine, null, null);
    expect(scene.lines).toHaveLength(five.rivalries.length);
    expect(line(scene, 0, 2)).toMatchObject({ kind: 'clash', tone: 'plain' });
    expect(line(scene, 0, 3)).toMatchObject({ kind: 'apart', tone: 'plain' });
  });

  it('brings out the arcs of the person in front, which run close beside those of others', () => {
    const scene = playScene(five, mine, null, 4);
    expect(line(scene, 2, 4)).toMatchObject({ kind: 'clash', tone: 'lit' });
    expect(line(scene, 0, 2)).toMatchObject({ kind: 'clash', tone: 'faint' });
    expect(line(scene, 0, 3)).toMatchObject({ kind: 'apart', tone: 'plain' });
  });
});

describe("optimaru's answer over the player's", () => {
  it('is turned to agree with it, and marks who stands elsewhere', () => {
    const mirrored = best.map((team): Side => (team === L ? R : L));
    for (const rival of [best, mirrored]) {
      const scene = endScene(five, mine, rival, 'both');
      expect(scene.side).toEqual(best);
      expect(looks(scene)).toBe('theirs theirs theirs theirs moved');
      // What changes with them stands out, the rest steps back.
      expect(line(scene, 2, 4)).toMatchObject({ kind: 'apart', tone: 'lit', by: 'theirs' });
      expect(line(scene, 3, 4)).toMatchObject({ kind: 'clash', tone: 'lit' });
      expect(line(scene, 0, 1)).toMatchObject({ kind: 'apart', tone: 'faint' });
    }
  });

  it('marks nobody in the single views, nor when the two are the same', () => {
    expect(looks(endScene(five, mine, best, 'mine'))).toBe('mine mine mine mine mine');
    expect(looks(endScene(five, mine, best, 'rival'))).toBe('theirs theirs theirs theirs theirs');
    const same = endScene(five, best, best, 'both');
    expect(looks(same)).toBe('theirs theirs theirs theirs theirs');
    expect(same.lines.every(({ tone }) => tone === 'plain')).toBe(true);
  });

  it('has nothing to say about those the player has not decided about', () => {
    expect(looks(endScene(five, [L, R, _, _, L], best, 'both'))).toBe('theirs theirs theirs theirs moved');
  });
});

describe('optimizing from here', () => {
  it('keeps what the player decided in their colour and adds the rest', () => {
    const keep: Side[] = [L, R, _, _, _];
    const scene = fillScene(five, keep, keep, best);
    expect(looks(scene)).toBe('mine mine theirs theirs theirs');
    expect(line(scene, 0, 1)).toMatchObject({ kind: 'apart', by: 'mine' });
    expect(line(scene, 0, 2)).toMatchObject({ kind: 'clash', by: 'theirs' });
    expect(line(scene, 2, 3)).toMatchObject({ kind: 'apart', by: 'theirs' });
  });

  it('is the unfinished board while the engine works', () => {
    const keep: Side[] = [L, R, _, _, _];
    const scene = fillScene(five, keep, keep, keep);
    expect(looks(scene)).toBe('mine mine waiting waiting waiting');
    expect(scene.lines).toHaveLength(1);
  });

  it('marks whoever the player had on the other team', () => {
    expect(looks(fillScene(five, mine, [L, R, L, _, _], best))).toBe('mine mine mine theirs moved');
  });

  it("is turned the player's way when nobody stays", () => {
    const mirrored = best.map((team): Side => (team === L ? R : L));
    expect(fillScene(five, mine, [_, _, _, _, _], mirrored).side).toEqual(best);
    // With somebody who stays the teams are given.
    expect(fillScene(five, mine, [L, _, _, _, _], best).side).toEqual(best);
  });
});

describe('the strip over the board', () => {
  const says = (...input: [readonly Side[], readonly Side[] | null, 'both' | 'mine' | 'rival']) =>
    stripOf('en', five, ...input).middle;

  it('counts what is kept apart, and what each team loses', () => {
    expect(stripOf('en', five, mine, null, 'both')).toEqual({ lost: [1 + 2, 0], middle: '11 of 14 kept apart' });
    expect(stripOf('ko', five, mine, null, 'both').middle).toBe('14점 중 11점');
  });

  it('says what it takes to get from one answer to the other', () => {
    expect(says(mine, best, 'both')).toBe('1 switches sides: +1');
    expect(says([L, L, L, R, L], best, 'both')).toBe('2 switch sides: +7');
    expect(says(stuck, best, 'both')).toBe('2 switch at once: +3');
    // Of optimaru's answer alone it says how good it is: this page has checked it against all others.
    expect(says(mine, best, 'rival')).toBe('12 of 14, the most possible');
    expect(says(mine, best, 'mine')).toBe('11 of 14 kept apart');
  });

  it('says when there is nothing better, and no more than it knows otherwise', () => {
    expect(says(best, best, 'both')).toBe('No split does better');
    // The same two teams, but not the best ones there are.
    expect(says(mine, mine, 'both')).toBe('The same two teams');
    // On its way to the last answer the engine has worse ones, and an unfinished answer has nothing to compare.
    expect(says(best, mine, 'both')).toBe('11 of 14 kept apart');
    expect(says([L, _, _, _, _], best, 'both')).toBe('12 of 14, the most possible');
  });
});
