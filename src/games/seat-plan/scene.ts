// What the board shows, as data: where every tile stands and how it looks, and how strongly each line is drawn.
// Board.tsx turns it into elements and paint.ts into a picture.
import { isShortest } from './generate';
import type { Place } from './geometry';
import { LOBBY } from './geometry';
import type { SeatPlanInstance, Walk } from './plan';
import { METRES, metresOf, roomsApart, turnedTowards, walking } from './plan';
import type { BoardText } from './words';

/**
 * 'front': the team the board is about right now. 'near': it walks to that team. 'far': it does not. 'theirs': the room
 * is optimaru's choice, where the player had the team in another one or in none.
 */
export type Look = 'plain' | 'front' | 'near' | 'far' | 'theirs';

export interface Tile {
  place: Place;
  look: Look;
}

export interface Line {
  walk: Walk;
  /** How much of its walking a better plan could save: 0 for a pair next door, 1 for a lot. Null without a distance. */
  strain: number | null;
  tone: 'plain' | 'front' | 'faint';
  /** What is written on the line, if anything. */
  note: string | null;
}

export interface Scene {
  /** By team; null for a team that is not here yet. */
  tiles: (Tile | null)[];
  /** The lines between teams that are here, by their place in the instance's walks; null for the others. */
  lines: (Line | null)[];
}

/** From here on a pair walks far enough beyond the next room to be marked, in metres a day... */
const WORTH_A_NOTE = 5 * METRES;
/** ...but only the worst few, so the picture stays calm. */
const MOST_NOTES = 3;
/** A line that costs this much more than next door is as hot as they get. */
const HOTTEST = 9 * METRES;

export const times = (walks: number): string => `${walks}\u00d7`;
export const metres = (value: number): string => `${value} m`;

/** What a pair walks beyond the least it could: the next room. */
function beyond([a, b, walks]: Walk, places: readonly (Place | null)[]): number {
  return walks * METRES * (roomsApart(places[a] as number, places[b] as number) - 1);
}

/** A plan, whole or not. `places` holds a place for every team that is here, and null for the others. */
export function sceneOf(instance: SeatPlanInstance, places: readonly (Place | null)[], front: number | null): Scene {
  const here = (team: number): boolean => (places[team] ?? null) !== null;
  const partners = new Set<number>();
  if (front !== null) {
    for (const [a, b] of instance.walks) {
      if (a === front) partners.add(b);
      if (b === front) partners.add(a);
    }
  }
  const settled = instance.walks.filter(([a, b]) => here(a) && here(b) && places[a] !== LOBBY && places[b] !== LOBBY);
  const worst = settled
    .filter((walk) => beyond(walk, places) >= WORTH_A_NOTE)
    .sort((one, other) => beyond(other, places) - beyond(one, places))
    .slice(0, MOST_NOTES);
  return {
    tiles: instance.teams.map((_, team) => {
      if (!here(team)) return null;
      const look = front === null ? 'plain' : team === front ? 'front' : partners.has(team) ? 'near' : 'far';
      return { place: places[team] as Place, look };
    }),
    lines: instance.walks.map((walk): Line | null => {
      const [a, b, walks] = walk;
      if (!here(a) || !here(b)) return null;
      const inFront = a === front || b === front;
      return {
        walk,
        strain: settled.includes(walk) ? Math.min(1, beyond(walk, places) / HOTTEST) : null,
        tone: front === null ? 'plain' : inFront ? 'front' : 'faint',
        note: inFront
          ? times(walks)
          : front === null && worst.includes(walk)
            ? metres(metresOf(walk, placed(places)))
            : null,
      };
    }),
  };
}

const placed = (places: readonly (Place | null)[]): number[] => places.map((place) => place ?? LOBBY);

/** Two plans in one picture: optimaru's teams in the rooms, and on their old rooms who was there before. */
interface Comparison extends Scene {
  /** By room: the team the player had there, where optimaru has another one. */
  before: (number | null)[];
}

