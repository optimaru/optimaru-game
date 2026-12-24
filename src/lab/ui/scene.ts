// An answer as a scene of the route map (src/ui/RouteMap.tsx): coloured routes, the customers in the colour of their
// route, what is wrong marked where it is wrong.
import type { CheckResult, Instance } from '@/lab';
import type { MapColor, MapMarker, MapNode, MapRoute, RouteMapScene } from '@/ui/routeMapPaint';
import type { Routes } from './session';

/** The field of an instance: its own coordinates, moved to the origin and turned so that north is up, as in print. */
export interface Field {
  width: number;
  height: number;
  nodes: readonly MapNode[];
}

export function fieldOf(instance: Pick<Instance, 'x' | 'y'>): Field {
  let left = Infinity;
  let right = -Infinity;
  let bottom = Infinity;
  let top = -Infinity;
  for (const x of instance.x) {
    if (x < left) left = x;
    if (x > right) right = x;
  }
  for (const y of instance.y) {
    if (y < bottom) bottom = y;
    if (y > top) top = y;
  }
  return {
    width: Math.max(1, right - left),
    height: Math.max(1, top - bottom),
    nodes: instance.x.map((x, i) => ({ x: x - left, y: top - (instance.y[i] as number) })),
  };
}

const COLORS = 8;

function colorOf(slot: number): MapColor {
  return ((slot % COLORS) + 1) as MapColor;
}

/** Which colour slot each route has, and each customer through it. */
export interface Slots {
  /** Per route of the answer. */
  routes: number[];
  /** Per node; -1 for a node in no route. */
  nodes: Int32Array;
}

/**
 * Gives every route a slot. A route keeps the slot of the route it grew out of in the answer before (the one it
 * shares the most customers with), so that colours stay put while answers stream in. In a first answer the slots go
 * round the depot, so that neighbours differ.
 */
export function assignSlots(field: Field, routes: Routes, before: Slots | null): Slots {
  const { nodes } = field;
  const slots = new Array<number>(routes.length).fill(-1);
  const taken = new Set<number>();

  if (before !== null) {
    const shares: { route: number; slot: number; count: number }[] = [];
    routes.forEach((route, r) => {
      const counts = new Map<number, number>();
      for (const customer of route) {
        const slot = before.nodes[customer] ?? -1;
        if (slot >= 0) counts.set(slot, (counts.get(slot) ?? 0) + 1);
      }
      for (const [slot, count] of counts) shares.push({ route: r, slot, count });
    });
    shares.sort((a, b) => b.count - a.count || a.route - b.route);
    for (const { route, slot } of shares) {
      if (slots[route] !== -1 || taken.has(slot)) continue;
      slots[route] = slot;
      taken.add(slot);
    }
  }

  const depot = nodes[0] as MapNode;
  const rest = routes
    .map((route, r) => {
      let x = 0;
      let y = 0;
      for (const customer of route) {
        x += (nodes[customer]?.x ?? depot.x) - depot.x;
        y += (nodes[customer]?.y ?? depot.y) - depot.y;
      }
      return { r, angle: Math.atan2(y, x) };
    })
    .filter(({ r }) => slots[r] === -1)
    .sort((a, b) => a.angle - b.angle);
  let next = 0;
  for (const { r } of rest) {
    while (taken.has(next)) next += 1;
    slots[r] = next;
    taken.add(next);
  }

  const byNode = new Int32Array(nodes.length).fill(-1);
  routes.forEach((route, r) => {
    for (const customer of route) if (customer > 0 && customer < byNode.length) byNode[customer] = slots[r] as number;
  });
  return { routes: slots, nodes: byNode };
}

