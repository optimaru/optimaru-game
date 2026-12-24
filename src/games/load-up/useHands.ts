// The hands of Load Up: taps, drags and keys on the board, and the new loads they make. What is drawn of it is in
// Board.tsx.
//
// A box is dragged to its place, or picked up with a tap and put down with another one; both ways do everything, and so
// do the keys. The answer changes when a box is put down or taken off and never on the way, so every move is one undo
// step. During the first try nothing can be put where it does not fit: a box goes to the nearest place that takes it, or
// back to where it came from. Once the doors have closed there is no such place any more, and from then on a box takes
// the place of the ones it is put on: they come off in the same step.
//
// The board takes every tap itself and gives it to the nearest box, because a box one cell wide is thinner than a
// finger. The keyboard and a screen reader have a button for every box, which lets the pointer through.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react';
import type { Point } from '@/lib/geometry';
import type { Box, FloorPoint, Load, Place, Taken } from './floor';
import {
  cellsLoaded,
  cellsOf,
  countCells,
  has,
  hasRoom,
  holesOf,
  inTheWay,
  landingOn,
  landingUnder,
  placeOf,
  placesFor,
  sizeOf,
  swapOn,
  swapUnder,
  takenBy,
  turnedInPlace,
} from './floor';
import type { PlayLayout, Rect } from './layout';
import { FINGER_GAP, distanceTo, quarter, rectOn } from './layout';
import type { LoadUpAnswer, LoadUpInstance } from './model';
import { putBox, takeOff } from './model';
import type { BoardWords } from './words';
import { sizeName } from './words';

/** A finger's reach around a box, in CSS pixels. */
const REACH = 22;
/** A box that is dragged with a finger rises above it (FINGER_GAP) over this much of the way. */
const LIFT_WAY = 44;

/** The box in hand after a tap or a key, for as long as the answer is the one it was picked up in. */
export interface Hand {
  box: number;
  turned: 0 | 1;
  /** Where the arrow keys hold it over the floor; null when it was picked up with a pointer. */
  keys: { x: number; y: number } | null;
  answer: LoadUpAnswer;
}

/** A drag under way. */
export interface Drag {
  box: number;
  /** Where the box is on the board. */
  rect: Rect;
  /** Where it would land; null where nothing takes it. */
  landing: Place | null;
  /** Whether it is over the floor at all. */
  over: boolean;
}

/** What the pointer has been doing since it went down. */
interface Press {
  pointer: number;
  touch: boolean;
  /** The box it went down on; null on the floor or beside the truck. */
  box: number | null;
  /** Down on a free cell with a box in hand: the box is put down where the pointer lets go. */
  placing: boolean;
  start: Point;
  at: Point;
  /** The farthest it has been from the start. */
  way: number;
  /** Where the box was taken hold of, as a share of its length and of its width. */
  grip: Point;
  /** How the box is held while it is dragged. */
  turned: 0 | 1;
  dragging: boolean;
}

export interface HandsInput {
  root: RefObject<HTMLElement | null>;
  words: BoardWords;
  instance: LoadUpInstance;
  answer: LoadUpAnswer;
  layout: PlayLayout | null;
  locked: boolean;
  commit(next: LoadUpAnswer): void;
  say(message: string | null): void;
}