export interface FillScene extends Comparison {
  /**
   * How many teams stay where the player put them: the first ones that moved in. All the others are optimaru's, and so
   * is every line that leads to one of them.
   */
  kept: number;
  /** The last team that stays, when the player has seated more than that. */
  last: number | null;
}

/** "Optimize from here": the player's first teams where they are, and the others where optimaru puts them. */
export function fillScene(
  instance: SeatPlanInstance,
  mine: readonly number[],
  kept: number,
  answer: readonly number[]
): FillScene {
  const rooms = turnedTowards(answer, mine, instance.rows, kept);
  const scene = sceneOf(instance, rooms, null);
  const before = new Array<number | null>(rooms.length).fill(null);
  for (let team = kept; team < rooms.length; team++) {
    const [room, had] = [rooms[team] as number, mine[team]];
    scene.tiles[team] = { place: room, look: 'theirs' };
    if (had !== undefined && had !== room) before[had] = team;
  }
  return { ...scene, before, kept, last: kept > 0 && kept < mine.length ? kept - 1 : null };
}

/** What the strip says of it; null where all of it is the player's. */
export function shareOf(
  t: BoardText,
  { kept, before, tiles }: FillScene,
  nameOf: (team: number) => string
): string | null {
  if (kept === tiles.length) return null;
  const said = [kept === 0 ? t.allTheirs : t.upTo(nameOf(kept - 1))];
  if (before.some((team) => team !== null)) said.push(t.dashedBefore);
  return said.join(' \u00b7 ');
}

export interface EndScene extends Comparison {
  /** Whose plan it is. */
  whose: 'mine' | 'theirs';
  /** How many of the player's teams optimaru has in other rooms; null without an answer of optimaru's. */
  moved: number | null;
  /** Both plans are whole and take the same walking. */
  asGood: boolean;
  /** The player's plan is at least as good as optimaru's, and this page has checked that no plan is better. */
  shortest: boolean;
}

/** The board once the attempt is over: the player's plan, or optimaru's turned to agree with it as well as it can. */
export function endScene(
  instance: SeatPlanInstance,
  mine: readonly number[],
  rival: readonly number[] | null,
  show: 'both' | 'mine' | 'rival'
): EndScene {
  const total = instance.teams.length;
  const before = new Array<number | null>(total).fill(null);
  const theirs = rival && turnedTowards(rival, mine, instance.rows);
  const movers = theirs ? mine.flatMap((room, team) => (theirs[team] === room ? [] : [team])) : [];
  const lead = theirs && mine.length === total ? walking(instance, theirs) - walking(instance, mine) : -1;
  const compared = {
    before,
    moved: theirs && movers.length,
    asGood: lead === 0,
    shortest: lead >= 0 && isShortest(instance, mine),
  };
  if (!theirs || show === 'mine') {
    const places = instance.teams.map((_, team) => mine[team] ?? null);
    return { ...sceneOf(instance, places, null), whose: 'mine', ...compared };
  }
  const scene = sceneOf(instance, theirs, null);
  if (show === 'both') {
    for (const team of movers) {
      before[mine[team] as number] = team;
      scene.tiles[team] = { place: theirs[team] as number, look: 'theirs' };
    }
  }
  return { ...scene, whose: 'theirs', ...compared };
}

/**
 * What the strip says of the two plans; null where there is nothing to say. `dashed` explains the tags in the rooms: the
 * player reads another word for them than somebody who gets the picture.
 */
export function verdictOf(t: BoardText, end: EndScene, dashed: string = t.dashed): string | null {
  const { whose, moved, asGood, shortest, before } = end;
  const said: string[] = [];
  if (whose === 'theirs' && moved !== null) said.push(moved === 0 ? t.samePlan : asGood ? t.asGood : t.moved(moved));
  if (shortest) said.push(t.shortest);
  if (before.some((team) => team !== null)) said.push(dashed);
  return said.length > 0 ? said.join(' \u00b7 ') : null;
}
