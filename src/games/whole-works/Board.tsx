// Whole Works' board: one week from top to bottom, the way the paint takes. The line's switches, the nights in the
// store, the trucks' switches with the orders they carry, and the books of the four departments.
//
// A tap turns a switch over. The orders find their way by themselves (week.ts); the board shows where they went and
// what the tap changed in every department, which is what the game is about.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import type { BoardProps } from '@/ui/game';
import { ExactSolver } from './exact';
import { model } from './model';
import type { WeekView } from './view';
import { allBy, besides, colourName, departmentsOf, paints, viewOf } from './view';
import type { WholeWorksAnswer, WholeWorksInstance } from './week';
import { bookWeek, flip, switchesBetween } from './week';
import { words } from './words';
import './board.css';

type Calendar = 'runs' | 'trips';

const paintOf = (colour: number): CSSProperties =>
  ({ '--ww-paint': `var(--series-${paints[colour] as number})` }) as CSSProperties;
/** Three chips stand one above the other on a phone; more of them stand in pairs, which leaves no room for the days. */
const manyOf = (chips: number): string | undefined => (chips > 3 ? 'pairs' : chips > 2 ? 'three' : undefined);
const signed = (change: number): string => (change > 0 ? `+${change}` : `\u2212${-change}`);

export default function Board({
  lang,
  instance,
  answer,
  commit,
  locked,
  rival,
  show,
  fill,
  target,
  say,
}: BoardProps<WholeWorksInstance, WholeWorksAnswer>) {
  const t = words[lang];
  const root = useRef<HTMLDivElement>(null);
  const rivalTotal = rival ? bookWeek(instance, rival).total : null;
  const compared = locked && !fill && rival !== null;
  // During the replay the engine's earlier weeks come by, and there is nothing to say about them yet.
  const over = compared && (typeof target !== 'number' || rivalTotal === target);

  // ---- the weeks of two departments that plan one after the other: only to look at, and only at the end ----
  const [first, setFirst] = useState<number | null>(null);
  useEffect(() => setFirst(null), [show, over, instance]);
  const departmentWeeks = useMemo(() => {
    if (!over) return null;
    const solver = new ExactSolver(instance);
    return [solver.departments('production'), solver.departments('delivery')];
  }, [over, instance]);
  const picked = over && first !== null ? (departmentWeeks?.[first] ?? null) : null;

  const view = useMemo((): WeekView => {
    if (fill) return viewOf(instance, fill.answer, (calendar, at) => (fill.keep[calendar][at] ? 'mine' : 'theirs'));
    if (picked) return viewOf(instance, picked.answer, allBy('none'));
    if (rival && show === 'both') return viewOf(instance, rival, besides('theirs', answer));
    if (rival && show === 'rival') return viewOf(instance, rival, allBy('theirs'));
    return viewOf(instance, answer, allBy('mine'));
  }, [instance, answer, rival, show, fill, picked]);

  // ---- what the last change did to every department ----
  const [last, setLast] = useState<{ answer: WholeWorksAnswer; change: readonly number[] | null }>({
    answer,
    change: null,
  });
  if (last.answer !== answer) {
    const before = departmentsOf(bookWeek(instance, last.answer));
    const now = departmentsOf(bookWeek(instance, answer));
    setLast({
      answer,
      // Another board, or a stored one coming back, is no change of the player's.
      change:
        !locked && last.answer.runs.length === answer.runs.length && switchesBetween(last.answer, answer) === 1
          ? now.map((cost, i) => cost - (before[i] as number))
          : null,
    });
  }

  const press = (calendar: Calendar, row: number, day: number): void => {
    if (locked) return;
    const cell = (calendar === 'runs' ? view.line : view.road)[row]?.[day];
    if (!cell) return;
    if (!cell.on && cell.full) {
      const name = t.days[day] as string;
      say(calendar === 'runs' ? t.runsFull(name, instance.runsPerDay) : t.tripsFull(name, instance.tripsPerDay));
      return;
    }
    commit(flip(instance, answer, calendar, row, day));
  };

  // ---- the keyboard: each table is one stop of the Tab key, and the arrows go from switch to switch ----
  const [stops, setStops] = useState({ runs: 0, trips: 0 });
  const onKeyDown = (calendar: Calendar, rows: number) => (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const at = Math.min(stops[calendar], rows * instance.days - 1);
    const [row, day] = [Math.floor(at / instance.days), at % instance.days];
    const to = {
      ArrowLeft: [row, day - 1],
      ArrowRight: [row, day + 1],
      ArrowUp: [row - 1, day],
      ArrowDown: [row + 1, day],
      Home: [row, 0],
      End: [row, instance.days - 1],
    }[event.key];
    if (!to) return;
    event.preventDefault();
    const [nextRow, nextDay] = to as [number, number];
    if (nextRow < 0 || nextRow >= rows || nextDay < 0 || nextDay >= instance.days) return;
    root.current?.querySelector<HTMLElement>(`[data-spot="${calendar}-${nextRow}-${nextDay}"]`)?.focus();
  };

  const table = (
    calendar: Calendar,
    label: string,
    cells: WeekView['line'] | WeekView['road'],
    head: (row: number) => ReactNode,
    nameOf: (row: number, day: number) => string,
    inside: (row: number, day: number) => ReactNode
  ): ReactNode => (
    <div
      className="ww-table"
      role="grid"
      aria-label={label}
      style={{ flexGrow: cells.length }}
      onKeyDown={onKeyDown(calendar, cells.length)}
    >
      {cells.map((row, r) => (
        <div key={r} className="ww-row" role="row" style={calendar === 'runs' ? paintOf(r) : undefined}>
          <div className="ww-label" role="rowheader">
            {head(r)}
          </div>
          {row.map((cell, day) => {
            const at = r * instance.days + day;
            return (
              <div key={day} className="ww-cell" role="gridcell">
                <button
                  type="button"
                  className="ww-switch"
                  data-spot={`${calendar}-${r}-${day}`}
                  data-kind={calendar}
                  data-on={cell.on || undefined}
                  data-by={cell.by}
                  data-full={(!locked && !cell.on && cell.full) || undefined}
                  aria-pressed={cell.on}
                  aria-disabled={locked || (!cell.on && cell.full) || undefined}
                  aria-label={nameOf(r, day)}
                  tabIndex={at === Math.min(stops[calendar], cells.length * instance.days - 1) ? 0 : -1}
                  onFocus={() => setStops((now) => ({ ...now, [calendar]: at }))}
                  onClick={() => press(calendar, r, day)}
                >
                  {inside(r, day)}
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );

  const costs = departmentsOf(view.books);
  const most = Math.max(1, ...costs);
  const change = !locked && last.answer === answer ? last.change : null;
  const same = rival !== null && switchesBetween(answer, rival) === 0;
  const verdict = fill
    ? t.kept
    : picked && first !== null
      ? t.lesson(
          first,
          model.format(picked.total, lang),
          rivalTotal !== null && picked.total > rivalTotal ? model.format(picked.total - rivalTotal, lang) : null
        )
      : over
        ? same
          ? t.same
          : t[show === 'both' ? 'both' : show === 'mine' ? 'mine' : 'theirs']
        : null;

  return (
    <div className="ww" ref={root}>
      <div className="ww-in" data-locked={locked || undefined}>
        <div className="ww-row ww-days" aria-hidden="true">
          <span />
          {t.days.map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>

        <p className="ww-title">
          <b>{t.departments[0]}</b> {t.line(instance)}
        </p>
        {table(
          'runs',
          t.lineTable,
          view.line,
          (colour) => (
            <span className="ww-swatch">{colourName(colour)}</span>
          ),
          (colour, day) => {
            const { due, on, boxes } = view.line[colour]![day]!;
            return t.run(t.days[day]!, colourName(colour), due, on, boxes);
          },
          (colour, day) => {
            const { due, on, boxes } = view.line[colour]![day]!;
            return (
              <>
                {on && <b className="ww-made">{boxes}</b>}
                {due > 0 && (
                  <span className="ww-dots">
                    {Array.from({ length: due }, (_, i) => (
                      <i key={i} />
                    ))}
                  </span>
                )}
              </>
            );
          }
        )}

        <p className="ww-title">
          <b>{t.departments[1]}</b> {t.store(instance)}
        </p>
        <div className="ww-row ww-store">
          <span />
          <div className="ww-nights">
            {view.nights.map((boxes, night) => (
              <div
                key={night}
                className="ww-night"
                role="img"
                aria-label={t.night(t.days[night]!, boxes.length)}
                style={{ left: `${((night + 1) * 100) / instance.days}%` }}
              >
                {boxes.length > 0 && <b>{boxes.length}</b>}
                <span>
                  {boxes.map((colour, i) => (
                    <i key={i} style={paintOf(colour)} />
                  ))}
                </span>
              </div>
            ))}
          </div>
        </div>

        <p className="ww-title">
          <b>{t.departments[2]}</b> {t.road(instance)}
        </p>
        {table(
          'trips',
          t.roadTable,
          view.road,
          (region) => (
            <>
              <span>{t.region(region)}</span>
              <b>{instance.tripCost[region]}</b>
            </>
          ),
          (region, day) => {
            const { on, chips } = view.road[region]![day]!;
            const orders = chips.map((chip) => t.order(colourName(chip.colour), chip.boxes, chip.look, chip.daysLate));
            return t.trip(t.days[day]!, region, on, orders.join(', '));
          },
          (region, day) => (
            <span className="ww-chips" data-many={manyOf(view.road[region]![day]!.chips.length)}>
              {view.road[region]![day]!.chips.map((chip) => (
                <span
                  key={chip.order}
                  className="ww-chip"
                  data-look={chip.look}
                  data-late={chip.daysLate > 0 || undefined}
                  style={paintOf(chip.colour)}
                >
                  {colourName(chip.colour)}
                  {chip.boxes}
                  {chip.daysLate > 0 && <em>+{chip.daysLate}</em>}
                </span>
              ))}
            </span>
          )
        )}

        <dl className="ww-books">
          {costs.map((cost, i) => (
            <div key={i} data-late={i === 3 || undefined}>
              <dt>{t.departments[i]}</dt>
              <dd>
                {cost}
                {change !== null && change[i] !== 0 && (
                  <em data-good={(change[i] as number) < 0 || undefined}>{signed(change[i] as number)}</em>
                )}
              </dd>
              <i style={{ width: `${(cost * 100) / most}%` }} />
            </div>
          ))}
        </dl>

        {(verdict || compared) && (
          // Its place is kept from the start of the replay: the week above must not jump.
          <div className="ww-end">
            {compared && (
              <div className="ww-weeks">
                {departmentWeeks?.map(
                  (week, i) =>
                    week && (
                      <button
                        key={i}
                        type="button"
                        data-spot={`first-${i}`}
                        aria-pressed={first === i}
                        onClick={() => setFirst(first === i ? null : i)}
                      >
                        {t.first[i]} <b>{model.format(week.total, lang)}</b>
                      </button>
                    )
                )}
              </div>
            )}
            <p role="status">{verdict}</p>
          </div>
        )}
      </div>
    </div>
  );
}
