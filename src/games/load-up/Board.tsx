// Load Up's board: a truck from above, the boxes that wait beside it, and at the end optimaru's truck next to it.
//
// This file says what is drawn. What hands do with it (taps, drags, keys) is in useHands.ts, where everything stands in
// layout.ts, and the truck itself in TruckView.tsx.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';
import type { BoardProps } from '@/ui/game';
import type { Box, Load } from './floor';
import { cellsLoaded, countCells, emptyCells, hasRoom, holesOf, isPacked, placeOf, reachOf, takenBy } from './floor';
import type { PlayLayout, Rect } from './layout';
import { labelIn, layoutPair, layoutPlay, quarter, rectOn, trayOrder } from './layout';
import type { LoadUpAnswer, LoadUpInstance } from './model';
import TruckView from './TruckView';
import { useHands } from './useHands';
import { sizeName, wordsOf } from './words';
import './board.css';

/**
 * Between one box and the next while optimaru's truck is loaded: at leisure for its first answer and for a full floor,
 * which is its last; quickly for an answer in between, whose doors have to close before the next one comes.
 */
const LEISURE_MS = 110;
const QUICK_MS = 45;

const styleOf = ({ x, y, width, height }: Rect): CSSProperties => ({ left: x, top: y, width, height });
const keyOf = (load: Load): string => load.join('-');

/** What the style sheet needs to know to write a box's size on it. */
function labelOf(rect: Rect): { 'data-scale': string; 'data-upward'?: true } {
  const { scale, upward } = labelIn(rect);
  return { 'data-scale': scale, 'data-upward': upward || undefined };
}

/**
 * The boxes of one load that the other does without. Boxes of one size are the same box to anybody who looks at the
 * trucks: where one side has more of them, the ones it loaded last are the ones that the other does not have.
 */
function onlyOn(boxes: readonly Box[], ones: readonly Load[], others: readonly Load[]): Set<number> {
  const count = new Map<string, number>();
  for (const [box] of others) {
    const size = sizeName(boxes[box] as Box);
    count.set(size, (count.get(size) ?? 0) + 1);
  }
  const only = new Set<number>();
  for (const [box] of ones) {
    const size = sizeName(boxes[box] as Box);
    const left = count.get(size) ?? 0;
    if (left === 0) only.add(box);
    else count.set(size, left - 1);
  }
  return only;
}

