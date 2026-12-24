// The scenes with nothing to tap. Of a finished board: the player's plan, optimaru's, or both at once so that it shows
// where they differ. The lines say there whose plan it is, the player's in the couriers' colours and optimaru's in green,
// and the marks say who comes to the door, in both plans alike. And "Optimize from here": what stays of the player's plan,
// with the rest of the day as optimaru fills it in.
import type { MapColor, MapMarker, MapRoute, RouteMapScene } from '@/ui/routeMapPaint';
import { courierName } from './model';
import type { DispatchAnswer, DispatchInstance } from './plan';
import { FIELD, courierOf } from './plan';
import { SCALE_UNITS, courierColor, dealLike } from './view';

export type Show = 'both' | 'mine' | 'rival';

/** What every scene of a board has in common. */
export function fieldOf(
  instance: DispatchInstance
): Pick<RouteMapScene, 'width' | 'height' | 'grid' | 'padding' | 'nodes'> {
  return { width: FIELD.width, height: FIELD.height, grid: SCALE_UNITS, padding: 'none', nodes: instance.points };
}

/** The legs of a route, from the depot and back; none for a courier who stays. */
function legsOf(route: readonly number[]): [number, number][] {
  const path = route.length === 0 ? [] : [0, ...route, 0];
  return path.slice(1).map((to, i) => [path[i] as number, to]);
}

/** A leg is the same leg whichever way it is driven. */
const legKey = (a: number, b: number): string => (a < b ? `${a}-${b}` : `${b}-${a}`);

/**
 * The legs of a plan as routes of their own. A leg keeps its id from one scene to the next, so the map only draws what is
 * new when a replay goes on or another view is chosen, and leaves the rest still.
 */
function legRoutes(
  plan: DispatchAnswer,
  look: (courier: number, key: string) => Pick<MapRoute, 'color' | 'style'> | null
): MapRoute[] {
  const seen = new Set<string>();
  return plan.routes.flatMap((route, courier) =>
    legsOf(route).flatMap(([from, to]) => {
      const key = legKey(from, to);
      const drawn = look(courier, key);
      // Out and back on the same leg is one line.
      if (drawn === null || seen.has(key)) return [];
      seen.add(key);
      return [{ id: `${drawn.color}${drawn.style ?? ''}:${key}`, path: [from, to], ...drawn }];
    })
  );
}

function legKeys(plan: DispatchAnswer): Set<string> {
  return new Set(plan.routes.flatMap(legsOf).map(([from, to]) => legKey(from, to)));
}

/** A mark for every door: who comes there and as which stop of their day, or an open one where nobody comes. */
function marksOf(
  instance: DispatchInstance,
  plan: DispatchAnswer,
  colorOf: (courier: number, place: number) => MapColor
): MapMarker[] {
  const markers: MapMarker[] = [{ node: 0, shape: 'home', color: 'ink' }];
  const placed = new Set<number>();
  plan.routes.forEach((route, courier) =>
    route.forEach((order, i) => {
      placed.add(order);
      markers.push({ node: order, color: colorOf(courier, i), label: `${courierName(courier)}${i + 1}` });
    })
  );
  for (let order = 1; order <= instance.orders; order++) {
    if (!placed.has(order)) markers.push({ node: order, color: 'idle', state: 'open' });
  }
  return markers;
}

/** A scene with the plan whose marks and times are shown. */
export interface Shown {
  scene: RouteMapScene;
  front: DispatchAnswer;
}

export interface Comparison extends Shown {
  /** optimaru's plan with its routes dealt to the couriers the way the player's are; null when it is not shown. */
  theirs: DispatchAnswer | null;
  /** Orders another courier brings in optimaru's plan, and who; only while both are shown. */
  moved: Map<number, string> | null;
}

