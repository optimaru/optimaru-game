// Dispatch's board: the map with every door on it, and under it the couriers' days.
//
// One courier is active. A tap on a waiting order gives it to them: as their next stop, or where it still fits when the
// next stop would be too late. That is the whole first try, with a tap on the next courier's row in between. An order
// that is on a route is picked up by a tap, and the next tap puts it down: on another order (beside it, on the better
// side), on a courier's row (the best place there), on the depot (off the plan), or on itself (let go). Dragging it onto
// a line or a row does the same, and dragging away from the depot or from the active courier's last stop takes every
// waiting order the finger reaches.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Lang } from '@/i18n';
import type { BoardProps } from '@/ui/game';
import RouteMap from '@/ui/RouteMap';
import type { MapDragEvent, MapTarget } from '@/ui/RouteMap';
import type { MapMarker, MapRoute, RouteMapScene } from '@/ui/routeMapPaint';
import { layoutMap } from '@/ui/routeMapPaint';
import { compare, fieldOf, fillIn } from './compare';
import type { DayRow } from './Days';
import Days from './Days';
import Doors from './Doors';
import { courierName, duration, model } from './model';
import type { DispatchAnswer, DispatchInstance, Placement, Visit } from './plan';
import {
  besidePlace,
  bestPlace,
  byTheClock,
  courierOf,
  driving,
  nextPlace,
  placeAt,
  placeNear,
  promiseOf,
  roundOf,
  without,
} from './plan';
import { boardText } from './text';
import { clock, courierColor, placeLabels, promiseText } from './view';
import './board.css';

type Drag =
  /** The finger slides away from the end of the active route and takes what it reaches. */
  | { kind: 'draw'; from: number; x: number; y: number }
  /** One order is carried to another place; `to` is where it would go, null for off the plan. */
  | { kind: 'move'; order: number; x: number; y: number; to: Placement | null; row: number | null };