export interface SceneOptions {
  field: Field;
  /** Null before there is any answer: the customers wait. */
  routes: Routes | null;
  slots: Slots | null;
  /** The checker's report, when the answer breaks a rule: late and missing customers are marked. */
  report?: CheckResult | null;
  /** The index of the route to look at; the others stand back. */
  focus?: number | null;
  /** Whether a tap on a customer means something. */
  tappable?: boolean;
  /** The number a route is called by, written beside one of its customers; null leaves the numbers out. */
  labelOf?: ((route: number) => string) | null;
  /** The name of a customer's mark for a screen reader. */
  nameOf?: (customer: number, route: number | null) => string;
}

/** Up to this many routes the map writes the number of each one beside it. */
export const NUMBERED_ROUTES = 30;

/** The number stands to the right of its customer: nearer to the right edge than this share of the map it is cut off. */
const LABEL_ROOM = 0.08;

/** The customer a route's number is written beside: the farthest from the depot that leaves room for it. */
function labelled({ nodes, width }: Field, route: readonly number[]): number | null {
  const depot = nodes[0] as MapNode;
  let best: number | null = null;
  let most = -1;
  for (const customer of route) {
    const node = nodes[customer];
    if (customer <= 0 || node === undefined) continue;
    // One without room is only taken when there is no other.
    const away = Math.hypot(node.x - depot.x, node.y - depot.y);
    const worth = node.x > width * (1 - LABEL_ROOM) ? 0 : 1 + away;
    if (worth > most) {
      most = worth;
      best = customer;
    }
  }
  return best;
}

export function sceneOf(options: SceneOptions): RouteMapScene {
  const { field, routes, slots, report, focus = null, tappable = false, labelOf = null, nameOf } = options;
  const { nodes } = field;
  const lines: MapRoute[] = [];
  const front: MapRoute[] = [];
  const markers: MapMarker[] = [];
  const late = new Set<number>();
  for (const violation of report?.violations ?? []) if (violation.code === 'late-start') late.add(violation.customer);

  const notes = new Map<number, string>();
  if (routes !== null && labelOf !== null) {
    routes.forEach((route, r) => {
      if (focus === null ? routes.length > NUMBERED_ROUTES : focus !== r) return;
      const customer = labelled(field, route);
      if (customer !== null) notes.set(customer, labelOf(r));
    });
  }

  const routeOf = new Int32Array(nodes.length).fill(-1);
  routes?.forEach((route, r) => {
    const stops = route.filter((customer) => customer > 0 && customer < nodes.length);
    if (stops.length === 0) return;
    for (const customer of stops) routeOf[customer] = r;
    const color = colorOf(slots?.routes[r] ?? r);
    const first = stops[0] as number;
    const final = stops[stops.length - 1] as number;
    if (focus !== null && focus !== r) {
      lines.push({ id: `r${r}`, path: stops, color, style: 'ghost' });
      return;
    }
    // The way out and the way home are drawn faint: with a hundred routes they would cover everything else.
    const trips: MapRoute = {
      id: `h${r}`,
      path: [first, 0, final],
      color,
      style: focus === r ? 'solid' : 'ghost',
    };
    (focus === r ? front : lines).push(trips, { id: `r${r}`, path: stops, color });
  });

  for (let customer = 1; customer < nodes.length; customer++) {
    const r = routeOf[customer] as number;
    const at = r === -1 ? null : r;
    const name = tappable && nameOf ? nameOf(customer, at) : undefined;
    if (routes === null) {
      markers.push({ node: customer, color: 'idle', tappable, name });
    } else if (at === null) {
      markers.push({ node: customer, color: 'danger', state: 'unserved', name });
    } else {
      const dimmed = focus !== null && focus !== at;
      markers.push({
        node: customer,
        color: colorOf(slots?.routes[at] ?? at),
        state: late.has(customer) ? 'late' : dimmed ? 'dim' : undefined,
        note: notes.get(customer),
        tappable,
        name,
      });
    }
  }
  // Last, so the depot lies over the customers beside it.
  markers.push({ node: 0, shape: 'home', color: 'ink' });
  return { width: field.width, height: field.height, nodes, routes: [...lines, ...front], markers };
}
