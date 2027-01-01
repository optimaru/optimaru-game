// Seat Plan's board: a floor of rooms, the teams in them, and a line for every pair of teams that walk to each other.
//
// While teams move in, the next one waits in the lobby on top and a tap on an empty room lets it in; the last one gets
// the room that is left. Once all are in, two taps swap two teams: the first picks one up and shows what a swap with
// each of the others would change, the second swaps. Dragging a team onto another does the same in one go.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import { signed } from '@/lib/format';
import type { Curve, Point } from '@/lib/geometry';
import { pathOf } from '@/lib/geometry';
import type { BoardProps } from '@/ui/game';
import { useGlide, useSize } from '@/ui/hooks';
import type { BoardLayout, Place } from './geometry';
import { LOBBY, centreOf, curveOf, layoutBoard, placeNotes, roomAt, routerOf, tagDrop, wallsOf } from './geometry';
import { names } from './names';
import type { SeatPlanAnswer, SeatPlanInstance, Walk } from './plan';
import { COLUMNS, METRES, isStuck, roomsApart, swapChange, swapped, walking } from './plan';
import type { EndScene, FillScene, Scene } from './scene';
import { endScene, fillScene, sceneOf, shareOf, times, verdictOf } from './scene';
import { boardText } from './words';
import './board.css';

/** How far a pointer moves before it drags. */
const DRAG_PX = 6;

/** A pointer that went down on a team: a tap so far, a drag once it has moved. */
interface Press {
  pointer: number;
  team: number;
  x: number;
  y: number;
  /** From the pointer to the middle of the tile. */
  dx: number;
  dy: number;
  dragging: boolean;
}

interface Drag {
  team: number;
  /** The middle of the tile, on the board. */
  x: number;
  y: number;
  /** The room under the pointer. */
  over: number | null;
}

/** Line i of the board, out of the list of numbers that says where every tile stands and how every line bends. */
function curveAt({ teams, walks }: SeatPlanInstance, i: number, at: readonly number[]): Curve {
  const [a, b] = walks[i] as Walk;
  const value = (k: number): number => at[k] as number;
  const bend = 2 * teams.length + 4 * i;
  return curveOf({ x: value(2 * a), y: value(2 * a + 1) }, { x: value(2 * b), y: value(2 * b + 1) }, [
    value(bend),
    value(bend + 1),
    value(bend + 2),
    value(bend + 3),
  ]);
}

function Floor({ layout }: { layout: BoardLayout }) {
  return (
    <svg className="sp-floor" width={layout.width} height={layout.height} aria-hidden="true">
      {wallsOf(layout).map(([x1, y1, x2, y2], i) => (
        <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />
      ))}
    </svg>
  );
}