/** The size of an element's box in whole pixels, kept up to date. */
function useBox<E extends HTMLElement>() {
  const ref = useRef<E>(null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = (): void => {
      const rect = element.getBoundingClientRect();
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);
      if (width > 0 && height > 0) {
        setBox((old) => (old && old.width === width && old.height === height ? old : { width, height }));
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, box] as const;
}

/** "2 parcels, by 10:40": what there is to know about an order. */
function describe(instance: DispatchInstance, order: number, lang: Lang): string {
  const parcels = boardText[lang].parcels(instance.load[order] as number);
  const promise = promiseText(instance, order, lang);
  return promise === '' ? parcels : `${parcels}, ${promise}`;
}

/** What happened to an order that just got its place, in one line. */
function report(instance: DispatchInstance, stop: string, visit: Visit, lang: Lang): string {
  const words = boardText[lang];
  const time = clock(visit.arrive);
  if (visit.late > 0) return words.late(stop, time, visit.late);
  if (visit.start > visit.arrive) return words.waits(stop, time, clock(visit.start));
  const promise = promiseOf(instance, visit.order);
  return promise === 'by' || promise === 'between'
    ? words.inTime(stop, time, clock(instance.due[visit.order] as number))
    : words.arrives(stop, time);
}

/** "−12 min", "+6 min", "±0 min" */
function signed(change: number, lang: Lang): string {
  const amount = duration(Math.abs(change), lang);
  return change === 0 ? `\u00b1${amount}` : `${change < 0 ? '\u2212' : '+'}${amount}`;
}

/** What a placement would do, as a short sign: the minutes it changes, or why it does not fit. */
function offerOf(placement: Placement, change: number, lang: Lang): NonNullable<DayRow['offer']> {
  if (placement.harm > 0) {
    return { text: `\u2715 ${placement.round.over > 0 ? boardText[lang].full : boardText[lang].tooLate}`, tone: 'bad' };
  }
  return { text: signed(change, lang), tone: change < 0 ? 'good' : 'plain' };
}

const NONE: ReadonlySet<number> = new Set();

/** A courier's colour as a CSS value. */
const seriesOf = (courier: number): string => `var(--series-${courierColor(courier)})`;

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
  say,
}: BoardProps<DispatchInstance, DispatchAnswer>) {
  const words = boardText[lang];
  // A plan that was left in the middle goes on with the last courier who has something to do.
  const [active, setActive] = useState(() => {
    const begun = answer.routes.map((route) => route.length > 0).lastIndexOf(true);
    return Math.max(0, begun);
  });
  const [lifted, setLifted] = useState<number | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [mapRef, box] = useBox<HTMLDivElement>();
  // Whatever was picked up belongs to the plan it was picked up in. And an empty plan begins with courier A, as the hint
  // says: after "Start over" and "Play again" too.
  useEffect(() => {
    setLifted(null);
    setDrag(null);
    if (answer.routes.every((route) => route.length === 0)) setActive(0);
  }, [answer, locked]);

  const building = !evaluation.complete;
  const comparison = useMemo(
    () => (locked && !fill ? compare(instance, answer, rival, show) : null),
    [locked, fill, instance, answer, rival, show]
  );
  /** What the board shows while there is nothing to tap. */
  const shown = useMemo(
    () => (fill ? fillIn(instance, answer, fill.keep, fill.answer) : comparison),
    [fill, instance, answer, comparison]
  );
  /** Where the slider of "Optimize from here" stands: the last delivery of a finished plan that stays. */
  const mark = useMemo(
    () => (fill && !building ? byTheClock(instance, fill.keep).at(-1) : undefined),
    [fill, building, instance]
  );

  /** The plan on the board: the player's, with the dragged order already where it would go. */
  const plan = useMemo<DispatchAnswer>(() => {
    if (shown) return shown.front;
    if (drag?.kind !== 'move') return answer;
    return drag.to ? placeAt(answer, drag.order, drag.to.courier, drag.to.place) : without(answer, drag.order);
  }, [shown, answer, drag]);
  const rounds = useMemo(() => plan.routes.map((route) => roundOf(instance, route)), [instance, plan]);
  const visits = useMemo(
    () => new Map(rounds.flatMap((round) => round.visits.map((visit) => [visit.order, visit] as const))),
    [rounds]
  );
  const names = useMemo(
    () =>
      new Map(
        plan.routes.flatMap((route, courier) =>
          route.map((order, i) => [order, `${courierName(courier)}${i + 1}`] as const)
        )
      ),
    [plan]
  );
  const route = plan.routes[active] as readonly number[];
  const last = building && !locked ? route[route.length - 1] : undefined;
  /** The door with the courier's colour around it: where the next delivery follows on, or where the slider stands. */
  const head = last ?? mark;

  /** While an order is picked up: what each courier could do with it. */
  const offers = useMemo(() => {
    if (lifted === null) return null;
    const before = driving(instance, answer);
    return answer.routes.map((_, courier) => {
      const place = bestPlace(instance, answer, lifted, courier);
      return { place, change: driving(instance, placeAt(answer, lifted, courier, place.place)) - before };
    });
  }, [instance, answer, lifted]);

  /** What the next tap cannot use: waiting orders the active courier has no place for, or places the picked-up order cannot go. */
  const faint = useMemo(() => {
    if (locked || drag) return NONE;
    const faint = new Set<number>();
    for (let order = 1; order <= instance.orders; order++) {
      if (lifted === null) {
        if (!names.has(order) && nextPlace(instance, answer, order, active).harm > 0) faint.add(order);
      } else if (order !== lifted && (besidePlace(instance, answer, lifted, order)?.harm ?? 1) > 0) faint.add(order);
    }
    return faint;
  }, [instance, answer, active, lifted, locked, drag, names]);

  /** What dropping the dragged order here would do. */
  const carried = useMemo(
    () =>
      drag?.kind === 'move' && drag.to
        ? offerOf(drag.to, driving(instance, plan) - driving(instance, answer), lang)
        : null,
    [drag, instance, plan, answer, lang]
  );

  const field = useMemo(() => fieldOf(instance), [instance]);
  const scene = useMemo<RouteMapScene>(() => {
    if (shown) return shown.scene;
    const routes: MapRoute[] = [];
    const add = (courier: number): void => {
      const stops = plan.routes[courier] as readonly number[];
      if (stops.length === 0) return;
      const color = courierColor(courier);
      if (building) {
        // The way home from where the courier stands: not driven yet, but already counted.
        routes.push({ id: `home${courier}`, path: [stops[stops.length - 1] as number, 0], color, style: 'dashed' });
        routes.push({ id: `mine${courier}`, path: [0, ...stops], color });
      } else routes.push({ id: `mine${courier}`, path: [0, ...stops, 0], color });
    };
    // The active courier's route lies on top.
    plan.routes.forEach((_, courier) => courier !== active && add(courier));
    add(active);

    const held = lifted ?? (drag?.kind === 'move' ? drag.order : null);
    const markers: MapMarker[] = [
      {
        node: 0,
        shape: 'home',
        color: 'ink',
        ring: building && route.length === 0 && held === null ? 'head' : undefined,
        tappable: held !== null || building,
        draggable: building,
        name: held !== null ? words.depotOff : building ? words.depotNext : words.depot,
      },
    ];
    for (let order = 1; order <= instance.orders; order++) {
      const stop = names.get(order);
      const what = describe(instance, order, lang);
      if (stop === undefined) {
        markers.push({
          node: order,
          color: 'idle',
          state: 'open',
          ring: order === held ? 'lifted' : undefined,
          tappable: true,
          draggable: true,
          name: words.waiting(order, what, courierName(active)),
        });
        continue;
      }
      markers.push({
        node: order,
        color: courierColor(courierOf(plan, order)),
        label: stop,
        ring: order === held ? 'lifted' : undefined,
        tappable: true,
        draggable: true,
        name:
          order === lifted
            ? words.lifted(stop)
            : lifted !== null
              ? words.beside(stop)
              : words.placed(stop, clock((visits.get(order) as Visit).arrive), what),
      });
    }

    let tether: RouteMapScene['tether'] = null;
    if (drag?.kind === 'draw') tether = { node: drag.from, x: drag.x, y: drag.y };
    else if (drag) {
      const { order, x, y } = drag;
      tether = {
        node: order,
        x,
        y,
        label: carried?.text ?? (courierOf(answer, order) < 0 ? undefined : words.off),
        good: carried?.tone === 'good',
      };
    }
    return { ...field, routes, markers, tether };
  }, [
    shown,
    field,
    instance,
    answer,
    plan,
    active,
    route,
    building,
    lifted,
    drag,
    carried,
    visits,
    names,
    words,
    lang,
  ]);

  const layout = useMemo(
    () => (box ? layoutMap({ ...field, routes: [], markers: [] }, box.width, box.height) : null),
    [field, box]
  );
  const size = layout && layout.width >= 460 ? 12 : 11;
  const labels = useMemo(() => layout && placeLabels(instance, layout, size, lang), [instance, layout, size, lang]);

  /** Carries out a placement, makes its courier the active one and says what it did. */
  const put = (order: number, { courier, place, round, harm }: Placement): void => {
    const next = placeAt(answer, order, courier, place);
    const waited = courierOf(answer, order) < 0;
    const visit = round.visits[place] as Visit;
    const stop = `${courierName(courier)}${place + 1}`;
    const change = driving(instance, next) - driving(instance, answer);
    setLifted(null);
    setDrag(null);
    setActive(courier);
    commit(next);
    if (harm > 0) {
      const broken = model.evaluate(instance, next).broken.find(({ rule }) => rule !== 'once');
      say(
        visit.late > 0 || !broken
          ? words.late(stop, clock(visit.arrive), visit.late)
          : words.breaks(stop, broken.text[lang])
      );
    } else if (waited) {
      // With the last order in its place the plan is complete, and the shell says what can be done with it.
      if (next.routes.flat().length === instance.orders) return;
      const what = report(instance, stop, visit, lang);
      say(place < round.visits.length - 1 ? words.inside(what) : what + advice(next, courier));
    } else if (change === 0) say(words.moved(stop, words.same));
    else say(words.moved(stop, (change < 0 ? words.less : words.more)(duration(Math.abs(change), lang))));
  };

  /** What to do when the active courier can take none of the orders that are left. */
  const advice = (next: DispatchAnswer, courier: number): string => {
    const waiting: number[] = [];
    for (let order = 1; order <= instance.orders; order++) if (courierOf(next, order) < 0) waiting.push(order);
    if (waiting.length === 0) return '';
    const takes = (k: number): boolean => waiting.some((order) => nextPlace(instance, next, order, k).harm === 0);
    if (takes(courier)) return '';
    const other = next.routes.findIndex((_, k) => takes(k));
    return ` ${other < 0 ? words.stuck(waiting.length) : words.goOn(courierName(courier), courierName(other))}`;
  };

  const letGo = (): void => {
    setLifted(null);
    setDrag(null);
    say(null);
  };

  const takeOff = (order: number): void => {
    setLifted(null);
    setDrag(null);
    if (courierOf(answer, order) < 0) return say(null);
    commit(without(answer, order));
    say(words.takenOff);
  };

  const onTap = (target: MapTarget): void => {
    if (locked) return;
    if (target.kind !== 'node') {
      if (lifted !== null) letGo();
      return;
    }
    const { node } = target;
    if (lifted !== null) {
      if (node === lifted) return letGo();
      if (node === 0) return takeOff(lifted);
      const beside = besidePlace(instance, answer, lifted, node);
      if (beside) return put(lifted, beside);
    }
    if (node === 0) {
      // Back at the depot: the next courier's turn.
      const empty = answer.routes.findIndex((stops, courier) => stops.length === 0 && courier !== active);
      return onPick(empty >= 0 ? empty : (active + 1) % instance.couriers);
    }
    if (!names.has(node)) return put(node, nextPlace(instance, answer, node, active));
    setLifted(node);
    say(words.pickedUp);
  };

  const onPick = (courier: number): void => {
    if (locked) return;
    if (lifted !== null && offers) {
      const { place, change } = offers[courier] as { place: Placement; change: number };
      if (courier === courierOf(answer, lifted) && place.harm === 0 && change >= 0) return letGo();
      return put(lifted, place);
    }
    setActive(courier);
    say(building ? words.turn(courierName(courier)) : null);
  };

  /** The courier whose row is under a point of the map's box; the pointer may have left the map. */
  const rowAt = (x: number, y: number): number | null => {
    const frame = mapRef.current?.getBoundingClientRect();
    if (!frame || !layout || y * layout.scale + layout.offsetY < layout.height) return null;
    const hit = document.elementFromPoint(
      frame.left + layout.offsetX + x * layout.scale,
      frame.top + layout.offsetY + y * layout.scale
    );
    const row = hit?.closest<HTMLElement>('[data-courier]');
    return row ? Number(row.dataset.courier) : null;
  };

  const gesture = useRef<Drag['kind'] | null>(null);
  const onDrag = (event: MapDragEvent): void => {
    const { phase, node, x, y, over } = event;
    if (phase === 'start') {
      gesture.current = locked ? null : node === 0 || node === last ? 'draw' : 'move';
      setLifted(null);
      say(null);
    }
    if (locked || gesture.current === null) return;
    const ends = phase === 'end' || phase === 'cancel';
    if (gesture.current === 'draw') {
      if (phase !== 'cancel' && over !== null && over !== 0 && building && !names.has(over)) {
        put(over, nextPlace(instance, answer, over, active));
      } else setDrag(ends || !building ? null : { kind: 'draw', from: last ?? 0, x, y });
    } else {
      const row = rowAt(x, y);
      const to =
        row !== null
          ? bestPlace(instance, answer, node, row)
          : over === 0
            ? null
            : placeNear(instance, answer, node, { x, y });
      if (phase === 'end') {
        const home = courierOf(answer, node);
        const stays =
          to && home === to.courier && (answer.routes[home] as readonly number[]).indexOf(node) === to.place;
        if (!to) takeOff(node);
        else if (stays) letGo();
        else put(node, to);
      } else setDrag(phase === 'cancel' ? null : { kind: 'move', order: node, x, y, to, row });
    }
    if (ends) gesture.current = null;
  };

  const rows = rounds.map((round, courier): DayRow => {
    const name = courierName(courier);
    const theirs = comparison?.theirs?.routes[courier];
    const offer = offers?.[courier];
    const target = drag?.kind === 'move' && drag.to?.courier === courier;
    const own = !locked || show !== 'rival' || rival === null;
    return {
      name,
      color: seriesOf(courier),
      lanes: [
        { round, own, kept: fill?.keep.routes[courier]?.length, mark },
        // optimaru's day under the player's, where it is another one.
        ...(own && theirs && String(theirs) !== String(answer.routes[courier])
          ? [{ round: roundOf(instance, theirs), own: false }]
          : []),
      ],
      active: courier === active && !locked && lifted === null && (building || drag === null),
      target,
      label: offer
        ? words.rowOffer(name, offer.place.harm > 0 ? null : signed(offer.change, lang))
        : words.row(
            name,
            round.visits.length,
            round.load,
            instance.capacity,
            duration(round.drive, lang),
            clock(round.back)
          ),
      offer: offer ? offerOf(offer.place, offer.change, lang) : target ? carried : null,
    };
  });

  const unplaced = locked && show === 'rival' && rival ? instance.orders - names.size : 0;
  return (
    <div className="dsp" data-couriers={instance.couriers}>
      <div className="dsp-map" ref={mapRef}>
        <RouteMap scene={scene} label={words.map(instance.orders)} onTap={onTap} onDrag={onDrag} />
        {layout && labels && (
          <Doors
            lang={lang}
            instance={instance}
            layout={layout}
            labels={labels}
            size={size}
            visits={visits}
            faint={faint}
            head={head === undefined ? null : { order: head, color: seriesOf(courierOf(plan, head)) }}
            moved={comparison?.moved ?? null}
          />
        )}
        {unplaced > 0 && <p className="dsp-note">{words.unplaced(unplaced)}</p>}
      </div>
      <Days
        instance={instance}
        rows={rows}
        label={words.rows}
        disabled={locked}
        minutes={words.minutes}
        onPick={onPick}
      />
    </div>
  );
}
