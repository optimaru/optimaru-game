// The route map: nodes, any number of coloured routes, numbered marks, and taps and drags on them. Round Trip
// draws its board with it, and it is made for the bigger maps too (a day of deliveries, a benchmark
// instance of a thousand customers).
//
// It is one <canvas>, painted by paintMap (routeMapPaint.ts) when the scene changes and while a transition
// runs; at rest it does nothing. A map of a thousand customers is therefore one element, not thousands.
// On top of the canvas sit invisible buttons, one per mark that can be tapped, so the keyboard and a screen
// reader reach the same marks (only while there are at most KEYBOARD_TARGETS of them).
//
// What it does: fits the scene into its box, light and dark, pops marks and draws legs as they appear, picks
// the nearest mark within a finger's reach, reports taps and drags in field units.
// What it does not: pan or zoom, fetch map tiles (a scene brings its own ground), hit-test routes (a game finds the nearest
// leg itself, see src/lib/geometry.ts), lay out labels so they never overlap.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import type { Point } from '@/lib/geometry';
import { distanceToSegment2 } from '@/lib/geometry';
import type { MapEffects, MapLayout, MapPalette, MapRoute, RouteMapScene } from './routeMapPaint';
import { layoutMap, paintMap, placeSpots, readPalette, spotRadius } from './routeMapPaint';
import './route-map.css';

export type MapTarget = { kind: 'node'; node: number } | { kind: 'spot'; id: string } | { kind: 'empty' };

export interface MapDragEvent {
  /** 'cancel' ends a drag that must change nothing (the browser took the pointer away). */
  phase: 'start' | 'move' | 'end' | 'cancel';
  /** The node being dragged. */
  node: number;
  /** Where the pointer is, in field units. */
  x: number;
  y: number;
  /**
   * The mark the pointer is on, other than the dragged one; null over open ground. It counts marks that can be
   * tapped or dragged, and only from close by: a drag that passes near a mark has not reached it.
   */
  over: number | null;
}

export interface RouteMapProps {
  scene: RouteMapScene;
  /** What the map is, for a screen reader: "Map of 18 stops". */
  label: string;
  /** A tap (or Enter on a focused mark). 'empty' is a tap that hit nothing, or Escape. */
  onTap?: (target: MapTarget) => void;
  /** A drag of a mark whose marker says `draggable`. */
  onDrag?: (event: MapDragEvent) => void;
  /**
   * True draws every change at once, without transitions: for a scene that changes many times a second.
   * Reduced motion does the same, and so does a map of more than ANIMATED_NODES nodes.
   */
  still?: boolean;
}

/** Above this many tappable marks the map is pointer-only: a thousand buttons help nobody. */
export const KEYBOARD_TARGETS = 64;
/**
 * Above this many nodes nothing is animated. The marks are then too small to watch, and a transition would
 * paint a hundred long routes sixty times a second, which a device without a fast GPU cannot.
 */
export const ANIMATED_NODES = 300;
/** A finger's reach around a mark, in CSS pixels: half of the 44px a touch target needs. */
const REACH = 22;

const POP_MS = 320;
/** One new leg. */
const DRAW_MS = 170;
/** A whole route that was not there before. */
const TRACE_MS = 1000;
const FADE_MS = 220;
const PULSE_MS = 1100;

interface Target {
  key: string;
  target: Exclude<MapTarget, { kind: 'empty' }>;
  x: number;
  y: number;
  tappable: boolean;
  draggable: boolean;
  name: string;
}

interface Press {
  pointer: number;
  target: Target | null;
  /** Where it began. */
  x: number;
  y: number;
  /** Where the pointer was last seen. */
  at: Point;
  dragging: boolean;
  touch: boolean;
}

interface Animations {
  pops: Map<number, number>;
  spotPops: Map<string, number>;
  draws: Map<string, { from: number; to: number; start: number; duration: number }>;
  fades: Array<{ route: MapRoute; start: number }>;
  pulse: number | null;
}

function sameTarget(a: MapEffects['hover'], b: MapEffects['hover']): boolean {
  if (!a || !b) return !a && !b;
  return a.kind === 'node' ? b.kind === 'node' && a.node === b.node : b.kind === 'spot' && a.id === b.id;
}

function startsWith(path: readonly number[], prefix: readonly number[]): boolean {
  if (prefix.length > path.length) return false;
  for (let i = 0; i < prefix.length; i++) if (path[i] !== prefix[i]) return false;
  return true;
}

function samePath(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && startsWith(a, b);
}