export function compare(
  instance: DispatchInstance,
  mine: DispatchAnswer,
  rival: DispatchAnswer | null,
  show: Show
): Comparison {
  const dealt = rival && dealLike(mine, rival);
  const myLegs = legKeys(mine);
  const theirLegs = dealt && legKeys(dealt);
  // Both found the same routes: one plan, the player's, says it all.
  const same = theirLegs !== null && theirLegs.size === myLegs.size && [...myLegs].every((key) => theirLegs.has(key));
  const theirs = show === 'mine' || (same && show === 'both') ? null : dealt;
  const front = show === 'rival' && dealt ? dealt : mine;
  const moved = new Map<number, string>();
  let routes: MapRoute[];
  if (show === 'rival' && dealt) {
    routes = legRoutes(dealt, () => ({ color: 'go' }));
  } else if (theirs && theirLegs) {
    // Both: what is only the player's is faint, what they share is drawn in full, and optimaru's own ways are green.
    routes = [
      ...legRoutes(mine, (courier, key) =>
        theirLegs.has(key) ? null : { color: courierColor(courier), style: 'ghost' }
      ),
      ...legRoutes(mine, (courier, key) => (theirLegs.has(key) ? { color: courierColor(courier) } : null)),
      ...legRoutes(theirs, (_, key) => (myLegs.has(key) ? null : { color: 'go' })),
    ];
    for (let order = 1; order <= instance.orders; order++) {
      const to = courierOf(theirs, order);
      if (to >= 0 && to !== courierOf(mine, order)) moved.set(order, courierName(to));
    }
  } else {
    routes = legRoutes(front, (courier) => ({ color: courierColor(courier) }));
  }

  const markers = marksOf(instance, front, courierColor);
  return { scene: { ...fieldOf(instance), routes, markers }, front, theirs, moved: moved.size > 0 ? moved : null };
}

/** Whether every order is on the plan. */
function isWhole(instance: DispatchInstance, plan: DispatchAnswer): boolean {
  return plan.routes.reduce((sum, route) => sum + route.length, 0) === instance.orders;
}

/**
 * "Optimize from here": every courier's day begins with what stays of it, in the courier's colour, and goes on in green with
 * what optimaru adds. Where the player's plan was finished, the ways that are gone from it lie faint underneath. While the
 * engine is at work `answer` is no more than `keep`, and the board looks as it did.
 */
export function fillIn(
  instance: DispatchInstance,
  mine: DispatchAnswer,
  keep: DispatchAnswer,
  answer: DispatchAnswer
): Shown {
  const plan = dealLike(mine, answer, keep);
  const whole = isWhole(instance, plan);
  const keptOf = (courier: number): number => (keep.routes[courier] as readonly number[]).length;
  const own: MapRoute[] = [];
  const homes: MapRoute[] = [];
  const added: MapRoute[] = [];
  // The player's part has the ids it has on the board: the map leaves it still and draws only what is new.
  plan.routes.forEach((route, courier) => {
    const color = courierColor(courier);
    const stay = route.slice(0, keptOf(courier));
    const rest = route.slice(stay.length);
    if (rest.length > 0) added.push({ id: `fill${courier}`, path: [stay.at(-1) ?? 0, ...rest, 0], color: 'go' });
    if (stay.length === 0) return;
    // Nothing was added to this day, so its way home is the player's as well.
    const closed = whole && rest.length === 0;
    own.push({ id: `mine${courier}`, path: closed ? [0, ...stay, 0] : [0, ...stay], color });
    if (!whole) homes.push({ id: `home${courier}`, path: [stay.at(-1) as number, 0], color, style: 'dashed' });
  });
  const legs = legKeys(plan);
  const gone = isWhole(instance, mine)
    ? legRoutes(mine, (courier, key) => (legs.has(key) ? null : { color: courierColor(courier), style: 'ghost' }))
    : [];
  const markers = marksOf(instance, plan, (courier, i) => (i < keptOf(courier) ? courierColor(courier) : 'goInk'));
  return {
    scene: { ...fieldOf(instance), routes: [...gone, ...homes, ...added, ...own], markers },
    front: plan,
  };
}
