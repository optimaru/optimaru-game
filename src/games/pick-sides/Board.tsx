// Pick Sides' board: two columns of people, and the rivalries between them.
//
// While somebody has no team, the board asks about one person after the other, and its two halves are the two answers.
// Once everybody has a team, a tap on a row sends that person to the other side. A person only ever moves sideways, so
// what a move did can be read off the lines: apart they cross the middle, together they bulge out in red. Dragging a
// person sideways does the same as the taps, and shows it on the way.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import type { Lang } from '@/i18n';
import { signed } from '@/lib/format';
import type { Curve, Point } from '@/lib/geometry';
import { pathOf } from '@/lib/geometry';
import type { BoardProps } from '@/ui/game';
import { useGlide, useSize } from '@/ui/hooks';
import type { BoardLayout } from './geometry';
import { SIGN_SHAPE, bulgesOf, curveOf, endsOf, layoutBoard, placeSigns, placeX, rowY, thickness } from './geometry';
import type { PickSidesAnswer, PickSidesInstance, Rivalry, Side, Team } from './model';
import { LEFT, RIGHT, WAITING, isPeak, pointsApart, strengthOf, switchGain, switched } from './model';
import { names } from './names';
import type { LineLook } from './scene';
import { endScene, fillScene, placeOf, playScene, sidesOf, stripOf } from './scene';
import { boardText } from './words';
import './board.css';

const TEAMS: readonly Team[] = [LEFT, RIGHT];
const sideName = (team: Team): 'left' | 'right' => (team === LEFT ? 'left' : 'right');

/** How far a pointer moves sideways before it drags, and how far from the middle an undecided person is let go. */
const DRAG_PX = 8;
const LET_GO = 0.3;

/** "Theo 2, Mina 1": a person's rivals on one team, and how strong each rivalry is. */
function rivalsOn(instance: PickSidesInstance, side: readonly Side[], person: number, team: Team, lang: Lang): string {
  return instance.people
    .flatMap((name, other) => {
      const strength = side[other] === team ? strengthOf(instance, person, other) : 0;
      return strength > 0 ? [`${names[lang][name]} ${strength}`] : [];
    })
    .join(', ');
}

