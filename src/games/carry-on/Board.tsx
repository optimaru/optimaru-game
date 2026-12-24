// Carry-On's board: the bag, whose width is the weight limit, over a table of cards. A tap on a card puts its
// thing into the bag; another tap on the card, or on its block in the bag, takes it out again.
//
// Cards that would not fit any more step back, so after something came out the ones that fit now stand out. When
// nothing on the table fits any more, the bag is packed: its handle stands up, and the line over it says so. In
// the reveal the bag is divided: what both sides took at the wall, then what only the player took over what only
// optimaru took, and the cards say the same. "Optimize from here" shows one bag of two colours: what stays, and what
// optimaru added to it.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  RefObject,
} from 'react';
import type { Lang } from '@/i18n';
import type { BoardProps } from '@/ui/game';
import { prefersCalm } from '@/ui/hooks';
import type { BoardLayout, CardLayout, Rect } from './layout';
import { BLOCK_LINE, TICK } from './glyphs';
import { bagScale, blockGlyph, blockRect, layoutBoard, neighbour } from './layout';
import type { CarryOnAnswer, CarryOnInstance, TableThing } from './model';
import { bestBag, isFull, kilos, roomLeft, toggle, valueOfBag, weightOf } from './model';
import ThingGlyph from './ThingGlyph';
import type { BagView } from './view';
import { compareBags, filledBag, oneBag, sameBag, twoBags } from './view';
import { describe, nameOf, tellChange, words } from './words';
import './carry-on.css';

/** How a card looks. In play: in the bag, would fit, too heavy now. In the reveal: who took it. */
type CardState = 'in' | 'fits' | 'heavy' | 'mine' | 'rival' | 'both' | 'out';

const ARROWS: Record<string, 'left' | 'right' | 'up' | 'down'> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

const FLIGHT_MS = 230;
/** A finger's reach around a block of the bag, in pixels. */
const REACH = 22;

const place = ({ x, y, width, height }: Rect): CSSProperties => ({ left: x, top: y, width, height });