const other = (turned: 0 | 1): 0 | 1 => (turned === 0 ? 1 : 0);
const within = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const steps: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export function useHands({ root, words, instance, answer, layout, locked, commit, say }: HandsInput) {
  const { boxes, cols, rows } = instance;
  const { loaded, closed } = answer;
  const [picked, setPicked] = useState<Hand | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** Where the box in hand would land under the pointer. */
  const [aim, setAim] = useState<Place | null>(null);
  /** The box under the mouse, or under a finger that has not moved yet. */
  const [hover, setHover] = useState<number | null>(null);
  const [roving, setRoving] = useState<number | null>(null);
  const press = useRef<Press | null>(null);

  // What was picked up belongs to the answer it was picked up in: undo puts it down.
  const hand = !locked && picked?.answer === answer ? picked : null;

  const loads = useMemo(() => new Map<number, Load>(loaded.map((load) => [load[0], load])), [loaded]);
  const boxAt = useCallback((box: number): Box => boxes[box] as Box, [boxes]);
  /** The floor as it is without one box: where that box may go. */
  const floorFor = useCallback((box: number): Taken => takenBy(instance, loaded, box), [instance, loaded]);
  /** The boxes that would come off when a box is put somewhere. */
  const leaving = (box: number, place: Place): number[] => inTheWay(instance, loaded, box, place);
  const mayGo = (box: number, place: Place): boolean => closed || leaving(box, place).length === 0;

  // ---- the moves ----

  /** Puts a new load on the board and says what happened, where that does not speak for itself. */
  const change = (next: LoadUpAnswer, message: string, byKeys: boolean): void => {
    const holes = countCells(holesOf(instance, next.loaded));
    commit(next);
    // The doors close for the first time: the standing line says how to go on from there.
    if (next.closed && !closed) return;
    if (!next.closed && holes > countCells(holesOf(instance, loaded))) {
      say(byKeys ? `${message} ${words.holes(holes)}` : words.holes(holes));
    } else if (byKeys || closed) {
      say(message);
    }
  };

  const release = (): void => {
    setPicked(null);
    setAim(null);
    say(null);
  };

  const put = (box: number, place: Place, byKeys = false): void => {
    const load = loads.get(box);
    release();
    if (load && load[1] === place.x && load[2] === place.y && load[3] === place.turned) return;
    const size = sizeName(boxAt(box));
    const next = putBox(instance, answer, box, place);
    const off = leaving(box, place).length;
    const more = cellsLoaded(instance, next.loaded) - cellsLoaded(instance, loaded);
    change(next, off > 0 ? words.swapped(size, off, more) : load ? words.moved(size) : words.put(size, more), byKeys);
  };

  const unload = (box: number, byKeys = false): void => {
    release();
    if (!loads.has(box)) return;
    change(takeOff(answer, box), words.off(sizeName(boxAt(box)), cellsOf(boxAt(box))), byKeys);
  };

  const pick = (box: number, byKeys: boolean): void => {
    const load = loads.get(box);
    const taken = floorFor(box);
    // The keyboard begins where the box is, or at the first place that takes it.
    const start: Place = load
      ? placeOf(load)
      : ((byKeys ? placesFor(instance, taken, boxAt(box))[0] : undefined) ?? { x: 0, y: 0, turned: 0 });
    setPicked({ box, turned: start.turned, keys: byKeys ? { x: start.x, y: start.y } : null, answer });
    setAim(null);
    const [long, short] = boxAt(box);
    const room = hasRoom(instance, taken, boxAt(box));
    if (!room && !closed) say(words.nowhere);
    else if (byKeys) say(words.pickKeys);
    else if (!room) say(words.pickSwap);
    else if (long === short) say(load ? words.pickLoadedSquare : words.pickSquare);
    else say(load ? words.pickLoaded : words.pick);
  };

  /** What a place over the floor means for the box that the keyboard holds there. */
  const sayPlace = (box: number, place: Place): string =>
    words.at(place.x + 1, place.y + 1, mayGo(box, place), leaving(box, place).length);

  /** Turns the box in hand: over the floor for the keyboard, where it lies on the truck, or in the hand beside it. */
  const turn = (held: Hand): void => {
    const box = boxAt(held.box);
    if (box[0] === box[1]) return;
    const turned = other(held.turned);
    if (held.keys) {
      const { dx, dy } = sizeOf(box, turned);
      const keys = { x: Math.min(held.keys.x, cols - dx), y: Math.min(held.keys.y, rows - dy) };
      setPicked({ ...held, turned, keys });
      say(`${words.turned} ${sayPlace(held.box, { ...keys, turned })}`);
    } else if (!loads.has(held.box)) {
      setPicked({ ...held, turned });
    } else {
      const place = turnedInPlace(instance, loaded, held.box);
      if (!place) {
        say(words.noTurn);
        return;
      }
      // It stays in hand, so that another tap turns it back.
      const next = putBox(instance, answer, held.box, place);
      setPicked({ ...held, turned: place.turned, answer: next });
      change(next, words.turned, false);
    }
  };

  // ---- the pointer ----

  const pointOf = (event: { clientX: number; clientY: number }): Point => {
    const rect = root.current?.getBoundingClientRect();
    return rect ? { x: event.clientX - rect.left, y: event.clientY - rect.top } : { x: 0, y: 0 };
  };

  /** The point of the floor under a point of the board; the walls count as the cells beside them. */
  const onFloor = (point: Point): FloorPoint | null => {
    if (!layout) return null;
    const { floor, cell } = layout.truck;
    const x = (point.x - floor.x) / cell;
    const y = (point.y - floor.y) / cell;
    if (x < -0.5 || y < -0.5 || x >= cols + 0.5 || y >= rows + 0.5) return null;
    return { x: within(x, 0, cols - 0.01), y: within(y, 0, rows - 0.01) };
  };

  /** Where a box is on the board when nothing is dragged. */
  const rectOf = (box: number): Rect | null => {
    if (!layout) return null;
    const load = loads.get(box);
    if (load) return rectOn(layout.truck, boxAt(box), placeOf(load));
    const slot = layout.tray.slots[box] as Rect;
    return hand?.box === box && hand.turned === 1 ? quarter(slot) : slot;
  };

  const nearestBox = (point: Point): number | null => {
    let best: number | null = null;
    let bestDistance = REACH;
    for (let box = 0; box < boxes.length; box++) {
      const rect = rectOf(box);
      const distance = rect ? distanceTo(rect, point) : Infinity;
      if (distance < bestDistance) {
        best = box;
        bestDistance = distance;
      }
    }
    return best;
  };

  /** What a pointer at a point would act on: a free cell for the box in hand, else the nearest box. */
  const targetAt = (point: Point): { box: number | null; placing: boolean } => {
    const cell = hand ? onFloor(point) : null;
    if (cell && !has(takenBy(instance, loaded), Math.floor(cell.x), Math.floor(cell.y))) {
      return { box: null, placing: true };
    }
    return { box: nearestBox(point), placing: false };
  };

  const landingAt = (point: Point): Place | null => {
    const cell = onFloor(point);
    if (!hand || !cell) return null;
    const free = landingOn(instance, floorFor(hand.box), boxAt(hand.box), hand.turned, cell);
    return free ?? (closed ? swapOn(instance, loaded, hand.box, hand.turned, cell) : null);
  };

  /** The dragged box at the pointer, and where it would land. */
  const follow = (held: Press, box: number): Drag | null => {
    if (!layout) return null;
    const { cell, floor } = layout.truck;
    const { dx, dy } = sizeOf(boxAt(box), held.turned);
    const width = dx * cell;
    const height = dy * cell;
    // Under a finger the box rises until it is seen above it, little by little, so that a short move stays short.
    const lift = held.touch ? Math.min(1, held.way / LIFT_WAY) * (height * (1 - held.grip.y) + FINGER_GAP) : 0;
    const x = held.at.x - width * held.grip.x;
    const y = held.at.y - height * held.grip.y - lift;
    const middle = { x: (x + width / 2 - floor.x) / cell, y: (y + height / 2 - floor.y) / cell };
    const over = middle.x > -0.5 && middle.y > -0.5 && middle.x < cols + 0.5 && middle.y < rows + 0.5;
    const free = over ? landingUnder(instance, floorFor(box), boxAt(box), held.turned, middle) : null;
    const landing = free ?? (over && closed ? swapUnder(instance, boxAt(box), held.turned, middle) : null);
    return { box, rect: { x, y, width, height }, landing, over };
  };

  /** Ends a press without a tap and a drag without a drop. */
  const letGo = (): void => {
    press.current = null;
    setDrag(null);
    setAim(null);
    setHover(null);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>): void => {
    if (locked || event.button !== 0) return;
    if (press.current) {
      // One pointer at a time: a second finger changes nothing. A first finger, while one is thought to be down, says
      // that nobody told of that one's end: it is over now.
      if (!event.isPrimary) return;
      letGo();
    }
    const point = pointOf(event);
    const { box, placing } = targetAt(point);
    const rect = box === null ? null : rectOf(box);
    press.current = {
      pointer: event.pointerId,
      touch: event.pointerType !== 'mouse',
      box,
      placing,
      start: point,
      at: point,
      way: 0,
      grip: rect
        ? {
            x: within((point.x - rect.x) / rect.width, 0, 1),
            y: within((point.y - rect.y) / rect.height, 0, 1),
          }
        : { x: 0.5, y: 0.5 },
      turned: box === null ? 0 : hand?.box === box ? hand.turned : (loads.get(box)?.[3] ?? 0),
      dragging: false,
    };
    // The board answers the finger at once; what the tap does follows when it lifts.
    if (placing) setAim(landingAt(point));
    setHover(box);
    try {
      // The release then comes here even when it happens outside the board.
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is already gone: its release or cancel still ends the press.
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>): void => {
    if (locked) return;
    const point = pointOf(event);
    const held = press.current;
    if (!held || held.pointer !== event.pointerId) {
      if (event.pointerType !== 'mouse' || held) return;
      const { box, placing } = targetAt(point);
      setAim(placing ? landingAt(point) : null);
      setHover(box);
      return;
    }
    held.at = point;
    held.way = Math.max(held.way, Math.hypot(point.x - held.start.x, point.y - held.start.y));
    if (held.placing) {
      setAim(landingAt(point));
      return;
    }
    if (held.box === null) return;
    if (!held.dragging) {
      if (held.way <= (held.touch ? 8 : 4)) return;
      held.dragging = true;
      setHover(null);
      release();
    }
    setDrag(follow(held, held.box));
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLElement>): void => {
    const held = press.current;
    if (!held || held.pointer !== event.pointerId) return;
    press.current = null;
    if (held.touch) setHover(null);
    held.at = pointOf(event);
    if (held.dragging && held.box !== null) {
      const drop = follow(held, held.box);
      setDrag(null);
      if (drop?.landing) put(held.box, drop.landing);
      else if (drop && !drop.over) unload(held.box);
      else say(words.noRoom);
    } else if (held.placing && hand) {
      const place = landingAt(held.at);
      setAim(null);
      if (place) put(hand.box, place);
      // On a cell that does not take it: say so. Let go beside the floor: nothing happens.
      else if (onFloor(held.at)) say(words.noRoom);
    } else if (held.way > 12) {
      // A press that wandered off is not a tap.
    } else if (held.box !== null) {
      const [long, short] = boxAt(held.box);
      if (hand?.box !== held.box) pick(held.box, false);
      // A square looks the same whichever way it is turned: the second tap puts it back.
      else if (long === short) release();
      else turn(hand);
    } else if (hand) {
      if (loads.has(hand.box) && !onFloor(held.at)) unload(hand.box);
      else release();
    } else if (onFloor(held.at)) {
      say(words.first);
    }
  };

  /** The browser has taken the pointer away (a system gesture, a call): nothing is done. */
  const onPointerCancel = (event: ReactPointerEvent<HTMLElement>): void => {
    if (press.current?.pointer === event.pointerId) letGo();
  };

  const onPointerLeave = (): void => {
    if (press.current) return;
    setAim(null);
    setHover(null);
  };

  // What the listeners below ask: always the latest, without binding them anew.
  const live = useRef({ grabs: (_point: Point): boolean => false, onKey: (_event: KeyboardEvent): void => undefined });
  useLayoutEffect(() => {
    live.current = {
      grabs: (point) => {
        if (locked) return false;
        const { box, placing } = targetAt(point);
        return placing || box !== null;
      },
      onKey: (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
        const held = press.current;
        const dragged = held?.dragging ? held.box : null;
        if (event.key === 'Escape') {
          if (dragged !== null) letGo();
          else release();
        } else if (event.key.toLowerCase() === 'r') {
          if (held && dragged !== null) {
            const [long, short] = boxAt(dragged);
            if (long === short) return;
            held.turned = other(held.turned);
            held.grip = { x: held.grip.y, y: held.grip.x };
            setDrag(follow(held, dragged));
          } else if (hand) {
            turn(hand);
          }
        } else if ((event.key === 'Delete' || event.key === 'Backspace') && hand && loads.has(hand.box)) {
          event.preventDefault();
          unload(hand.box);
        }
      },
    };
  });

  // A finger that takes hold of a box, or puts one down, must not scroll the page; anywhere else on the board it still
  // does. React's own touch listeners are passive, so this one is set by hand.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const onTouchStart = (event: TouchEvent): void => {
      const touch = event.touches[0];
      if (!touch || event.touches.length > 1) return;
      const rect = element.getBoundingClientRect();
      if (live.current.grabs({ x: touch.clientX - rect.left, y: touch.clientY - rect.top })) event.preventDefault();
    };
    element.addEventListener('touchstart', onTouchStart, { passive: false });
    return () => element.removeEventListener('touchstart', onTouchStart);
  }, [root]);

  // R turns what the pointer holds and Escape lets go of it, wherever the focus is.
  const listens = drag !== null || (hand !== null && hand.keys === null);
  useEffect(() => {
    if (!listens) return;
    const onKeyDown = (event: KeyboardEvent): void => live.current.onKey(event);
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [listens]);

  // ---- the keyboard ----

  /** Enter, Space or a screen reader's click on a box. */
  const onPress = (box: number): void => {
    if (locked) return;
    if (hand?.box !== box) {
      pick(box, true);
      return;
    }
    const place: Place = { ...(hand.keys ?? { x: 0, y: 0 }), turned: hand.turned };
    if (hand.keys && mayGo(box, place)) put(box, place, true);
    else say(words.noRoom);
  };

  /** From box to box: the nearest one in the direction of the arrow. */
  const walk = (box: number, [right, down]: readonly [number, number]): void => {
    const from = rectOf(box);
    if (!from) return;
    let best: number | null = null;
    let bestDistance = Infinity;
    for (let next = 0; next < boxes.length; next++) {
      const rect = next === box ? null : rectOf(next);
      if (!rect) continue;
      const x = rect.x + rect.width / 2 - from.x - from.width / 2;
      const y = rect.y + rect.height / 2 - from.y - from.height / 2;
      const ahead = x * right + y * down;
      const aside = Math.abs(x * down) + Math.abs(y * right);
      if (ahead <= 1 || aside > 2 * ahead || ahead + 2 * aside >= bestDistance) continue;
      best = next;
      bestDistance = ahead + 2 * aside;
    }
    if (best === null) return;
    setRoving(best);
    root.current?.querySelector<HTMLElement>(`[data-box="${best}"]`)?.focus();
  };

  const onBoxKey = (event: ReactKeyboardEvent<HTMLElement>, box: number): void => {
    if (locked || event.ctrlKey || event.metaKey || event.altKey) return;
    const step = steps[event.key];
    const held = hand?.box === box ? hand : null;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (held || loads.has(box)) unload(box, true);
    } else if (step && held?.keys) {
      const { dx, dy } = sizeOf(boxAt(box), held.turned);
      const keys = {
        x: within(held.keys.x + step[0], 0, cols - dx),
        y: within(held.keys.y + step[1], 0, rows - dy),
      };
      setPicked({ ...held, keys });
      say(sayPlace(box, { ...keys, turned: held.turned }));
    } else if (step) {
      walk(box, step);
    } else if (held?.keys && event.key.toLowerCase() === 'r') {
      turn(held);
    } else if (held?.keys && event.key === 'Escape') {
      release();
    } else {
      return;
    }
    event.preventDefault();
  };

  /** Where the box in hand, or the dragged one, would land; the keyboard's place is shown where nothing fits, too. */
  const place: Place | null = drag ? drag.landing : hand?.keys ? { ...hand.keys, turned: hand.turned } : hand && aim;
  const moving = drag?.box ?? hand?.box ?? null;
  const target =
    place && moving !== null
      ? { box: moving, place, fits: mayGo(moving, place), leaving: leaving(moving, place) }
      : null;

  return {
    hand,
    drag,
    target,
    hover: locked ? null : hover,
    /** The one box the Tab key stops at; null as long as nobody has been on the board. */
    roving,
    onPress,
    onBoxKey,
    onBoxFocus: setRoving,
    pointer: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onPointerLeave,
      onLostPointerCapture: onPointerCancel,
      // A long press on a box is a slow tap, not a menu.
      onContextMenu: (event: { preventDefault(): void }): void => {
        if (press.current?.touch) event.preventDefault();
      },
    },
  };
}