function ease(t: number): number {
  return 1 - (1 - t) * (1 - t);
}

/** When an eased movement has come a share of its way: ease(easeInverse(share)) === share. */
function easeInverse(share: number): number {
  return 1 - Math.sqrt(Math.max(0, 1 - share));
}

export default function RouteMap({ scene, label, onTap, onDrag, still = false }: RouteMapProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [palette, setPalette] = useState<MapPalette | null>(null);
  const [roving, setRoving] = useState<string | null>(null);

  const layout = useMemo<MapLayout | null>(
    () => (size ? layoutMap(scene, size.width, size.height) : null),
    // The layout depends on the field and its nodes, not on what is drawn over them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scene.nodes, scene.width, scene.height, scene.padding, size]
  );

  const targets = useMemo<Target[]>(() => {
    const list: Target[] = [];
    for (const marker of scene.markers) {
      if (!marker.tappable && !marker.draggable) continue;
      const node = scene.nodes[marker.node];
      if (!node) continue;
      list.push({
        key: `node-${marker.node}`,
        target: { kind: 'node', node: marker.node },
        x: node.x,
        y: node.y,
        tappable: marker.tappable === true,
        draggable: marker.draggable === true,
        name: marker.name ?? marker.label ?? String(marker.node),
      });
    }
    const places = layout ? placeSpots(scene, layout) : [];
    (scene.spots ?? []).forEach((spot, index) => {
      const at = places[index] ?? spot;
      list.push({
        key: `spot-${spot.id}`,
        target: { kind: 'spot', id: spot.id },
        x: at.x,
        y: at.y,
        tappable: true,
        draggable: false,
        name: spot.name ?? spot.id,
      });
    });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene.markers, scene.nodes, scene.spots, layout]);

  // What the pointer handlers and the animation frames read: always the latest, without re-binding them.
  const live = useRef({ scene, layout, palette, targets, onTap, onDrag, still });
  useLayoutEffect(() => {
    live.current = { scene, layout, palette, targets, onTap, onDrag, still };
  });

  const animations = useRef<Animations>({
    pops: new Map(),
    spotPops: new Map(),
    draws: new Map(),
    fades: [],
    pulse: null,
  });
  const previous = useRef<RouteMapScene | null>(null);
  const frame = useRef<number | null>(null);
  const hover = useRef<MapEffects['hover']>(null);
  const press = useRef<Press | null>(null);
  const reducedMotion = useRef(false);

  /** Paints the scene as it is at `now`; returns whether a transition is still running. */
  const paint = useCallback((now: number): boolean => {
    const canvas = canvasRef.current;
    const current = live.current;
    if (!canvas || !current.layout || !current.palette) return false;
    const context = canvas.getContext('2d');
    if (!context) return false;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    const width = Math.round(current.layout.width * ratio);
    const height = Math.round(current.layout.height * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);

    const running = animations.current;
    const pop = new Map<number, number>();
    for (const [node, start] of running.pops) {
      const t = (now - start) / POP_MS;
      if (t >= 1) running.pops.delete(node);
      else pop.set(node, Math.max(0, t));
    }
    const spotPop = new Map<string, number>();
    for (const [id, start] of running.spotPops) {
      const t = (now - start) / POP_MS;
      if (t >= 1) running.spotPops.delete(id);
      else spotPop.set(id, Math.max(0, t));
    }
    const drawn = new Map<string, number>();
    for (const [id, draw] of running.draws) {
      const t = (now - draw.start) / draw.duration;
      if (t >= 1) running.draws.delete(id);
      else drawn.set(id, draw.from + (draw.to - draw.from) * ease(Math.max(0, t)));
    }
    running.fades = running.fades.filter((fade) => now - fade.start < FADE_MS);
    const fading = running.fades.map((fade) => ({ route: fade.route, alpha: 1 - (now - fade.start) / FADE_MS }));
    let pulse: number | undefined;
    if (running.pulse !== null) {
      const t = (now - running.pulse) / PULSE_MS;
      if (t >= 2) running.pulse = null;
      else pulse = t % 1;
    }

    paintMap(context, current.scene, current.layout, current.palette, {
      pop,
      spotPop,
      drawn,
      fading,
      pulse,
      hover: hover.current,
    });
    return (
      running.pops.size > 0 ||
      running.spotPops.size > 0 ||
      running.draws.size > 0 ||
      running.fades.length > 0 ||
      running.pulse !== null
    );
  }, []);

  /** Paints now, and keeps painting frame by frame while something moves. */
  const refresh = useCallback(() => {
    if (frame.current !== null) return;
    const step = (now: number): void => {
      frame.current = paint(now) ? requestAnimationFrame(step) : null;
    };
    step(performance.now());
  }, [paint]);

  // The box's size, in CSS pixels.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = (): void => {
      const rect = box.getBoundingClientRect();
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);
      if (width > 0 && height > 0) {
        setSize((old) => (old && old.width === width && old.height === height ? old : { width, height }));
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // The theme: read the tokens, and read them again when the system theme flips or the web font arrives.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const read = (): void => setPalette(readPalette(box));
    read();
    const dark = window.matchMedia('(prefers-color-scheme: dark)');
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const setCalm = (): void => {
      reducedMotion.current = calm.matches;
    };
    setCalm();
    dark.addEventListener('change', read);
    calm.addEventListener('change', setCalm);
    let gone = false;
    void document.fonts?.ready.then(() => {
      if (!gone) read();
    });
    return () => {
      gone = true;
      dark.removeEventListener('change', read);
      calm.removeEventListener('change', setCalm);
    };
  }, []);

  // A new scene: work out what changed, start the transitions for it, and paint.
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = scene;
    // The mark under a resting mouse may have stopped being one that can be tapped.
    if (hover.current && !targets.some((target) => sameTarget(target.target, hover.current))) {
      hover.current = null;
      if (canvasRef.current) canvasRef.current.style.cursor = '';
    }
    const calm = still || reducedMotion.current || scene.nodes.length > ANIMATED_NODES;
    if (before && before.nodes === scene.nodes && !calm) {
      const now = performance.now();
      const running = animations.current;
      const wasOpen = new Set<number>();
      let headBefore = -1;
      for (const marker of before.markers) {
        if (marker.state === 'open') wasOpen.add(marker.node);
        if (marker.ring === 'head') headBefore = marker.node;
      }
      for (const marker of scene.markers) {
        if (marker.state !== 'open' && wasOpen.has(marker.node)) running.pops.set(marker.node, now);
        if (marker.ring === 'head' && marker.node !== headBefore) running.pulse = now;
      }
      const spotsBefore = new Set((before.spots ?? []).map((spot) => spot.id));
      for (const spot of scene.spots ?? []) {
        if (!spotsBefore.has(spot.id)) running.spotPops.set(spot.id, now);
      }
      const routesBefore = new Map(before.routes.map((route) => [route.id, route]));
      for (const route of scene.routes) {
        const old = routesBefore.get(route.id);
        const legs = route.path.length - 1;
        if (!old) {
          // A route that was not there: trace it from its start. The stops of a whole route pop as the line
          // reaches them.
          if (legs > 0 && route.style !== 'dashed' && route.style !== 'ghost') {
            const duration = Math.min(TRACE_MS, DRAW_MS * legs);
            running.draws.set(route.id, { from: 0, to: legs, start: now, duration });
            if (legs > 2) {
              for (let i = 1; i < legs; i++) {
                running.pops.set(route.path[i] as number, now + easeInverse(i / legs) * duration);
              }
            }
          }
        } else if (samePath(old.path, route.path)) {
          // Unchanged.
        } else if (startsWith(route.path, old.path)) {
          // Longer by a leg or two: draw the new part.
          if (route.style !== 'dashed') {
            running.draws.set(route.id, {
              from: Math.max(0, old.path.length - 1),
              to: legs,
              start: now,
              duration: DRAW_MS,
            });
          }
        } else if (!startsWith(old.path, route.path)) {
          // Another shape altogether: the old one fades under the new one.
          running.draws.delete(route.id);
          if (old.style !== 'dashed') running.fades.push({ route: old, start: now });
        }
      }
    } else if (!before && !calm) {
      // First paint: a pulse on the head says where to start.
      if (scene.markers.some((marker) => marker.ring === 'head')) animations.current.pulse = performance.now();
    } else if (calm) {
      animations.current = { pops: new Map(), spotPops: new Map(), draws: new Map(), fades: [], pulse: null };
    }
    refresh();
  }, [scene, layout, palette, targets, still, refresh]);

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    },
    []
  );

  // ---- pointer ----

  /** The nearest mark within reach of a point of the canvas (CSS pixels), or null. */
  const targetAt = useCallback((x: number, y: number): Target | null => {
    const current = live.current;
    if (!current.layout) return null;
    const { scale, offsetX, offsetY, radius } = current.layout;
    const nodeReach = Math.max(REACH, radius + 8);
    const spotReach = Math.max(REACH, spotRadius(current.layout) + 8);
    let best: Target | null = null;
    let bestDistance = Infinity;
    for (const target of current.targets) {
      const dx = offsetX + target.x * scale - x;
      const dy = offsetY + target.y * scale - y;
      const d = Math.hypot(dx, dy);
      if (d <= (target.target.kind === 'spot' ? spotReach : nodeReach) && d < bestDistance) {
        best = target;
        bestDistance = d;
      }
    }
    return best;
  }, []);

  /**
   * The mark a drag is on: closer than a tap has to be, so passing by a mark is not touching it. `from` is
   * where the pointer was at the last event: a quick slide jumps, and a mark it jumped over counts.
   */
  const markUnder = (from: Point, to: Point, dragged: number): number | null => {
    const current = live.current;
    if (!current.layout) return null;
    const { scale, offsetX, offsetY, radius } = current.layout;
    let best: number | null = null;
    let bestDistance = Math.max(14, radius + 5) ** 2;
    for (const { target, x, y } of current.targets) {
      if (target.kind !== 'node' || target.node === dragged) continue;
      const d = distanceToSegment2({ x: offsetX + x * scale, y: offsetY + y * scale }, from, to);
      if (d <= bestDistance) {
        best = target.node;
        bestDistance = d;
      }
    }
    return best;
  };

  const pointOf = (event: { clientX: number; clientY: number }): { x: number; y: number } => {
    const rect = canvasRef.current?.getBoundingClientRect();
    return rect ? { x: event.clientX - rect.left, y: event.clientY - rect.top } : { x: 0, y: 0 };
  };

  const fieldPoint = (x: number, y: number): { x: number; y: number } => {
    const current = live.current.layout;
    if (!current) return { x: 0, y: 0 };
    return { x: (x - current.offsetX) / current.scale, y: (y - current.offsetY) / current.scale };
  };

  const setHover = (target: Target | null): void => {
    const next = target ? target.target : null;
    if (sameTarget(hover.current ?? null, next)) return;
    hover.current = next;
    const canvas = canvasRef.current;
    if (canvas) canvas.style.cursor = target ? 'pointer' : '';
    refresh();
  };

  /** Ends a press without a tap, and a drag without a drop. */
  const letGo = (held: Press): void => {
    press.current = null;
    setHover(null);
    if (held.dragging && held.target?.target.kind === 'node') {
      const { node } = held.target.target;
      live.current.onDrag?.({ phase: 'cancel', node, ...fieldPoint(held.x, held.y), over: null });
    }
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (event.button !== 0) return;
    if (press.current) {
      // One pointer at a time: a second finger changes nothing. A first finger, while one is thought to be down,
      // says that nobody told of that one's end: it is over now, or every later tap would be taken for a second.
      if (!event.isPrimary) return;
      letGo(press.current);
    }
    const { x, y } = pointOf(event);
    const target = targetAt(x, y);
    press.current = {
      pointer: event.pointerId,
      target,
      x,
      y,
      at: { x, y },
      dragging: false,
      touch: event.pointerType !== 'mouse',
    };
    // The mark answers the finger at once; what the tap does follows when it lifts.
    setHover(target);
    try {
      // The release then comes here even when it happens outside the map.
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is already gone: its release or cancel still ends the press.
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const { x, y } = pointOf(event);
    const held = press.current;
    if (!held || held.pointer !== event.pointerId) {
      if (event.pointerType === 'mouse' && !held) setHover(targetAt(x, y));
      return;
    }
    const target = held.target;
    if (!target || !target.draggable || target.target.kind !== 'node') return;
    const moved = Math.hypot(x - held.x, y - held.y);
    const { node } = target.target;
    const where = { node, ...fieldPoint(x, y), over: markUnder(held.at, { x, y }, node) };
    held.at = { x, y };
    if (!held.dragging && moved > (held.touch ? 8 : 4)) {
      held.dragging = true;
      setHover(null);
      live.current.onDrag?.({ phase: 'start', ...where });
    }
    if (held.dragging) live.current.onDrag?.({ phase: 'move', ...where });
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const held = press.current;
    if (!held || held.pointer !== event.pointerId) return;
    press.current = null;
    if (held.touch) setHover(null);
    const { x, y } = pointOf(event);
    if (held.dragging && held.target?.target.kind === 'node') {
      const { node } = held.target.target;
      live.current.onDrag?.({ phase: 'end', node, ...fieldPoint(x, y), over: markUnder({ x, y }, { x, y }, node) });
      return;
    }
    // A press that wandered off is not a tap.
    if (Math.hypot(x - held.x, y - held.y) > 12) return;
    if (held.target === null) live.current.onTap?.({ kind: 'empty' });
    else if (held.target.tappable) live.current.onTap?.(held.target.target);
  };

  /** The browser has taken the pointer away (a system gesture, a call): the press is over, and nothing is done. */
  const onPointerCancel = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (press.current?.pointer === event.pointerId) letGo(press.current);
  };

  // A finger that lands on a mark which can be dragged must not scroll the page; a finger anywhere else on
  // the map still does. React's own touch listeners are passive, so this one is set by hand.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onTouchStart = (event: TouchEvent): void => {
      const touch = event.touches[0];
      if (!touch || event.touches.length > 1) return;
      const rect = canvas.getBoundingClientRect();
      if (targetAt(touch.clientX - rect.left, touch.clientY - rect.top)?.draggable) event.preventDefault();
    };
    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    return () => canvas.removeEventListener('touchstart', onTouchStart);
  }, [targetAt]);

  // ---- keyboard ----

  const keyboard = targets.filter((target) => target.tappable);
  const buttons = keyboard.length <= KEYBOARD_TARGETS ? keyboard : [];
  const rovingKey = buttons.some((target) => target.key === roving) ? roving : (buttons[0]?.key ?? null);
  const activated = useRef<{ x: number; y: number } | null>(null);

  // A mark that is activated from the keyboard may be gone afterwards (a crossing that was undone): the
  // nearest mark then takes the focus, so the keyboard never falls off the map.
  useLayoutEffect(() => {
    const box = boxRef.current;
    const at = activated.current;
    if (!box || !at) return;
    activated.current = null;
    if (box.contains(document.activeElement)) return;
    let best: Target | null = null;
    let bestDistance = Infinity;
    for (const target of buttons) {
      const d = Math.hypot(target.x - at.x, target.y - at.y);
      if (d < bestDistance) {
        best = target;
        bestDistance = d;
      }
    }
    if (best) box.querySelector<HTMLButtonElement>(`[data-key="${best.key}"]`)?.focus();
  });

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, from: Target): void => {
    if (event.key === 'Escape') {
      onTap?.({ kind: 'empty' });
      return;
    }
    const direction =
      event.key === 'ArrowRight'
        ? [1, 0]
        : event.key === 'ArrowLeft'
          ? [-1, 0]
          : event.key === 'ArrowDown'
            ? [0, 1]
            : event.key === 'ArrowUp'
              ? [0, -1]
              : null;
    if (!direction) return;
    event.preventDefault();
    const [ux, uy] = direction as [number, number];
    let best: Target | null = null;
    let bestScore = Infinity;
    for (const target of buttons) {
      if (target.key === from.key) continue;
      const dx = target.x - from.x;
      const dy = target.y - from.y;
      const along = dx * ux + dy * uy;
      if (along <= 0) continue;
      // Straight ahead first: a step sideways counts double.
      const score = along + 2 * Math.abs(dx * uy - dy * ux);
      if (score < bestScore) {
        best = target;
        bestScore = score;
      }
    }
    if (best) boxRef.current?.querySelector<HTMLButtonElement>(`[data-key="${best.key}"]`)?.focus();
  };

  return (
    <div className="rmap" ref={boxRef} role="group" aria-label={label}>
      <canvas
        ref={canvasRef}
        className="rmap-canvas"
        aria-hidden="true"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={onPointerCancel}
        onPointerLeave={() => setHover(null)}
      />
      {layout &&
        buttons.map((target) => {
          const reach = (target.target.kind === 'spot' ? spotRadius(layout) : layout.radius) + 5;
          return (
            <button
              key={target.key}
              type="button"
              className="rmap-target"
              data-key={target.key}
              data-node={target.target.kind === 'node' ? target.target.node : undefined}
              data-spot={target.target.kind === 'spot' ? target.target.id : undefined}
              aria-label={target.name}
              tabIndex={target.key === rovingKey ? 0 : -1}
              style={{
                left: layout.offsetX + target.x * layout.scale,
                top: layout.offsetY + target.y * layout.scale,
                width: reach * 2,
                height: reach * 2,
              }}
              onFocus={() => setRoving(target.key)}
              onKeyDown={(event) => onKeyDown(event, target)}
              onClick={() => {
                // Only the keyboard gets here: the buttons do not take the pointer.
                activated.current = { x: target.x, y: target.y };
                onTap?.(target.target);
              }}
            />
          );
        })}
    </div>
  );
}
