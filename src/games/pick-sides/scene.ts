// What there is to see on the board at one moment: where each person's chip stands and how it looks, and which
// rivalries are drawn and how. Board.tsx turns it into elements and paint.ts into a picture; both take the positions
// from geometry.ts.
import type { Lang } from '@/i18n';
import { signed } from '@/lib/format';
import type { PickSidesInstance, Rivalry, Side } from './model';
import { LEFT, RIGHT, WAITING, isPeak, mostPoints, pointsApart, pointsOf, pointsWithin, turnedTowards } from './model';
import { boardText } from './words';

/**
 * 'apart' scores, 'clash' is lost; 'open' leads from the person who is asked to a rival who has a team, 'later' to one
 * who is still waiting.
 */
export type LineKind = 'apart' | 'clash' | 'open' | 'later';

export interface LineLook {
  rivalry: Rivalry;
  kind: LineKind;
  /** 'lit' stands out, 'faint' steps back behind what is lit. */
  tone: 'plain' | 'lit' | 'faint';
  /** Whose teams it is between: the player's, or optimaru's when it has decided about one of the two people. */
  by: 'mine' | 'theirs';
}

export interface ChipLook {
  /** -1 left, 0 in the middle, 1 right. */
  place: number;
  /** 'mine' and 'theirs': who decided. 'moved': optimaru did, and has this person on the other team than the player. */
  look: 'waiting' | 'asked' | 'mine' | 'theirs' | 'moved';
}

export interface Scene {
  /** The teams as drawn. */
  side: readonly Side[];
  chips: readonly ChipLook[];
  lines: readonly LineLook[];
}

export function placeOf(team: Side): -1 | 0 | 1 {
  return team === WAITING ? 0 : team === LEFT ? -1 : 1;
}

/** Per rivalry: the side on which its two people are together, 0 when they are apart or one of them has no team. */
export function sidesOf(instance: PickSidesInstance, side: readonly Side[]): Array<-1 | 0 | 1> {
  return instance.rivalries.map(([a, b]) => (side[a] === side[b] ? placeOf(side[a] as Side) : 0));
}

function touches([a, b]: Rivalry, person: number | null): boolean {
  return a === person || b === person;
}

/**
 * The board in play. `asked`: whom the board is asking about (while that person is dragged, `side` has them where the
 * drag would leave them already). `lit`: whose rivalries stand out.
 */
export function playScene(
  instance: PickSidesInstance,
  side: readonly Side[],
  asked: number | null,
  lit: number | null
): Scene {
  const lines: LineLook[] = [];
  for (const rivalry of instance.rivalries) {
    const [a, b] = rivalry;
    const mine = touches(rivalry, lit);
    if (side[a] !== WAITING && side[b] !== WAITING) {
      const kind = side[a] === side[b] ? 'clash' : 'apart';
      // Arcs run close beside each other: those of the person in front can be followed when the others step back.
      const back = asked !== null || (kind === 'clash' && lit !== null);
      lines.push({ rivalry, kind, tone: mine ? 'lit' : back ? 'faint' : 'plain', by: 'mine' });
    } else if (mine && asked !== null) {
      const other = a === asked ? b : a;
      lines.push({ rivalry, kind: side[other] === WAITING ? 'later' : 'open', tone: 'lit', by: 'mine' });
    }
  }
  const chips = side.map((team, person): ChipLook => ({
    place: placeOf(team),
    look: person === asked ? 'asked' : team === WAITING ? 'waiting' : 'mine',
  }));
  return { side, chips, lines };
}

/**
 * The board of an attempt that is over. The engine's teams are turned to agree with the player's as far as they can;
 * who still stands on the other side is who would have to switch, and the rivalries that change with them are lit.
 */
