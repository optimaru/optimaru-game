// Shop Floor's board: a chart with a row for every machine, and under it a button for every job.
//
// While the plan is made, a press on a job sends its next step to its machine. Once every step has its place the jobs
// fold away and the chart is polished: the steps that decide the end are outlined, a mark stands between any two of
// them that are neighbours on a machine, and a press on it swaps them. Any block can be picked up, by a press or by
// dragging it, and moved past its neighbours. At the end optimaru's chart stands under the player's, on one scale of
// time, with what stands elsewhere in full colour.
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent, RefObject } from 'react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BoardProps } from '@/ui/game';
import { prefersCalm } from '@/ui/hooks';
import type { Finish, Look } from './Chart';
import Chart, { colorOf, placeOf, share } from './Chart';
import Jobs from './Jobs';
import { format, jobName } from './model';
import type { Block, Move, Pair, Plan, ShopFloorAnswer, ShopFloorInstance } from './plan';
import { decidingPairs, moveAhead, moveTo, planOf, slackOf, stepCount } from './plan';
import { machines } from './signs';
import { linksOf, markSize, movedSteps, placeOfHeld, samePlan, spanOf, storeys } from './view';
import { t } from './words';
import './board.css';

/** A press this near to a mark is meant for it, in pixels. */
const REACH = 24;
/** Two marks with less than this between them stand one above the other. */
const MARK_ROOM = 4;
/** A pointer that has moved this far drags. */
const DRAG_FROM = 7;
const FLIGHT_MS = 240;
/** For so long after the last step a press on the chart is one tap too many on the jobs that stood there. */
const FOLD_MS = 300;

/** A block that is being dragged: how far from the left edge of the chart it is, and its place in the row by that. */
interface Held {
  id: number;
  left: number;
  place: number;
}

/** The pointer that is down on a block, and where on the block it took hold. */
interface Grip {
  id: number;
  pointer: number;
  x: number;
  offset: number;
  dragging: boolean;
}

interface Mark extends Pair {
  key: string;
  time: number;
  storey: number;
}

/** Something about the size of an element, kept up to date. It is known before the element is painted. */
function useMeasured<T extends number | boolean | null>(
  ref: RefObject<HTMLElement | null>,
  measure: (element: HTMLElement) => T,
  before: T
): T {
  const [value, setValue] = useState(before);
  const latest = useRef(measure);
  latest.current = measure;
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const look = (): void => setValue(latest.current(element));
    look();
    const observer = new ResizeObserver(look);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return value;
}

/** What the arrow keys move among, as it stands on the screen: rows from top to bottom, each from left to right. */
function spotsOf(root: HTMLElement): HTMLElement[][] {
  const rows = new Map<string, HTMLElement[]>();
  for (const spot of root.querySelectorAll<HTMLElement>('[data-spot]')) {
    if (spot.closest('[inert]')) continue;
    const row = spot.dataset.row ?? `job ${Math.round(spot.getBoundingClientRect().top)}`;
    rows.set(row, [...(rows.get(row) ?? []), spot]);
  }
  const middle = (spot: HTMLElement): number => {
    const { left, width } = spot.getBoundingClientRect();
    return left + width / 2;
  };
  const top = (row: HTMLElement[]): number => Math.min(...row.map((spot) => spot.getBoundingClientRect().top));
  return [...rows.values()].map((row) => row.sort((a, b) => middle(a) - middle(b))).sort((a, b) => top(a) - top(b));
}

/** The spot an arrow key leads to. */
function neighbour(root: HTMLElement, from: HTMLElement, key: string): HTMLElement | undefined {
  const rows = spotsOf(root);
  const y = rows.findIndex((row) => row.includes(from));
  const row = rows[y];
  if (!row) return undefined;
  if (key === 'ArrowLeft') return row[row.indexOf(from) - 1];
  if (key === 'ArrowRight') return row[row.indexOf(from) + 1];
  const { left, width } = from.getBoundingClientRect();
  const away = (spot: HTMLElement): number => {
    const box = spot.getBoundingClientRect();
    return Math.abs(box.left + box.width / 2 - left - width / 2);
  };
  return [...(rows[key === 'ArrowUp' ? y - 1 : y + 1] ?? [])].sort((a, b) => away(a) - away(b))[0];
}