/** The box's size, in whole pixels, kept up to date. */
function useBoxSize(box: RefObject<HTMLElement | null>): { width: number; height: number } | null {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = (): void => {
      const width = Math.round(element.clientWidth);
      const height = Math.round(element.clientHeight);
      if (width > 0 && height > 0) {
        setSize((old) => (old && old.width === width && old.height === height ? old : { width, height }));
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [box]);
  return size;
}

export default function Board({
  lang,
  instance,
  answer,
  commit,
  locked,
  fill = null,
  rival,
  show,
  target = null,
  say,
}: BoardProps<CarryOnInstance, CarryOnAnswer>) {
  const t = words[lang];
  const box = useRef<HTMLDivElement>(null);
  const sky = useRef<HTMLDivElement>(null);
  const size = useBoxSize(box);
  const [roving, setRoving] = useState(0);
  const layout = useMemo(
    () => (size ? layoutBoard(instance.things.length, size.width, size.height) : null),
    [instance, size]
  );

  /** The bag as optimaru filled it up. Until it has, what stays lies in it alone. */
  const filled = fill && fill.answer !== fill.keep ? fill : null;
  const mine = (fill?.answer ?? answer).taken;
  const theirs = locked && rival ? rival.taken : null;
  /** Both sides packed the same things: one bag, in optimaru's green. */
  const tie = theirs !== null && sameBag(mine, theirs);
  const view = useMemo<BagView>(() => {
    if (filled) return filledBag(instance, filled.keep.taken, filled.answer.taken);
    if (theirs === null) return oneBag(instance, mine, 'mine');
    const { shared, onlyMine, onlyRival } = compareBags(mine, theirs);
    if (show === 'mine') return oneBag(instance, [...shared, ...onlyMine], 'mine');
    if (show === 'rival') return oneBag(instance, [...shared, ...onlyRival], 'rival');
    return twoBags(instance, mine, theirs);
  }, [instance, mine, theirs, filled, show]);

  // ---- what a change does beside the change itself: the thing flies over, and the line under the board says so ----
  const previous = useRef({ answer, locked, target, asked: fill !== null });
  // The player's best packed bag of this attempt, for the words: none yet, or, on a board that was loaded again, not
  // known.
  const best = useRef<number | null | undefined>(answer.closed || target !== null ? undefined : null);
  // Whether optimaru filled in a part of a bag that has been on the board. What is made of such a bag is one too.
  const joint = useRef(new WeakMap<CarryOnAnswer, boolean>());
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { answer, locked, target, asked: fill !== null };
    // Another go at the same board has a first try of its own. The way back from "Optimize from here" is none.
    if (before.locked && !locked && (!before.asked || (before.target !== null && target === null))) {
      best.current = null;
    }
    if (locked || before.answer === answer) return;
    const shared = joint.current;
    if (!shared.has(before.answer)) shared.set(before.answer, false);
    // An undo brings a bag back that is known already.
    if (!shared.has(answer)) {
      shared.set(answer, before.asked || (shared.get(before.answer) === true && answer.taken.length > 0));
    }
    const own = shared.get(answer) === false;
    // The page itself says when a bag has been filled in.
    if (!before.asked) say(tellChange(lang, instance, before.answer, answer, own ? best.current : undefined));
    if (own && best.current !== undefined && isFull(instance, answer.taken)) {
      best.current = Math.max(best.current ?? 0, valueOfBag(instance, answer.taken));
    }
    if (before.locked || !layout || !sky.current || prefersCalm()) return;
    const from = oneBag(instance, before.answer.taken, 'mine');
    const to = oneBag(instance, answer.taken, 'mine');
    for (const [bag, other, inward] of [
      [to, from, true],
      [from, to, false],
    ] as const) {
      const scale = bagScale(layout.bag, instance.limit, bag.end);
      for (const block of bag.blocks) {
        if (other.owners[block.thing] !== null) continue;
        const glyph = box.current?.querySelector<SVGElement>(`[data-thing="${block.thing}"] .carry-glyph`);
        const { x, y, width, height } = blockRect(layout.bag, scale, block);
        if (glyph) fly(sky.current, glyph, { x: layout.bag.x + x, y: layout.bag.y + y, width, height }, inward);
      }
    }
  }, [answer, locked, target, fill, instance, lang, layout, say]);

  const take = (thing: number): void => {
    if (!locked) commit(toggle(instance, answer, thing));
  };

  const tapBag = (event: ReactMouseEvent<HTMLElement>): void => {
    if (locked || !layout) return;
    const at = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const scale = bagScale(layout.bag, instance.limit, view.end);
    let nearest: number | null = null;
    let nearestDistance = REACH;
    for (const block of view.blocks) {
      const { x, width } = blockRect(layout.bag, scale, block);
      const distance = Math.max(0, x - at, at - x - width);
      if (distance < nearestDistance) {
        nearest = block.thing;
        nearestDistance = distance;
      }
    }
    if (nearest !== null) take(nearest);
  };

  const onKeyDown = (event: ReactKeyboardEvent): void => {
    if (!layout || event.ctrlKey || event.metaKey || event.altKey) return;
    const count = instance.things.length;
    const step = ARROWS[event.key];
    const to = step
      ? neighbour(layout, roving, step)
      : event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? count - 1
          : null;
    if (to === null) return;
    event.preventDefault();
    setRoving(to);
    box.current?.querySelector<HTMLButtonElement>(`[data-thing="${to}"] .carry-tap`)?.focus();
  };

  const room = roomLeft(instance, mine);
  /** The bag as it is being packed. */
  const packing = !locked || (fill !== null && !filled);
  const compares = theirs !== null && show === 'both' && !tie;
  const stateOf = (thing: number): CardState => {
    const owner = view.owners[thing] ?? null;
    if (!packing) return owner ?? 'out';
    return owner ? 'in' : (instance.things[thing] as TableThing).weight <= room ? 'fits' : 'heavy';
  };
  /** A card on a board that takes no moves, for a screen reader. */
  const tellCard = (state: CardState, what: string): string => {
    if (state === 'both') return t.tookBoth(what);
    if (state === 'rival') return fill ? t.added(what) : compares ? t.tookEngine(what) : t.taken(what);
    if (state === 'mine' || state === 'in') return fill ? t.kept(what) : compares ? t.tookYou(what) : t.taken(what);
    return t.stayed(what);
  };

  return (
    <div
      className="carry"
      ref={box}
      style={{ '--carry-gap': `${layout?.gap ?? 0}px` } as CSSProperties}
      data-density={layout?.density}
      data-scale={layout?.card.scale.id}
      data-tie={tie || undefined}
      data-over={(!locked && room < 0) || undefined}
      data-packed={!packing || isFull(instance, mine) || undefined}
    >
      {layout && (
        <>
          {filled || compares ? (
            <Sides {...{ lang, instance, layout, view }} filled={filled !== null} />
          ) : (
            <Reading
              {...{ lang, instance, layout }}
              shown={theirs !== null && show === 'rival' ? theirs : mine}
              over={locked && !fill}
            />
          )}
          <Bag layout={layout} instance={instance} view={view} onTap={tapBag} />
          <div role="group" aria-label={t.table(instance.things.length)} onKeyDown={onKeyDown}>
            {instance.things.map((thing, i) => {
              const state = stateOf(i);
              const owner = !compares ? null : state === 'mine' ? t.you : state === 'rival' ? t.engine : null;
              const what = describe(instance, i, lang);
              return (
                <div
                  key={i}
                  className="carry-card"
                  data-thing={i}
                  data-state={state}
                  data-kind={layout.card.kind}
                  style={place(layout.cards[i] as Rect)}
                >
                  <span className="carry-face" aria-hidden="true">
                    {layout.card.names && (
                      <span className="carry-name" data-owner={owner ? state : undefined}>
                        {owner ?? nameOf(instance, i, lang)}
                      </span>
                    )}
                    <span className="carry-body">
                      <ThingGlyph kind={thing.kind} size={layout.card.glyph} />
                      <span className="carry-numbers">
                        <span className="carry-value">
                          {thing.value}
                          <span className="carry-unit">{t.unit}</span>
                        </span>
                        <span className="carry-weight">{kilos(thing.weight, lang)}</span>
                      </span>
                    </span>
                    <Marks state={state} card={layout.card} />
                  </span>
                  {locked ? (
                    <span className="visually-hidden">{tellCard(state, what)}</span>
                  ) : (
                    <button
                      type="button"
                      className="carry-tap"
                      tabIndex={i === roving ? 0 : -1}
                      aria-label={state === 'in' ? t.inside(what) : state === 'fits' ? t.fits(what) : t.heavy(what)}
                      onClick={() => take(i)}
                      onFocus={() => setRoving(i)}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div className="carry-sky" ref={sky} aria-hidden="true" />
        </>
      )}
    </div>
  );
}

/** Who took it, without a colour: a tick for the player, a dot for optimaru. */
function Marks({ state, card: { dotAt, scale } }: { state: CardState; card: CardLayout }) {
  const { tick, dot, inset } = scale;
  const corner = dotAt === 'upper right' ? { top: inset, right: inset } : { bottom: inset, left: inset };
  return (
    <>
      {(state === 'in' || state === 'mine' || state === 'both') && (
        <Tick width={tick} style={{ top: inset, left: inset }} />
      )}
      {(state === 'rival' || state === 'both') && (
        <span className="carry-dot" style={{ ...corner, width: dot, height: dot }} />
      )}
    </>
  );
}

function Tick({ width, style }: { width: number; style?: CSSProperties }) {
  return (
    <svg
      className="carry-tick"
      width={width}
      height={(width * TICK.height) / TICK.width}
      viewBox={`0 0 ${TICK.width} ${TICK.height}`}
      style={style}
      aria-hidden="true"
    >
      <path d={TICK.line} strokeWidth={TICK.weight} />
    </svg>
  );
}

/** The line over a bag with two sides in it: how many points of it are whose. What both took is nobody's. */
function Sides({
  lang,
  instance,
  layout,
  view,
  filled,
}: {
  lang: Lang;
  instance: CarryOnInstance;
  layout: BoardLayout;
  view: BagView;
  /** What optimaru added to the player's things, not what it took instead of them. */
  filled: boolean;
}) {
  const t = words[lang];
  const points = (owner: 'mine' | 'rival'): string =>
    t.points(
      valueOfBag(
        instance,
        view.blocks.filter((block) => block.owner === owner).map((block) => block.thing)
      )
    );
  return (
    <p className="carry-read" style={place(layout.read)}>
      <span className="carry-side carry-side--mine">
        <Tick width={11} />
        {filled ? t.you : t.onlyYou} <b>{points('mine')}</b>
      </span>
      <span className="carry-side carry-side--rival">
        <span className="carry-dot" style={{ width: 8, height: 8 }} />
        {filled ? t.engine : t.onlyEngine} <b>{points('rival')}</b>
      </span>
    </p>
  );
}

/** The line over one bag: what it weighs, the room left, and whether anything would still go in. */
function Reading({
  lang,
  instance,
  layout,
  shown,
  over,
}: {
  lang: Lang;
  instance: CarryOnInstance;
  layout: BoardLayout;
  shown: readonly number[];
  /** The attempt is over. */
  over: boolean;
}) {
  const t = words[lang];
  const value = valueOfBag(instance, shown);
  // The page works the best bag out exactly, and only once nobody is looking for it any more.
  const isBest = useMemo(() => over && value === bestBag(instance).value, [over, value, instance]);
  const load = weightOf(instance, shown);
  const room = instance.limit - load;
  return (
    <p className="carry-read carry-read--bag" style={place(layout.read)}>
      <span className="visually-hidden">{t.bag(kilos(load, lang), kilos(instance.limit, lang))}</span>
      <span className="carry-room">
        {room < 0 ? (
          <>
            <span aria-hidden="true">{'\u2715'} </span>
            {t.over(kilos(-room, lang))}
          </>
        ) : isBest ? (
          t.best
        ) : room === 0 ? (
          t.full
        ) : (
          <>
            {isFull(instance, shown) && <span className="carry-packed">{t.nothingFits}</span>}
            {t.left(kilos(room, lang))}
          </>
        )}
      </span>
      <span className="carry-load" aria-hidden="true">
        {(load / 10).toFixed(1)} / {kilos(instance.limit, lang)}
      </span>
    </p>
  );
}

/** The bag: as long as the limit is heavy, a line for every kilo, and a block for every thing in it. */
function Bag({
  layout,
  instance,
  view,
  onTap,
}: {
  layout: BoardLayout;
  instance: CarryOnInstance;
  view: BagView;
  onTap: (event: ReactMouseEvent<HTMLElement>) => void;
}) {
  const { bag } = layout;
  const scale = bagScale(bag, instance.limit, view.end);
  const lines = [];
  for (let kilo = 10; kilo < instance.limit; kilo += 10) lines.push(kilo);
  return (
    <div className="carry-bag" style={place(bag)} onClick={onTap} aria-hidden="true">
      <span className="carry-shell" style={{ width: scale.width }}>
        <span className="carry-handle" style={{ '--carry-handle': `${layout.handle}px` } as CSSProperties} />
      </span>
      {lines.map((kilo) => (
        <span key={kilo} className="carry-kilo" style={{ left: scale.start + kilo * scale.unit }} />
      ))}
      {view.blocks.map((block) => {
        const rect = blockRect(bag, scale, block);
        const glyph = blockGlyph(rect);
        const { kind } = instance.things[block.thing] as TableThing;
        return (
          <span
            key={block.thing}
            className="carry-block"
            data-block={block.thing}
            data-owner={block.owner}
            style={place(rect)}
          >
            {glyph > 0 && <ThingGlyph kind={kind} size={glyph} weight={BLOCK_LINE} />}
          </span>
        );
      })}
      {view.end > instance.limit && (
        <span
          className="carry-excess"
          style={{ left: scale.start + instance.limit * scale.unit, width: (view.end - instance.limit) * scale.unit }}
        />
      )}
    </div>
  );
}

/** Lets a drawing fly between its card and its place in the bag. */
function fly(sky: HTMLElement, glyph: SVGElement, block: Rect, intoBag: boolean): void {
  const origin = sky.getBoundingClientRect();
  const card = glyph.getBoundingClientRect();
  const flyer = glyph.cloneNode(true) as SVGElement;
  flyer.classList.add('carry-flyer');
  sky.append(flyer);
  const size = card.width;
  const small = Math.min(1, Math.max(12, Math.min(block.width, block.height)) / size);
  const onCard = `translate(${card.left - origin.left}px, ${card.top - origin.top}px) scale(1)`;
  const inBag = `translate(${block.x + block.width / 2 - size / 2}px, ${block.y + block.height / 2 - size / 2}px) scale(${small})`;
  const flight = flyer.animate(
    { transform: intoBag ? [onCard, inBag] : [inBag, onCard], opacity: [1, 1, 0.6] },
    { duration: FLIGHT_MS, easing: 'cubic-bezier(0.35, 0, 0.25, 1)' }
  );
  flight.onfinish = flight.oncancel = () => flyer.remove();
}