export function endScene(
  instance: PickSidesInstance,
  mine: readonly Side[],
  rival: readonly Side[] | null,
  show: 'both' | 'mine' | 'rival'
): Scene {
  if (rival === null || show === 'mine') return playScene(instance, mine, null, null);
  const side = turnedTowards(rival, mine);
  const moved = side.map((team, person) => mine[person] !== WAITING && mine[person] !== team);
  const compare = show === 'both' && moved.includes(true);
  const lines = instance.rivalries.map((rivalry): LineLook => {
    const [a, b] = rivalry;
    // A rivalry changes when exactly one of the two switches.
    const changes = moved[a] !== moved[b];
    return {
      rivalry,
      kind: side[a] === side[b] ? 'clash' : 'apart',
      tone: !compare ? 'plain' : changes ? 'lit' : 'faint',
      by: 'theirs',
    };
  });
  const chips = side.map((team, person): ChipLook => ({
    place: placeOf(team),
    look: show === 'both' && moved[person] ? 'moved' : 'theirs',
  }));
  return { side, chips, lines };
}

/**
 * "Optimize from here": the player's teams as far as they stay (`keep`), and around them the rest as optimaru decides
 * it, or still undecided while it works. `mine` is the player's own answer: whoever stands elsewhere now is marked.
 */
export function fillScene(
  instance: PickSidesInstance,
  mine: readonly Side[],
  keep: readonly Side[],
  filled: readonly Side[]
): Scene {
  // When nobody stays, the two teams have no names, and the player's are as good as any.
  const side = keep.every((team) => team === WAITING) ? turnedTowards(filled, mine) : filled;
  const stays = (person: number): boolean => keep[person] !== WAITING;
  const lines = instance.rivalries.flatMap((rivalry): LineLook[] => {
    const [a, b] = rivalry;
    if (side[a] === WAITING || side[b] === WAITING) return [];
    const kind = side[a] === side[b] ? 'clash' : 'apart';
    return [{ rivalry, kind, tone: 'plain', by: stays(a) && stays(b) ? 'mine' : 'theirs' }];
  });
  const chips = side.map((team, person): ChipLook => {
    const elsewhere = mine[person] !== WAITING && mine[person] !== team;
    const look = team === WAITING ? 'waiting' : stays(person) ? 'mine' : elsewhere ? 'moved' : 'theirs';
    return { place: placeOf(team), look };
  });
  return { side, chips, lines };
}

/** Who stands on another team in the engine's answer than in the player's, both drawn on the same board. */
export function movedPeople(mine: readonly Side[], rival: readonly Side[]): number[] {
  const side = turnedTowards(rival, mine);
  return side.flatMap((team, person) => (mine[person] !== WAITING && mine[person] !== team ? [person] : []));
}

/** The strip over the board: what each team loses to rivals who share it, and in the middle what there is to say. */
export interface Strip {
  lost: readonly [number, number];
  middle: string;
}

/** `rival` is there once the attempt is over and the engine's answer may be seen, on its own or with the player's. */
export function stripOf(
  lang: Lang,
  instance: PickSidesInstance,
  mine: readonly Side[],
  rival: readonly Side[] | null,
  show: 'both' | 'mine' | 'rival'
): Strip {
  const t = boardText[lang];
  const front = rival === null || show === 'mine' ? mine : turnedTowards(rival, mine);
  const points = pointsApart(instance, front);
  const lost = [pointsWithin(instance, front, LEFT), pointsWithin(instance, front, RIGHT)] as const;
  const all = pointsOf(instance);
  if (rival === null || show === 'mine') return { lost, middle: t.kept(points, all) };

  const best = points === mostPoints(instance);
  const others = movedPeople(mine, rival).length;
  const more = points - pointsApart(instance, mine);
  // An unfinished answer has nothing to compare, and on its way to the last one the engine has worse ones to show.
  if (show === 'rival' || mine.includes(WAITING) || more < 0)
    return { lost, middle: best ? t.most(points, all) : t.kept(points, all) };
  if (others === 0) return { lost, middle: best ? t.sameAndBest : t.same };
  if (more === 0) return { lost, middle: t.otherSplit };
  return { lost, middle: t.moved(others, signed(more), isPeak(instance, mine)) };
}