function useSize(root: RefObject<HTMLElement | null>): { width: number; height: number } | null {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const measure = (): void => {
      const { clientWidth: width, clientHeight: height } = element;
      if (width > 0 && height > 0) {
        setSize((old) => (old && old.width === width && old.height === height ? old : { width, height }));
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [root]);
  return size;
}

interface Loading {
  /** Counts the loads: each of them begins with open doors. */
  turn: number;
  /** The boxes that are new since the answer before, and how many ms after the first one each of them comes in. */
  delays: ReadonlyMap<string, number>;
  /** When the last of them is in. */
  length: number;
}

const nothing: Loading = { turn: 0, delays: new Map(), length: 0 };

/**
 * How optimaru's truck is loaded before the visitor's eyes: in the order in which the engine loads it. What an earlier
 * answer of the replay had at the same place stays where it is.
 */
function useLoading(instance: LoadUpInstance, rival: LoadUpAnswer | null): Loading {
  const [drawn, setDrawn] = useState<{ rival: LoadUpAnswer | null; loading: Loading }>({
    rival: null,
    loading: nothing,
  });
  if (drawn.rival !== rival) {
    const before = new Set((drawn.rival?.loaded ?? []).map(keyOf));
    const added = (rival?.loaded ?? []).map(keyOf).filter((key) => !before.has(key));
    const isLast = rival !== null && countCells(emptyCells(instance, rival.loaded)) === 0;
    const pace = drawn.rival === null || isLast ? LEISURE_MS : QUICK_MS;
    setDrawn({
      rival,
      // The last answer of the replay comes once more when the replay ends: what is under way goes on.
      loading:
        rival && added.length === 0
          ? drawn.loading
          : {
              turn: drawn.loading.turn + 1,
              delays: new Map(added.map((key, k) => [key, k * pace])),
              length: added.length * pace,
            },
    });
  }
  const { loading } = drawn;
  // Once all are in, they have their places: showing them again later is no loading.
  useEffect(() => {
    if (loading.length === 0) return;
    const settled = { ...nothing, turn: loading.turn };
    const timer = setTimeout(() => setDrawn((now) => ({ ...now, loading: settled })), loading.length + 500);
    return () => clearTimeout(timer);
  }, [loading]);
  return loading;
}

export default function Board({
  lang,
  instance,
  answer,
  evaluation,
  commit,
  locked,
  fill = null,
  rival,
  show,
  say,
}: BoardProps<LoadUpInstance, LoadUpAnswer>) {
  const words = wordsOf(lang);
  const { boxes, cols, rows } = instance;
  // The truck as it is, or as optimaru fills it up around boxes that stay.
  const { loaded } = fill ? fill.answer : answer;
  const root = useRef<HTMLDivElement>(null);
  const size = useSize(root);
  const play = useMemo(() => size && layoutPlay(size.width, size.height, instance), [size, instance]);
  const pair = useMemo(() => size && layoutPair(size.width, size.height, instance), [size, instance]);
  const order = useMemo(() => trayOrder(boxes), [boxes]);
  const loads = useMemo(() => new Map<number, Load>(loaded.map((load) => [load[0], load])), [loaded]);

  const hands = useHands({ root, words, instance, answer, layout: play, locked, commit, say });
  const { hand, drag, target } = hands;
  const moving = drag?.box ?? hand?.box ?? null;
  const lifted = drag?.box ?? null;

  const fitting = useMemo(() => {
    const taken = takenBy(instance, loaded);
    return boxes.map((box, index) => loads.has(index) || hasRoom(instance, taken, box));
  }, [instance, boxes, loaded, loads]);
  // As long as something still fits, the boxes that do not are drawn apart from those that do.
  const anyFits = boxes.some((_, box) => !loads.has(box) && fitting[box]);

  // While a loaded box is in the air its cells are free, and what the others could fill is counted anew.
  const holes = useMemo(
    () => holesOf(instance, lifted === null ? loaded : loaded.filter(([box]) => box !== lifted)),
    [instance, loaded, lifted]
  );
  const reach = useMemo(
    () => (moving === null ? null : reachOf(instance, takenBy(instance, loaded, moving), boxes[moving] as Box)),
    [instance, boxes, loaded, moving]
  );

  // ---- the comparison ----

  const loading = useLoading(instance, rival);
  const shown = locked && rival ? show : 'mine';
  const together = shown === 'both';
  const theirs = shown === 'mine' ? null : rival;
  const mineAt = together ? pair?.mine : play?.truck;
  const rivalAt = together ? pair?.rival : play?.truck;
  const onlyMine = together && theirs ? onlyOn(boxes, loaded, theirs.loaded) : new Set<number>();
  const onlyTheirs = together && theirs ? onlyOn(boxes, theirs.loaded, loaded) : new Set<number>();
  const onTheirs = new Set(theirs?.loaded.map(([box]) => box));
  /** While optimaru fills up the player's truck: the boxes that stay. */
  const kept = useMemo(() => fill && new Set(fill.keep.loaded.map(([box]) => box)), [fill]);
  /** Of a whole answer only its first boxes stay: the last of these is marked. When all of them stay, none is. */
  const last = fill && fill.keep.loaded.length < answer.loaded.length ? fill.keep.loaded.at(-1)?.[0] : undefined;
  // On optimaru's truck alone, the boxes that wait are the ones that it leaves out.
  const placed = shown === 'rival' ? new Map<number, Load>() : loads;
  const slotOf = (box: number, { tray }: PlayLayout): Rect => {
    const slot = tray.slots[box] as Rect;
    return hand?.box === box && hand.turned === 1 ? quarter(slot) : slot;
  };
  /** Whether a box's place in the tray is empty. */
  const isAway = (box: number): boolean => lifted === box || (shown === 'rival' ? onTheirs : loads).has(box);

  const stateOf = (box: number): string => {
    if (lifted === box) return 'dragged';
    if (hand?.box === box) return 'held';
    if (placed.has(box)) return 'loaded';
    return fitting[box] || locked || !anyFits ? 'waiting' : 'useless';
  };
  const nameOf = (box: number): string => {
    const name = sizeName(boxes[box] as Box);
    const load = loads.get(box);
    if (hand?.box === box) return words.held(name);
    if (load) return words.loaded(name, load[1] + 1, load[2] + 1);
    return fitting[box] ? words.waiting(name) : words.useless(name);
  };

  const total = cols * rows;
  const label = kept
    ? words.filled(kept.size, loaded.length - kept.size, cellsLoaded(instance, loaded), total)
    : locked
      ? words.trucks(evaluation.value ?? 0, theirs && cellsLoaded(instance, theirs.loaded), total)
      : words.board(cols, rows, boxes.length);
  /** Everything is decided, so every empty cell is lost and not only those that no box left can fill. */
  const settled = fill ? fill.answer !== fill.keep : locked;
  const tabStop = hands.roving ?? order[0];

  return (
    <div
      ref={root}
      className="lu"
      role={locked ? 'img' : 'group'}
      aria-label={label}
      data-locked={locked || undefined}
      data-grab={drag ? 'holding' : target ? 'place' : hands.hover !== null ? 'box' : undefined}
      {...hands.pointer}
    >
      {play && pair && mineAt && rivalAt && (
        <>
          {!together &&
            order
              .filter(isAway)
              .map((box) => (
                <span key={box} className="lu-slot" style={styleOf(play.tray.slots[box] as Rect)} aria-hidden="true" />
              ))}

          {shown !== 'rival' && (
            <TruckView
              layout={mineAt}
              cols={cols}
              rows={rows}
              name={words.you}
              side="mine"
              closed={isPacked(instance, loaded)}
              holes={settled ? emptyCells(instance, loaded) : holes}
              reach={reach}
            />
          )}
          {theirs && (
            <TruckView
              key={`rival-${loading.turn}`}
              layout={rivalAt}
              cols={cols}
              rows={rows}
              name={words.engine}
              side="rival"
              closed
              closesAfter={loading.length > 0 ? loading.length : null}
              holes={emptyCells(instance, theirs.loaded)}
            />
          )}

          {target && (
            <span
              className="lu-landing"
              data-fits={target.fits}
              style={styleOf(rectOn(mineAt, boxes[target.box] as Box, target.place))}
              aria-hidden="true"
            />
          )}

          {order.map((box) => {
            const load = placed.get(box);
            const rect =
              drag?.box === box
                ? drag.rect
                : load
                  ? rectOn(mineAt, boxes[box] as Box, placeOf(load))
                  : slotOf(box, play);
            return (
              <button
                key={box}
                type="button"
                className="lu-box"
                data-box={box}
                data-side={kept && load && !kept.has(box) ? 'rival' : 'mine'}
                data-state={stateOf(box)}
                data-last={box === last || undefined}
                data-over={hands.hover === box || undefined}
                data-lost={(lifted === box && drag?.over && !drag.landing) || undefined}
                data-hidden={(locked && (shown === 'rival' ? onTheirs.has(box) : together && !load)) || undefined}
                data-leaving={target?.leaving.includes(box) || undefined}
                data-only={onlyMine.has(box) || undefined}
                {...labelOf(rect)}
                style={styleOf(rect)}
                tabIndex={!locked && box === tabStop ? 0 : -1}
                aria-hidden={locked || undefined}
                disabled={locked}
                aria-pressed={hand?.box === box}
                aria-label={nameOf(box)}
                onClick={() => hands.onPress(box)}
                onFocus={() => hands.onBoxFocus(box)}
                onKeyDown={(event) => hands.onBoxKey(event, box)}
              >
                <span className="lu-face">
                  <span>{sizeName(boxes[box] as Box)}</span>
                </span>
              </button>
            );
          })}

          {theirs?.loaded.map((load) => {
            const rect = rectOn(rivalAt, boxes[load[0]] as Box, placeOf(load));
            const delay = loading.delays.get(keyOf(load));
            return (
              <span
                key={keyOf(load)}
                className="lu-box"
                data-side="rival"
                data-state="loaded"
                data-only={onlyTheirs.has(load[0]) || undefined}
                data-fresh={delay !== undefined || undefined}
                {...labelOf(rect)}
                style={{ ...styleOf(rect), '--lu-delay': `${delay ?? 0}ms` } as CSSProperties}
                aria-hidden="true"
              >
                <span className="lu-face">
                  <span>{sizeName(boxes[load[0]] as Box)}</span>
                </span>
              </span>
            );
          })}

          {together && (
            <p
              className="lu-key"
              style={{ top: (pair.mine.frame.y + pair.mine.frame.height + pair.rival.frame.y) / 2 }}
            >
              {onlyMine.size + onlyTheirs.size === 0 ? (
                words.sameBoxes
              ) : (
                <>
                  <span className="lu-dot" aria-hidden="true" />
                  {words.onlyHere}
                </>
              )}
            </p>
          )}
        </>
      )}
    </div>
  );
}