export default function Board({
  lang,
  instance,
  answer,
  evaluation,
  commit,
  locked,
  fill,
  rival,
  show,
  target: par,
  say,
}: BoardProps<SeatPlanInstance, SeatPlanAnswer>) {
  const t = boardText[lang];
  const { rooms } = answer;
  const { rows, teams, walks } = instance;
  const total = teams.length;
  const root = useRef<HTMLDivElement>(null);
  const size = useSize(root);
  const layout = useMemo(() => (size ? layoutBoard(size.width, size.height, rows) : null), [size, rows]);
  const route = useMemo(() => (layout ? routerOf(layout) : null), [layout]);

  const building = !locked && !evaluation.complete;
  const polishing = !locked && evaluation.complete;
  /** The plan as optimaru has filled it in. Until it has, everything stands where it is. */
  const filled = fill && fill.answer.rooms.length === total ? fill : null;
  /** The team that moves in next. */
  const waiting = building || (fill && !filled && !evaluation.complete) ? rooms.length : null;
  // The team that was tapped and is about to change places with another.
  const [picked, setPicked] = useState<number | null>(null);
  // The room under the mouse or with the keyboard, and the team under the mouse.
  const [aimed, setAimed] = useState<number | null>(null);
  const [pointed, setPointed] = useState<number | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  // The room that has the keyboard, or had it last: the one stop of the Tab key.
  const [stop, setStop] = useState(0);
  const press = useRef<Press | null>(null);
  const dragged = useRef(false);
  // The room the pointer went down in: null beside the rooms, undefined when no pointer is down.
  const downIn = useRef<number | null | undefined>(undefined);

  // Whatever is in the hand belongs to the answer it was picked up in.
  useEffect(() => {
    press.current = null;
    setPicked(null);
    setDrag(null);
  }, [answer, locked]);

  const nameOf = (team: number): string => names[lang][teams[team] as number] as string;
  const teamIn = (room: number): number => rooms.indexOf(room);
  const free = (room: number | null): boolean => room !== null && !rooms.includes(room);

  // ---- what is to be seen ----
  const held = drag ? drag.team : null;
  const over = drag ? drag.over : null;
  const target = building ? (drag ? over : aimed) : null;
  const front = held ?? picked ?? waiting ?? (polishing ? pointed : null);
  // During the replay the engine's earlier answers come by, and nobody has the time to compare them room by room.
  const passing = rival !== null && typeof par === 'number' && walking(instance, rival.rooms) !== par;
  const scene = useMemo((): Scene | FillScene | EndScene => {
    if (filled) return fillScene(instance, rooms, filled.keep.rooms.length, filled.answer.rooms);
    if (locked && !fill) return endScene(instance, rooms, rival ? rival.rooms : null, passing ? 'rival' : show);
    const places: (Place | null)[] = teams.map((_, team) => rooms[team] ?? (team === waiting ? LOBBY : null));
    if (waiting !== null && target !== null && !rooms.includes(target)) places[waiting] = target;
    const other = held !== null && over !== null && waiting === null ? rooms.indexOf(over) : -1;
    return sceneOf(instance, held !== null && other >= 0 ? swapped(rooms, held, other) : places, front);
  }, [instance, teams, rooms, locked, fill, filled, rival, passing, show, waiting, target, held, over, front]);

  // First where each tile stands, then the bends of each line: all of it glides to where it belongs.
  const targets = useMemo(() => {
    if (!layout || !route) return [];
    const tiles = scene.tiles.flatMap((tile, team) => {
      if (drag && drag.team === team) return [drag.x, drag.y];
      const { x, y } = centreOf(layout, tile ? tile.place : LOBBY);
      return [x, y];
    });
    const bends = walks.flatMap(([a, b]) => {
      const [from, to] = [scene.tiles[a], scene.tiles[b]];
      return !from || !to || a === held || b === held ? [0, 0, 0, 0] : route(from.place, to.place);
    });
    return [...tiles, ...bends];
  }, [layout, route, scene, walks, drag, held]);
  const glide = useGlide(targets, held === null ? null : 2 * held, 2);
  // The numbers on the lines stand where the lines come to rest. A tile that is being dragged has none.
  const notes = useMemo(() => {
    // Without a size there is nowhere to stand yet.
    if (!layout || targets.length === 0) return [];
    const resting = scene.lines.map((line) => (line && line.walk[0] !== held && line.walk[1] !== held ? line : null));
    const noted = resting.flatMap((line, i) => (line && line.note ? [{ i, line, text: line.note }] : []));
    const spots = placeNotes(
      layout,
      resting.map((line, i) => (line && line.tone !== 'faint' ? curveAt(instance, i, targets) : null)),
      noted.map(({ i, line: { walk }, text }) => ({
        line: i,
        text,
        // How often a team walks to a partner stands beside the partner.
        at: walk[0] === front ? 0.66 : walk[1] === front ? 0.34 : 0.5,
      }))
    );
    return noted.map((note, k) => ({ ...note, spot: spots[k] as Point }));
  }, [layout, scene, targets, held, front, instance]);

  // ---- the moves ----
  const place = (room: number): void => {
    if (!free(room)) return;
    const next = [...rooms, room];
    // There is nothing left to decide about the last one.
    if (next.length === total - 1) next.push(teams.findIndex((_, other) => !next.includes(other)));
    commit({ rooms: next });
    // The standing hint would send the player looking for a swap that helps.
    if (next.length === total && isStuck(instance, next)) say(t.saidStuck);
  };
  const swap = (a: number, b: number): void => {
    const next = swapped(rooms, a, b);
    const said = t.saidSwap(nameOf(a), nameOf(b), swapChange(instance, rooms, a, b));
    commit({ rooms: next });
    say(isStuck(instance, next) ? `${said} ${t.saidStuck}` : said);
  };
  const putDown = (): void => {
    setPicked(null);
    say(null);
  };
  const tap = (room: number): void => {
    setStop(room);
    if (building) return place(room);
    const team = teamIn(room);
    if (picked === null) {
      setPicked(team);
      say(t.saidPick(nameOf(team)));
    } else if (team === picked) {
      putDown();
    } else {
      swap(picked, team);
    }
  };

  // ---- the pointer ----
  const at = (event: MouseEvent<HTMLDivElement>): { x: number; y: number } => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    dragged.current = false;
    if (locked || !layout || !event.isPrimary || event.button !== 0) return;
    const { x, y } = at(event);
    downIn.current = roomAt(layout, x, y);
    const tile = (event.target as Element).closest('[data-team]');
    if (!tile) return;
    const team = Number(tile.getAttribute('data-team'));
    if (building && team !== waiting) return;
    const [cx, cy] = [glide[2 * team] as number, glide[2 * team + 1] as number];
    press.current = { pointer: event.pointerId, team, x, y, dx: cx - x, dy: cy - y, dragging: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (locked || !layout) return;
    const { x, y } = at(event);
    const now = press.current;
    if (now && now.pointer === event.pointerId) {
      if (!now.dragging) {
        if (Math.hypot(x - now.x, y - now.y) < DRAG_PX) return;
        now.dragging = true;
        try {
          // The drop then comes here even when it happens beside the board.
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // The pointer is gone already: without the capture the drag ends at the edge of the board.
        }
        setPicked(null);
      }
      const room = roomAt(layout, x, y);
      setDrag({ team: now.team, x: x + now.dx, y: y + now.dy, over: room });
      if (polishing) {
        const other = room === null ? now.team : teamIn(room);
        say(other === now.team ? null : t.saidOver(nameOf(other), swapChange(instance, rooms, now.team, other)));
      }
    } else if (event.pointerType === 'mouse') {
      const tile = (event.target as Element).closest('[data-team]');
      setAimed(roomAt(layout, x, y));
      setPointed(tile ? Number(tile.getAttribute('data-team')) : null);
    }
  };
  const letGo = (event: PointerEvent<HTMLDivElement>, drop: boolean): void => {
    if (!drop && event.isPrimary) downIn.current = undefined;
    const now = press.current;
    if (!now || now.pointer !== event.pointerId) return;
    press.current = null;
    if (!now.dragging || !layout) return;
    // The click that a drag may end with is none.
    dragged.current = true;
    setDrag(null);
    setAimed(null);
    setPointed(null);
    const { x, y } = at(event);
    const room = drop ? roomAt(layout, x, y) : null;
    const other = room === null ? -1 : teamIn(room);
    if (building && room !== null) place(room);
    else if (polishing && other >= 0 && other !== now.team) swap(now.team, other);
    else if (polishing) say(null);
  };
  const onClick = (event: MouseEvent<HTMLDivElement>): void => {
    const pointer = event.detail > 0;
    const afterDrag = pointer && dragged.current;
    const from = pointer ? downIn.current : undefined;
    dragged.current = false;
    downIn.current = undefined;
    if (afterDrag || locked || !layout) return;
    // A room's own button knows its room, also without a pointer. Otherwise the pointer decides: the tile it is on may
    // have come there between the press and the release, and then the click belongs to neither of the two.
    const button = (event.target as Element).closest('button[data-room]');
    const { x, y } = at(event);
    const room = button ? Number(button.getAttribute('data-room')) : roomAt(layout, x, y);
    // Down in one room and up in another is no tap: somebody tried to drag what does not move.
    if (from !== undefined && from !== room) return;
    if (room !== null) tap(room);
    else if (picked !== null) putDown();
  };

  // ---- the keyboard: the arrows go from room to room, Enter or the space bar taps ----
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (locked || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'Escape' && (picked !== null || drag)) {
      press.current = null;
      setDrag(null);
      putDown();
      return;
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    const column = (stop % COLUMNS) + (step[0] as number);
    const row = Math.floor(stop / COLUMNS) + (step[1] as number);
    if (column < 0 || column >= COLUMNS || row < 0 || row >= rows) return;
    root.current?.querySelector<HTMLElement>(`button[data-room="${row * COLUMNS + column}"]`)?.focus();
  };

  const frame = {
    ref: root,
    className: 'sp',
    role: 'group',
    'aria-label': t.board(total),
    'data-phase': building ? 'building' : polishing ? 'polishing' : 'over',
  };
  if (!layout) return <div {...frame} />;

  /** Whom a team walks to and how often; with the distance when it has a room or is about to get one. */
  const partners = (team: number, room: number | null, there: (other: number) => boolean): string =>
    walks
      .flatMap(([a, b, count]) => {
        const other = a === team ? b : b === team ? a : -1;
        if (other < 0 || !there(other)) return [];
        const far = room === null || rooms[other] === undefined ? null : METRES * roomsApart(room, rooms[other]);
        return [t.partner({ name: nameOf(other), walks: count, metres: far })];
      })
      .join(', ');
  const labelOf = (room: number): string => {
    const where = t.room(Math.floor(room / COLUMNS) + 1, (room % COLUMNS) + 1);
    const team = teamIn(room);
    if (waiting !== null) {
      if (team >= 0) return t.taken(where, nameOf(team));
      return t.empty(
        where,
        nameOf(waiting),
        partners(waiting, room, (other) => other < waiting)
      );
    }
    if (picked === null)
      return t.pick(
        where,
        nameOf(team),
        partners(team, room, () => true)
      );
    if (team === picked) return t.putBack(where, nameOf(team));
    return t.swap(where, nameOf(team), nameOf(picked), swapChange(instance, rooms, picked, team));
  };

  // What a swap with the team in hand would change, on each of the others; while one is dragged, on the one under it.
  const inHand = polishing ? (held ?? picked) : null;
  const changeWith = (team: number): number | null => {
    if (inHand === null || team === inHand || (held !== null && rooms[team] !== over)) return null;
    return swapChange(instance, rooms, inHand, team);
  };
  const joint = filled ? (scene as FillScene) : null;
  const end = locked && !fill ? (scene as EndScene) : null;
  const verdict = joint ? shareOf(t, joint, nameOf) : end && !passing ? verdictOf(t, end) : null;
  /** Whether optimaru has seated this team in a plan that is the player's otherwise. A line is its second team's. */
  const by = (team: number): 'theirs' | undefined => (joint && team >= joint.kept ? 'theirs' : undefined);
  const style = (x: number, y: number): CSSProperties => ({
    transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`,
  });
  const later = waiting === null ? '' : laterOf(instance, waiting, nameOf);
  /** The whole plan in words, for whoever cannot see it. */
  const planSaid = (): string => {
    const inRooms = teams.map((_, room) => {
      const team = scene.tiles.findIndex((tile) => tile?.place === room);
      return team < 0 ? null : nameOf(team);
    });
    if (joint && joint.kept > 0 && joint.kept < total) return t.planAround(inRooms, joint.kept);
    return t.plan(inRooms, joint ? joint.kept === 0 : end?.whose === 'theirs');
  };

  return (
    <div
      {...frame}
      data-whose={end ? end.whose : 'mine'}
      data-held={held === null ? undefined : ''}
      style={
        {
          '--sp-tile-w': `${layout.tileWidth}px`,
          '--sp-tile-h': `${layout.tileHeight}px`,
          '--sp-font': `${layout.font}px`,
          '--sp-small': `${layout.small}px`,
          '--sp-head': `${layout.head}px`,
        } as CSSProperties
      }
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => letGo(event, true)}
      onPointerCancel={(event) => letGo(event, false)}
      onPointerLeave={() => {
        setAimed(null);
        setPointed(null);
      }}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      <Floor layout={layout} />

      <div className="sp-strip">
        {waiting !== null && (
          <>
            <span className="sp-next" role="status">
              {t.next}
              <span className="visually-hidden">: {nameOf(waiting)}</span>
            </span>
            {later && (
              <span className="sp-later">
                {t.later} {later}
              </span>
            )}
          </>
        )}
        {polishing &&
          (isStuck(instance, rooms) ? (
            <span className="sp-says">{t.stuck}</span>
          ) : (
            <Widths layout={layout} label={t.widths} walks={walks.map(([, , count]) => count)} />
          ))}
        {verdict && <span className="sp-says">{verdict}</span>}
      </div>

      {!locked &&
        Array.from({ length: total }, (_, room) => {
          const { x, y } = centreOf(layout, room);
          return (
            <button
              key={room}
              type="button"
              className="sp-room"
              data-room={room}
              data-free={(building && free(room)) || undefined}
              data-over={over === room || undefined}
              tabIndex={room === stop ? 0 : -1}
              aria-disabled={(building && !free(room)) || undefined}
              aria-label={labelOf(room)}
              style={{
                left: x - layout.roomWidth / 2,
                top: y - layout.roomHeight / 2,
                width: layout.roomWidth,
                height: layout.roomHeight,
              }}
              onFocus={(event) => {
                setStop(room);
                if (event.currentTarget.matches(':focus-visible')) setAimed(room);
              }}
              // A press on another room takes the focus from this one, and the mouse aims there already.
              onBlur={() => setAimed((now) => (now === room ? null : now))}
            />
          );
        })}

      {waiting !== null &&
        [LOBBY, ...teams.keys()].map((place) => {
          const { x, y } = centreOf(layout, place);
          return free(place) && <span key={place} className="sp-slot" style={style(x, y)} aria-hidden="true" />;
        })}

      <svg className="sp-lines" width={layout.width} height={layout.height} aria-hidden="true">
        {scene.lines.map(
          (line, i) =>
            line && (
              <path
                key={i}
                className="sp-line"
                data-by={by(line.walk[1])}
                data-tone={line.tone}
                data-open={line.strain === null || undefined}
                style={{ '--sp-strain': `${Math.round((line.strain ?? 0) * 100)}%` } as CSSProperties}
                d={pathOf(curveAt(instance, i, glide))}
                strokeWidth={(line.walk[2] * layout.stroke).toFixed(2)}
              />
            )
        )}
      </svg>

      {notes.map(({ i, line, text, spot }) => (
        <span
          key={`${i}-${text}`}
          className="sp-note"
          data-by={by(line.walk[1])}
          data-tone={line.tone}
          style={style(spot.x, spot.y)}
          aria-hidden="true"
        >
          {text}
        </span>
      ))}

      {(joint ?? end)?.before.map((team, room) => {
        if (team === null) return null;
        const { x, y } = centreOf(layout, room);
        return (
          <span key={room} className="sp-before" style={style(x, y + tagDrop(layout))} aria-hidden="true">
            {nameOf(team)}
          </span>
        );
      })}

      {scene.tiles.map((tile, team) => {
        if (!tile) return null;
        const change = changeWith(team);
        return (
          <span
            key={team}
            className="sp-tile"
            data-team={team}
            data-room={tile.place === LOBBY ? undefined : tile.place}
            data-look={tile.look}
            data-by={by(team)}
            data-last={joint?.last === team || undefined}
            data-pointed={(tile.look === 'front' && inHand === null && waiting === null) || undefined}
            data-waiting={team === waiting || undefined}
            data-held={team === held || undefined}
            style={style(glide[2 * team] as number, glide[2 * team + 1] as number)}
            aria-hidden="true"
          >
            {nameOf(team)}
            {change !== null && (
              <b className="sp-change" data-good={change < 0 || undefined}>
                {signed(change)}
              </b>
            )}
          </span>
        );
      })}

      {(joint ?? end) && <p className="visually-hidden">{planSaid()}</p>}
    </div>
  );
}

/** "Sales 9x, Data 2x": whom the waiting team will walk to among those that come after it, the busiest first. */
function laterOf({ walks }: SeatPlanInstance, waiting: number, nameOf: (team: number) => string): string {
  return walks
    .filter(([a]) => a === waiting)
    .sort(([, , one], [, , other]) => other - one)
    .map(([, b, count]) => `${nameOf(b)}\u00a0${times(count)}`)
    .join(', ');
}

/** What the width of a line says. */
function Widths({ layout, label, walks }: { layout: BoardLayout; label: string; walks: readonly number[] }) {
  const counts = [...new Set(walks)].sort((one, other) => one - other);
  return (
    <span className="sp-widths" aria-hidden="true">
      {counts.map((count) => (
        <span key={count}>
          <i style={{ height: `${(count * layout.stroke).toFixed(1)}px` }} />
          {times(count)}
        </span>
      ))}
      {label}
    </span>
  );
}