type Props = BoardProps<ShopFloorInstance, ShopFloorAnswer>;

export default function Board(props: Props) {
  const box = useRef<HTMLDivElement>(null);
  // In the home page's box, and for many jobs on a phone, the jobs stand in two columns.
  const compact = useMeasured<boolean | null>(
    box,
    ({ clientWidth, clientHeight }) => clientHeight <= 360 || (clientWidth < 480 && props.instance.jobs.length > 4),
    null
  );
  // Nothing is drawn before that is known: jobs that rearrange themselves slide away under the first tap.
  return (
    <div className="sf" ref={box}>
      {compact !== null && <Floor {...props} compact={compact} />}
    </div>
  );
}

function Floor({
  lang,
  instance,
  answer,
  evaluation,
  commit,
  locked,
  rival,
  show,
  target = null,
  fill = null,
  say,
  compact,
}: Props & { compact: boolean }) {
  const words = t[lang];
  const root = useRef<HTMLDivElement>(null);
  const plot = useRef<HTMLDivElement>(null);
  const width = useMeasured(plot, (element) => element.clientWidth, 0);
  const size = useMeasured(plot, (element) => markSize(element.clientHeight / instance.machines), 28);
  const { order } = answer;
  const plan = useMemo(() => planOf(instance, answer), [instance, answer]);
  const slack = useMemo(() => slackOf(plan), [plan]);
  // Asked to go on from here, optimaru leaves the player's steps where they are and places the rest. The steps that
  // stay, by the turn in which the player gave them out.
  const filled = useMemo(() => fill && planOf(instance, fill.answer), [instance, fill]);
  const kept = useMemo(
    () => new Map(fill ? planOf(instance, fill.keep).blocks.map((block, i) => [block.id, i + 1]) : []),
    [instance, fill]
  );
  const theirs = useMemo(
    () => (locked && rival && !fill ? planOf(instance, rival) : null),
    [locked, rival, fill, instance]
  );
  const span = spanOf(instance, plan.end, theirs?.end ?? target ?? 0, filled?.end ?? 0);
  const building = !locked && !evaluation.complete;
  const polishing = !locked && evaluation.complete;
  /** The job whose next step is shown where it would land. */
  const [aimed, setAimed] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  /** The one stop of the Tab key: where the keyboard was last. */
  const [stop, setStop] = useState('');

  const time = (units: number): string => format(units, lang);
  const machineName = (machine: number): string => machines[machine]?.name[lang] ?? '';

  const grip = useRef<Grip | null>(null);
  /** Whether the next click comes of letting go of a block, and is no press. */
  const dropped = useRef(false);

  // Whatever was picked up belongs to the answer it was picked up in.
  useEffect(() => {
    if (grip.current?.dragging) dropped.current = true;
    grip.current = null;
    setPicked(null);
    setHeld(null);
  }, [answer, locked]);

  // ---- from one answer to the next ----
  /** The chip that is on its way to its machine, and where it set out. */
  const flight = useRef<{ id: number; from: DOMRect } | null>(null);
  /** Whether the focus is on the board, and what should have it next if its button goes. */
  const inside = useRef(false);
  const refocus = useRef('');
  /** When a press placed the last step. */
  const finishedAt = useRef(-Infinity);

  useLayoutEffect(() => {
    const board = root.current;
    const flown = flight.current;
    flight.current = null;
    if (!board) return;
    const block = flown && board.querySelector(`[data-block="${flown.id}"] > .sf-face`);
    if (block && !prefersCalm()) {
      const to = block.getBoundingClientRect();
      const { from } = flown;
      const x = from.left - to.left;
      const y = from.top - to.top;
      block.animate(
        [
          {
            transformOrigin: '0 0',
            transform: `translate(${x}px, ${y}px) scale(${from.width / to.width}, ${from.height / to.height})`,
          },
          { transformOrigin: '0 0', transform: 'none' },
        ],
        { duration: FLIGHT_MS, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)' }
      );
    }
    // The button that had the focus may be gone: a swap makes other marks, undo takes a block away.
    const wanted = refocus.current;
    refocus.current = '';
    const now = document.activeElement;
    if (!inside.current || (now && board.contains(now) && !now.closest('[inert]'))) return;
    const free = (spots: string): HTMLElement | undefined =>
      [...board.querySelectorAll<HTMLElement>(spots)].find((spot) => !spot.closest('[inert]'));
    const next = (wanted && free(wanted)) || free('.sf-job') || free('.sf-mark') || free('.sf-block');
    next?.focus({ preventScroll: true });
  }, [answer]);

  const settle = (next: ShopFloorAnswer, message: string | null, focus: string): void => {
    refocus.current = focus;
    commit(next);
    say(message);
  };

  // ---- making the plan ----
  /** The plan with one more step of a job; null when the job is done. */
  const landing = (job: number): Block | null => {
    const next = planOf(instance, { order: [...order, job] });
    return next.blocks.length > plan.blocks.length ? (next.blocks.at(-1) as Block) : null;
  };

  const place = (job: number): void => {
    if (!building) return;
    const block = landing(job);
    const jobFree = plan.blocks.findLast((one) => one.job === job)?.end ?? 0;
    if (!block) {
      say(words.finished(jobName(job), time(jobFree)));
      return;
    }
    const chip = root.current?.querySelector(`[data-chip="${block.id}"]`);
    if (chip) flight.current = { id: block.id, from: chip.getBoundingClientRect() };
    const machineFree = plan.lanes[block.machine]?.at(-1)?.end ?? 0;
    const [name, machine] = [jobName(job), machineName(block.machine)];
    const last = order.length + 1 === stepCount(instance);
    if (last) finishedAt.current = performance.now();
    settle(
      { order: [...order, job] },
      // The last step says nothing: the standing line under the board now says how to go on.
      last
        ? null
        : block.start > jobFree
          ? words.saidWaits(name, machine, time(block.start - jobFree))
          : block.start > machineFree
            ? words.saidIdle(name, machine, time(block.start - machineFree))
            : words.saidNow(name, machine),
      `[data-job="${job}"]`
    );
  };

  // ---- polishing ----
  const changeText = (end: number): string =>
    end < plan.end
      ? words.earlier(time(plan.end - end))
      : end > plan.end
        ? words.later(time(end - plan.end))
        : words.level;

  /** Puts a move on the board and says what came of it: who goes before whom now, and when everything is done. */
  const make = (move: Move, first: Block, second: Block): void => {
    const said = [
      words.saidSwap(machineName(first.machine), jobName(first.job), jobName(second.job)),
      changeText(planOf(instance, move).end),
    ];
    const [along] = move.along;
    if (along) {
      const there = [...new Set(move.along.map((block) => machineName(block.machine)))];
      said.push(words.saidAlong(jobName(along.job), there));
    }
    settle({ order: move.order }, said.join(' '), `[data-block="${first.id}"]`);
  };

  const marks = useMemo((): Mark[] => {
    if (!polishing || held) return [];
    const pairs = decidingPairs(plan, slack);
    for (const lane of plan.lanes) {
      lane.forEach((after, i) => {
        const before = lane[i - 1];
        if (!before || (before.id !== picked && after.id !== picked)) return;
        if (!pairs.some((pair) => pair.after === after)) pairs.push({ before, after });
      });
    }
    return plan.lanes.flatMap((_, machine) => {
      const row = pairs
        .filter((pair) => pair.after.machine === machine)
        .map((pair) => ({ ...pair, time: (pair.before.end + pair.after.start) / 2 }))
        .sort((a, b) => a.time - b.time);
      const at = storeys(
        row.map((pair) => (pair.time * width) / span),
        size + MARK_ROOM
      );
      return row.map((pair, i) => ({
        ...pair,
        // The same button while two steps swap back and forth, so that the keyboard stays on it.
        key: [pair.before.id, pair.after.id].sort((a, b) => a - b).join('-'),
        storey: at[i] as number,
      }));
    });
  }, [polishing, held, plan, slack, picked, span, width, size]);

  const swap = ({ before, after }: Pair): void => {
    const move = moveAhead(instance, order, after.id);
    if (move) make(move, after, before);
  };

  const press = (block: Block): void => {
    if (building) {
      if (block !== plan.blocks.at(-1)) say(words.saidBlock(blockName(block)));
      else settle({ order: order.slice(0, -1) }, null, `[data-job="${block.job}"]`);
      return;
    }
    if (picked === block.id) {
      setPicked(null);
      say(null);
      return;
    }
    setPicked(block.id);
    const spare = slack.get(block.id) ?? 0;
    const [name, machine] = [jobName(block.job), machineName(block.machine)];
    say(spare === 0 ? words.saidDecides(name, machine) : words.saidSpare(name, machine, time(spare)));
  };

  // ---- dragging a block past its neighbours ----
  const preview = useMemo(() => {
    if (!held) return null;
    const move = moveTo(instance, order, held.id, held.place);
    return { move, plan: planOf(instance, move) };
  }, [instance, order, held]);

  const blockById = (of: Plan, id: number): Block | undefined => of.blocks.find((block) => block.id === id);

  /** The nearest mark to a point of the window, if it is near enough. */
  const markAt = (x: number, y: number): string | undefined => {
    let nearest: { key?: string; away: number } = { away: REACH };
    for (const mark of plot.current?.querySelectorAll<HTMLElement>('[data-mark]') ?? []) {
      const box = mark.getBoundingClientRect();
      const away = Math.hypot(box.left + box.width / 2 - x, box.top + box.height / 2 - y);
      if (away <= nearest.away) nearest = { key: mark.dataset.mark, away };
    }
    return nearest.key;
  };

  const letGo = (): void => {
    const dragging = grip.current?.dragging;
    grip.current = null;
    if (!dragging) return;
    setHeld(null);
    say(null);
  };

  /** The block that is being dragged, with the pointer there. It never leaves the chart. */
  const heldAt = (now: Grip, block: Block, x: number): Held => {
    const chart = (plot.current as HTMLElement).getBoundingClientRect();
    const unit = chart.width / span;
    const room = chart.width - (block.end - block.start) * unit;
    const left = Math.max(0, Math.min(room, x - chart.left - now.offset));
    return { id: now.id, left, place: placeOfHeld(plan.lanes[block.machine] ?? [], block, left / unit) };
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    // A first finger means that the one before it is gone, whether the browser said so or not.
    if (event.isPrimary) letGo();
    dropped.current = false;
    const button = (event.target as Element).closest<HTMLElement>('[data-block]');
    if (!polishing || !button || event.button !== 0 || !event.isPrimary) return;
    if (markAt(event.clientX, event.clientY) !== undefined) return;
    const offset = event.clientX - button.getBoundingClientRect().left;
    grip.current = {
      id: Number(button.dataset.block),
      pointer: event.pointerId,
      x: event.clientX,
      offset,
      dragging: false,
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const now = grip.current;
    const chart = plot.current;
    if (!now || !chart || event.pointerId !== now.pointer) return;
    if (!now.dragging) {
      if (Math.abs(event.clientX - now.x) < DRAG_FROM) return;
      now.dragging = true;
      try {
        chart.setPointerCapture(event.pointerId);
      } catch {
        // The pointer is gone already: the drag ends where the chart does.
      }
      setPicked(null);
    }
    const block = blockById(plan, now.id);
    if (!block) return;
    const next = heldAt(now, block, event.clientX);
    if (next.place !== held?.place) {
      const end = planOf(instance, moveTo(instance, order, now.id, next.place)).end;
      say(`${words.drop(time(end))} ${changeText(end)}`);
    }
    setHeld(next);
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>): void => {
    const now = grip.current;
    if (now?.pointer !== event.pointerId) return;
    if (!now.dragging) {
      grip.current = null;
      return;
    }
    dropped.current = true;
    // It is dropped where the pointer left, which may be further on than the last frame has shown it.
    const block = blockById(plan, now.id);
    const lane = (block && plan.lanes[block.machine]) ?? [];
    const place = block ? heldAt(now, block, event.clientX).place : -1;
    const from = block ? lane.indexOf(block) : -1;
    const passed = lane[place];
    if (!block || !passed || from === place) {
      letGo();
      return;
    }
    grip.current = null;
    const move = moveTo(instance, order, block.id, place);
    if (place < from) make(move, block, passed);
    else make(move, passed, block);
  };

  const onClick = (event: MouseEvent<HTMLDivElement>): void => {
    if (locked) return;
    const byKey = event.detail === 0;
    const letGoOf = dropped.current;
    dropped.current = false;
    if ((letGoOf && !byKey) || performance.now() - finishedAt.current < FOLD_MS) return;
    const target = event.target as Element;
    // A key presses the button that has the focus; a finger means the nearest mark, or the block under it.
    const key = byKey ? target.closest<HTMLElement>('[data-mark]')?.dataset.mark : markAt(event.clientX, event.clientY);
    const mark = marks.find((one) => one.key === key);
    if (mark) return swap(mark);
    const id = target.closest<HTMLElement>('[data-block]')?.dataset.block;
    const block = id === undefined ? undefined : blockById(plan, Number(id));
    if (block) return press(block);
    if (picked !== null) {
      setPicked(null);
      say(null);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (locked || event.ctrlKey || event.metaKey || event.altKey || !root.current) return;
    if (event.key === 'Escape') {
      if (held) letGo();
      else if (picked !== null) {
        setPicked(null);
        say(null);
      }
      return;
    }
    if (event.key.startsWith('Arrow')) {
      const next = neighbour(root.current, event.target as HTMLElement, event.key);
      if (!next) return;
      event.preventDefault();
      next.focus();
      return;
    }
    // The letter of a job is the job.
    const job = event.key.length === 1 ? event.key.toUpperCase().charCodeAt(0) - 65 : -1;
    if (building && job >= 0 && job < instance.jobs.length) {
      event.preventDefault();
      place(job);
    }
  };

  // ---- what is on the board ----
  const shown = filled ?? preview?.plan ?? plan;
  const alike = theirs !== null && samePlan(plan, theirs);
  const two = theirs !== null && show === 'both' && !alike;
  // Two whole plans are compared; one that was given up half way is only shown.
  const whole = evaluation.complete;
  const moved = useMemo(() => (two && whole ? movedSteps(plan, theirs) : null), [two, whole, plan, theirs]);
  const ghost = building && aimed !== null ? landing(aimed) : null;
  const slot = held && preview ? blockById(preview.plan, held.id) : undefined;

  const blockName = ({ job, machine, start, end }: Block): string =>
    words.block(jobName(job), machineName(machine), time(start), time(end));

  /** Whether optimaru placed any of what the player's chart shows: then the number is optimaru's. */
  const joint = filled !== null && filled.blocks.length > kept.size;
  /** The finishing line of that chart. */
  const finish: Finish = { side: joint ? 'rival' : 'mine', end: shown.end };
  /** The line it is held against: optimaru's, once the page has said when it ends, or the one from before the fill. */
  const against = ((): Finish | undefined => {
    if (filled) return whole && filled.end !== plan.end ? { side: 'mine', end: plan.end } : undefined;
    if (theirs) return alike ? undefined : { side: 'rival', end: theirs.end };
    return target === null || locked ? undefined : { side: 'rival', end: target };
  })();

  /** In a plan by itself the chain that decides its end stands out, in one of two what the other does differently. */
  const lookIn =
    (chain: ReadonlyMap<number, number>) =>
    ({ id }: Block): Look =>
      moved ? (moved.has(id) ? 'moved' : 'pale') : chain.get(id) === 0 ? 'chain' : 'pale';
  /** On a board that optimaru has filled in the player's steps stand out, and the last of them when only some stay. */
  const lookFilled = ({ id }: Block): Look => {
    const turn = kept.get(id);
    return turn === undefined ? 'added' : whole && turn === kept.size ? 'latest' : 'plain';
  };
  const shownSlack = useMemo(() => (preview ? slackOf(preview.plan) : slack), [preview, slack]);
  const theirSlack = useMemo(() => (theirs ? slackOf(theirs) : null), [theirs]);

  // The whole board is one stop of the Tab key; the arrow keys move about in it.
  const spots = [
    ...(building ? instance.jobs.map((_, job) => `job-${job}`) : marks.map((mark) => `mark-${mark.key}`)),
    ...plan.blocks.map((block) => `block-${block.id}`),
  ];
  const tabStop = spots.includes(stop) ? stop : (spots[0] ?? '');

  const nameNow = (block: Block): string => {
    if (filled) {
      const turn = kept.get(block.id);
      return `${blockName(block)}, ${turn === undefined ? words.added : words.turn(turn)}`;
    }
    if (locked) return blockName(block);
    if (building) return blockName(block) + (block === plan.blocks.at(-1) ? `. ${words.back}` : '');
    const spare = slack.get(block.id) ?? 0;
    return `${blockName(block)}, ${spare === 0 ? words.decides : words.spare(time(spare))}`;
  };

  return (
    <div
      className="sf-in"
      ref={root}
      data-phase={building ? 'build' : polishing ? 'polish' : 'done'}
      data-compact={compact || undefined}
      style={
        {
          '--sf-jobs': instance.jobs.length,
          '--sf-pairs': Math.ceil(instance.jobs.length / 2),
          '--sf-steps': instance.machines,
          '--sf-span': span,
          '--sf-mark': `${size}px`,
        } as CSSProperties
      }
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        inside.current = true;
        setStop(event.target.dataset.spot ?? '');
      }}
      onBlur={(event) => {
        inside.current = event.currentTarget.contains(event.relatedTarget);
      }}
    >
      {(theirs === null || show !== 'rival') && (
        <Chart
          key="mine"
          lang={lang}
          words={words}
          instance={instance}
          plan={shown}
          span={span}
          width={width}
          side={theirs !== null && alike && show === 'both' ? 'same' : 'mine'}
          label={words.chart(
            joint ? words.filled : alike && show === 'both' ? words.same : words.mine,
            time(shown.end)
          )}
          caption={theirs === null ? undefined : alike && show === 'both' ? words.both : words.you}
          finish={finish}
          other={against}
          links={!whole || held || two || filled ? [] : linksOf(shown, shownSlack)}
          look={filled ? lookFilled : whole ? lookIn(shownSlack) : () => 'plain'}
          name={nameNow}
          picked={polishing ? picked : undefined}
          held={held}
          locked={locked}
          tabStop={tabStop}
          plot={plot}
          on={{ onClick, onPointerDown, onPointerMove, onPointerUp, onPointerCancel: letGo }}
        >
          {(ghost ?? slot) && (
            <span
              className="sf-ghost"
              style={{
                ...colorOf((ghost ?? slot)!.job),
                ...placeOf((ghost ?? slot)!, span, instance.machines),
              }}
              aria-hidden="true"
            >
              <span className="sf-face">
                <span className="sf-letter">{ghost ? jobName(ghost.job) : ''}</span>
              </span>
            </span>
          )}
          {marks.map((mark) => (
            <button
              key={mark.key}
              type="button"
              className="sf-mark"
              data-mark={mark.key}
              data-spot={`mark-${mark.key}`}
              data-row={mark.after.machine}
              tabIndex={tabStop === `mark-${mark.key}` ? 0 : -1}
              style={
                {
                  left: share(mark.time, span),
                  top: share(mark.after.machine + 1, instance.machines),
                  '--sf-storey': mark.storey,
                } as CSSProperties
              }
              aria-label={words.mark(
                machineName(mark.after.machine),
                jobName(mark.before.job),
                jobName(mark.after.job)
              )}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 8.5h14M14 4.5l4 4-4 4M20 15.5H6M10 11.5l-4 4 4 4" />
              </svg>
            </button>
          ))}
        </Chart>
      )}
      {theirs !== null && theirSlack !== null && (show === 'rival' || two) && (
        <Chart
          key="rival"
          lang={lang}
          words={words}
          instance={instance}
          plan={theirs}
          span={span}
          width={width}
          side="rival"
          label={words.chart(words.rival, time(theirs.end))}
          caption="optimaru"
          finish={{ side: 'rival', end: theirs.end }}
          other={alike ? undefined : finish}
          links={moved ? [] : linksOf(theirs, theirSlack)}
          look={lookIn(theirSlack)}
          name={blockName}
          locked
        />
      )}
      {moved && <p className="sf-legend">{words.legend}</p>}
      <Jobs
        lang={lang}
        words={words}
        instance={instance}
        plan={plan}
        open={building}
        tabStop={tabStop}
        startOf={(job) => landing(job)?.start ?? 0}
        place={place}
        show={setAimed}
      />
    </div>
  );
}