/** The rivalries: a curve for each, and on the arcs a sign that says what it costs, filled where the arc stands out. */
function Lines({
  layout,
  lines,
  signs,
}: {
  layout: BoardLayout;
  lines: ReadonlyArray<LineLook & { curve: Curve }>;
  signs: ReadonlyArray<LineLook & { at: Point }>;
}) {
  const high = layout.sign;
  const wide = high * SIGN_SHAPE;
  return (
    <svg className="ps-lines" width={layout.width} height={layout.height} aria-hidden="true">
      <line className="ps-middle" x1={layout.width / 2} x2={layout.width / 2} y1={layout.head} y2={layout.height} />
      {lines.map(({ rivalry: [a, b, strength], kind, tone, by, curve }) => (
        <path
          key={`${a}-${b}`}
          className="ps-line"
          data-kind={kind}
          data-tone={tone}
          data-by={by}
          d={pathOf(curve)}
          strokeWidth={thickness(layout, strength).toFixed(2)}
        />
      ))}
      {signs.map(({ rivalry: [a, b, strength], tone, at: { x, y } }) => (
        <g
          key={`${a}-${b}`}
          className="ps-sign"
          data-tone={tone}
          style={{ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)` }}
        >
          <rect x={-wide} y={-high} width={2 * wide} height={2 * high} rx={high} />
          <text fontSize={high * 1.45} dy="0.36em">
            {signed(-strength)}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** A pointer that went down on a person: a tap so far, a drag once it has moved sideways. */
interface Press {
  pointer: number;
  person: number;
  x: number;
  y: number;
  /** Where the person stood. */
  from: number;
  dragging: boolean;
}

export default function Board({
  lang,
  instance,
  answer,
  evaluation,
  commit,
  locked,
  rival,
  show,
  fill,
  say,
}: BoardProps<PickSidesInstance, PickSidesAnswer>) {
  const t = boardText[lang];
  const { side } = answer;
  const people = instance.people.length;
  const root = useRef<HTMLDivElement>(null);
  const size = useSize(root);
  const layout = useMemo(() => (size ? layoutBoard(size.width, size.height, people) : null), [size, people]);
  const ends = useMemo(() => endsOf(instance), [instance]);

  const building = !locked && !evaluation.complete;
  const polishing = !locked && evaluation.complete;
  // Whom the player wants to decide about next, out of the order.
  const [picked, setPicked] = useState<number | null>(null);
  const asked = !building ? null : picked !== null && side[picked] === WAITING ? picked : side.indexOf(WAITING);
  // Whose rivalries stand out: who is under the mouse or has the keyboard, else who moved last.
  const [pointed, setPointed] = useState<number | null>(null);
  const [last, setLast] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ person: number; place: number } | null>(null);
  const press = useRef<Press | null>(null);
  const dragged = useRef(false);

  // A drag belongs to the answer it began in.
  useEffect(() => {
    press.current = null;
    setDrag(null);
  }, [answer, locked]);

  const nameOf = (person: number): string => names[lang][instance.people[person] as number] as string;

  // ---- what is to be seen ----
  /** Where a person ends up who is let go at a place. */
  const teamAt = (at: number): Side => (building && Math.abs(at) < LET_GO ? WAITING : at < 0 ? LEFT : RIGHT);
  const held = drag ? drag.person : null;
  const heldAt = drag ? drag.place : 0;
  const aim = drag ? teamAt(drag.place) : null;
  const lit = held ?? (building ? asked : polishing ? (pointed ?? last) : null);
  const scene = useMemo(() => {
    if (fill) return fillScene(instance, side, fill.keep.side, fill.answer.side);
    if (locked) return endScene(instance, side, rival ? rival.side : null, show);
    const now = held === null || aim === null ? side : side.map((team, person) => (person === held ? aim : team));
    return playScene(instance, now, building ? lit : null, lit);
  }, [instance, side, locked, rival, show, fill, building, lit, held, aim]);
  // First where each person stands, then how far out each rivalry's arc goes: all of it glides to where it belongs.
  const targets = useMemo(() => {
    const places = scene.side.map((team, person) => (person === held ? heldAt : placeOf(team)));
    return [...places, ...bulgesOf(instance, sidesOf(instance, scene.side))];
  }, [instance, scene.side, held, heldAt]);
  const glide = useGlide(targets, held);
  const placeNow = (person: number): number => (person === held ? heldAt : (glide[person] as number));

  // ---- the moves ----
  const place = (person: number, team: Team): void => {
    const next = side.map((now, other) => (other === person ? team : now));
    const apart = pointsApart(instance, next) - pointsApart(instance, side);
    const lost = switchGain(instance, next, person) + apart;
    setPicked(null);
    setLast(person);
    commit({ side: next });
    if (isPeak(instance, next)) say(t.saidPeakFirst);
    else if (next.includes(WAITING) && apart + lost > 0) say(t.saidPlaced(nameOf(person), team, apart, lost));
  };
  const send = (person: number): void => {
    const gain = switchGain(instance, side, person);
    const next = switched(side, person);
    setLast(person);
    commit({ side: next });
    const said = t.saidSwitched(nameOf(person), signed(gain));
    say(isPeak(instance, next) ? `${said} ${t.saidPeak}` : said);
  };

  // ---- dragging ----
  const onPointerCancel = (): void => {
    press.current = null;
    setDrag(null);
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    dragged.current = false;
    if (locked || !event.isPrimary || event.button !== 0) return;
    // A press whose end the browser never told of (a gesture of the system) ends here.
    onPointerCancel();
    const row = (event.target as Element).closest('[data-person]');
    const person = row ? Number(row.getAttribute('data-person')) : asked;
    if (person === null) return;
    const from = placeOf(side[person] as Side);
    press.current = { pointer: event.pointerId, person, x: event.clientX, y: event.clientY, from, dragging: false };
  };
  /** Where the person is who goes along with the pointer. */
  const carried = (now: Press, event: PointerEvent<HTMLDivElement>): number => {
    const reach = layout ? layout.width / 2 - layout.left : 1;
    return Math.max(-1, Math.min(1, now.from + (event.clientX - now.x) / reach));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const now = press.current;
    if (!now || now.pointer !== event.pointerId) return;
    if (!now.dragging) {
      const across = Math.abs(event.clientX - now.x);
      if (across < DRAG_PX || across < Math.abs(event.clientY - now.y)) return;
      now.dragging = true;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // The pointer is gone already: without the capture the drag ends at the edge of the board.
      }
    }
    setDrag({ person: now.person, place: carried(now, event) });
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>): void => {
    const now = press.current;
    if (!now || now.pointer !== event.pointerId) return;
    press.current = null;
    if (!now.dragging) return;
    // The click that a drag may end with is none.
    dragged.current = true;
    setDrag(null);
    const team = teamAt(carried(now, event));
    if (team === WAITING || team === side[now.person]) return;
    if (building) place(now.person, team);
    else send(now.person);
  };
  const onClickCapture = (event: MouseEvent<HTMLDivElement>): void => {
    if (dragged.current && event.detail > 0) event.stopPropagation();
    dragged.current = false;
  };

  // ---- the keyboard: left and right move a person, up and down go from one to the next ----
  const focus = (what: string): void => root.current?.querySelector<HTMLElement>(what)?.focus({ preventScroll: true });
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (locked || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'Escape') setPicked(null);
    const across = event.key === 'ArrowLeft' ? LEFT : event.key === 'ArrowRight' ? RIGHT : null;
    const along = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (across === null && along === 0) return;
    event.preventDefault();
    if (asked !== null) {
      if (across !== null) return place(asked, across);
      const waiting = side.flatMap((team, person) => (team === WAITING ? [person] : []));
      const next = waiting.indexOf(asked) + along + waiting.length;
      setPicked(waiting[next % waiting.length] as number);
      return;
    }
    const person = pointed ?? last ?? 0;
    if (across === null) focus(`button[data-person="${(person + along + people) % people}"]`);
    else if (side[person] !== across) send(person);
  };
  // The halves and the rows take turns: when the one that had the keyboard goes, the other gets it.
  const inside = useRef(false);
  useEffect(() => {
    if (!inside.current || locked || root.current?.contains(document.activeElement)) return;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    focus(building ? '.ps-half' : `button[data-person="${last ?? 0}"]`);
    // Only when one takes over from the other.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [building, locked]);

  const frame = {
    ref: root,
    className: 'ps',
    role: 'group',
    'aria-label': t.board(people),
    'data-phase': building ? 'building' : polishing ? 'polishing' : 'over',
  };
  if (!layout) return <div {...frame} />;

  const curveAt = (rivalry: Rivalry, at: (person: number) => number, bulges: readonly number[]): Curve => {
    const i = instance.rivalries.indexOf(rivalry);
    const [a, b] = rivalry;
    return curveOf(layout, rivalry, at(a), at(b), ends[i] as readonly [number, number], bulges[people + i] as number);
  };
  const lines = scene.lines.map((line) => ({ ...line, curve: curveAt(line.rivalry, placeNow, glide) }));
  // A sign stands where its arc comes to rest. The arcs of somebody who is being dragged have none until then.
  const arcs = scene.lines.filter(({ rivalry: [a, b], kind }) => kind === 'clash' && a !== held && b !== held);
  const places = placeSigns(
    layout,
    arcs.map(({ rivalry }) => curveAt(rivalry, (person) => targets[person] as number, targets)),
    targets.slice(0, people)
  );
  const signs = arcs.map((arc, i) => ({ ...arc, at: places[i] as Point }));
  const compared = locked && !fill && rival !== null && show !== 'mine' ? rival.side : null;
  const strip = stripOf(lang, instance, locked && !fill ? side : scene.side, compared, show);

  const rowStyle = (person: number): CSSProperties => ({ top: layout.head + person * layout.row, height: layout.row });
  /** Whether this is a rival of the person in front, on the same team. */
  const against = (person: number): boolean =>
    lit !== null && scene.side[person] === scene.side[lit] && scene.side[lit] !== WAITING
      ? strengthOf(instance, person, lit) > 0
      : false;
  const chipStyle = (at: number): CSSProperties => ({
    transform: `translate(${(placeX(layout, at) - layout.chipWidth / 2).toFixed(1)}px, -50%)`,
  });

  return (
    <div
      {...frame}
      data-held={held === null ? undefined : ''}
      style={
        {
          '--ps-chip-w': `${layout.chipWidth}px`,
          '--ps-chip-h': `${layout.chipHeight}px`,
          '--ps-font': `${layout.font}px`,
          '--ps-tie': `${Math.round(layout.sign * 2)}px`,
        } as CSSProperties
      }
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onClickCapture={onClickCapture}
      onKeyDown={onKeyDown}
      onFocus={() => {
        inside.current = true;
      }}
      onBlur={() => {
        inside.current = false;
      }}
    >
      <div className="ps-strip" style={{ height: layout.head }}>
        {TEAMS.map((team) => (
          <span key={team} className="ps-team" data-side={sideName(team)}>
            {t.team[team]}
            {strip.lost[team] > 0 && <b className="ps-lost">{signed(-strip.lost[team])}</b>}
          </span>
        ))}
        <span className="ps-says" data-asks={asked !== null || undefined} role={locked ? undefined : 'status'}>
          {asked === null ? strip.middle : t.ask(nameOf(lit ?? asked))}
        </span>
      </div>
      {!polishing && (
        <p className="visually-hidden">
          {t.summary(
            scene.side.map((team, person) => [nameOf(person), team]),
            compared ? 'theirs' : fill && !scene.side.includes(WAITING) ? 'filled' : 'mine',
            scene.chips.flatMap(({ look }, person) => (look === 'moved' ? [nameOf(person)] : []))
          )}
        </p>
      )}

      {asked !== null &&
        TEAMS.map((team) => (
          <button
            key={team}
            type="button"
            className="ps-half"
            data-side={sideName(team)}
            data-aim={aim === team || undefined}
            onClick={() => place(asked, team)}
            aria-label={t.put(nameOf(asked), team, rivalsOn(instance, side, asked, team, lang))}
          />
        ))}

      <Lines layout={layout} lines={lines} signs={signs} />

      {scene.chips.map(({ look }, person) => {
        const name = nameOf(person);
        const style = chipStyle(placeNow(person));
        const chip = (
          <span className="ps-chip" data-look={look} style={style} aria-hidden="true">
            {name}
          </span>
        );
        if (polishing) {
          const team = side[person] as Team;
          const other = (1 - team) as Team;
          return (
            <button
              key={person}
              type="button"
              className="ps-row"
              data-person={person}
              data-lit={person === lit || undefined}
              data-against={against(person) || undefined}
              style={rowStyle(person)}
              tabIndex={person === (pointed ?? last ?? 0) ? 0 : -1}
              onClick={() => send(person)}
              onPointerEnter={(event) => event.pointerType === 'mouse' && setPointed(person)}
              onPointerLeave={(event) => event.pointerType === 'mouse' && setPointed(null)}
              onFocus={() => setPointed(person)}
              onBlur={() => setPointed(null)}
              aria-label={t.row(
                name,
                team,
                rivalsOn(instance, side, person, team, lang),
                rivalsOn(instance, side, person, other, lang)
              )}
            >
              {chip}
            </button>
          );
        }
        return (
          <div
            key={person}
            className="ps-row"
            data-look={look}
            data-person={person}
            data-against={against(person) || undefined}
            style={rowStyle(person)}
          >
            {look === 'asked' &&
              TEAMS.map((team) => (
                <span key={team} className="ps-slot" style={chipStyle(placeOf(team))} aria-hidden="true">
                  {team === LEFT ? '\u2190' : '\u2192'}
                </span>
              ))}
            {look === 'moved' && (
              <span className="ps-ghost" style={chipStyle(placeOf(side[person] as Side))} aria-hidden="true">
                {name}
              </span>
            )}
            {building && side[person] === WAITING && person !== asked ? (
              // It stays the same element while the person is dragged, whatever it looks like.
              <button
                type="button"
                className="ps-chip"
                data-look={look}
                style={style}
                tabIndex={-1}
                onClick={() => setPicked(person)}
                aria-label={t.take(name)}
              >
                {name}
              </button>
            ) : (
              chip
            )}
          </div>
        );
      })}

      {/* How strong each rivalry of the person in front is, beside the rival; on an arc the sign says it. */}
      {lit !== null &&
        lines.map(({ rivalry: [a, b, strength], kind, curve }) => {
          if (kind === 'clash' || (a !== lit && b !== lit)) return null;
          // On the line, where it leaves the rival's chip: a little outside, so that it covers nothing of a long name.
          const [end, control] = a === lit ? [curve[3], curve[2]] : [curve[0], curve[1]];
          const x = end.x + Math.sign(control.x - end.x) * layout.sign * 0.5;
          const at = `translate(${x.toFixed(1)}px, ${rowY(layout, a === lit ? b : a).toFixed(1)}px)`;
          return (
            <span key={`${a}-${b}`} className="ps-tie" data-kind={kind} style={{ transform: at }} aria-hidden="true">
              <span>{strength}</span>
            </span>
          );
        })}
    </div>
  );
}
