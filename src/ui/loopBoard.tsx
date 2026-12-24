// The board of a game whose answer is a loop (Round Trip, Gangnam Run): the route map, and the taps and drags that make
// the loop.
//
// While the loop is open, a tap on a stop takes it next (a tap on the last stop taken steps back), and a
// finger that slides away from the end of the path takes every stop it touches. Once the loop is closed, the
// polishing moves are the engine's own: a tap on a marked crossing uncrosses it, and a stop is moved by
// dragging it onto another leg, or by tapping it and then the stop it should go next to (the same move for a
// keyboard and for a finger that would rather not drag).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Lang } from '@/i18n';
import type { Point } from '@/lib/geometry';
import type { Loop, LoopAnswer } from '@/lib/loop';
import { loopLength, moveIntoLeg, moveNextTo } from '@/lib/loop';
import type { BoardPicture, BoardProps } from './game';
import RouteMap from './RouteMap';
import type { MapDragEvent, MapTarget } from './RouteMap';
import type { MapColor, MapMarker, MapRoute, MapSpot, RouteMapScene } from './routeMapPaint';
import { layoutMap, paintMap } from './routeMapPaint';
import './loop-board.css';

/** What the board says, in one language, about one puzzle. */
export interface LoopWords {
  map: string;
  home: string;
  homeTarget: string;
  open(stop: number): string;
  last(stop: number, place: number): string;
  placed(stop: number, place: number, total: number): string;
  lifted(stop: number): string;
  target(stop: number, place: number): string;
  saidLift(stop: number): string;
  saidDrag(length: string, change: string): string;
  saidSame: string;
  saidMove(change: string): string;
  shorter(amount: string): string;
  longer(amount: string): string;
  same: string;
  /** Said when a stop is taken; a game without it says nothing. */
  saidTake?(from: number, to: number): string;
}

/** What makes the board one game's: its words, its numbers and the ground it is drawn on. */
export interface LoopView<I extends Loop> {
  /** The field is this many units wide and high. */
  field: number;
  /** The player's colour. */
  color: MapColor;
  words(lang: Lang, instance: I): LoopWords;
  format(value: number, lang: Lang): string;
  /** Whether two whole loops are the same to the eye and in length. */
  sameLoop(a: readonly number[], b: readonly number[]): boolean;
  /** The leg of the loop nearest to a point of the field: where a stop dropped there goes. */
  nearestLeg(instance: I, order: readonly number[], point: Point): number;
  /** Straight legs that cross can be uncrossed with a tap. On roads a crossing says nothing. */
  crossings?: {
    find(instance: I, order: readonly number[]): readonly { a: number; b: number; x: number; y: number }[];
    uncross(order: readonly number[], a: number, b: number): number[];
    name(lang: Lang, a: number, b: number): string;
    said(lang: Lang, change: string): string;
  };
  /** What the scene has beside the loop: a grid, or a map and the shape of a leg on it. */
  scene(instance: I): Pick<RouteMapScene, 'grid' | 'ground' | 'leg'>;
  /** Whom the map is owed to, where that has to stand on it. */
  credit?: { text: string; href: string };
}

/** The board of a loop game, and its picture for the result. */
export function loopBoard<I extends Loop>(
  view: LoopView<I>
): {
  Board: (props: BoardProps<I, LoopAnswer>) => ReactNode;
  paintBoard: (
    context: CanvasRenderingContext2D,
    box: { x: number; y: number; width: number; height: number },
    picture: BoardPicture<I, LoopAnswer>
  ) => void;
} {
  const { field, color } = view;

  function changeText(words: LoopWords, lang: Lang, before: number, after: number): string {
    if (after === before) return words.same;
    const amount = view.format(Math.abs(after - before), lang);
    return after < before ? words.shorter(amount) : words.longer(amount);
  }

  /** What a drag under way is doing, and where the pointer is (field units). */
  type Drag = { kind: 'draw'; x: number; y: number } | { kind: 'move'; stop: number; x: number; y: number };

  /**
   * The scene of a finished answer or two, with no interaction: the reveal, the replay, the picture. The one in
   * front has the numbers and the full colour. That is optimaru's, or the player's when it `won`.
   */
  function comparisonScene(
    instance: I,
    mine: readonly number[],
    rival: readonly number[] | null,
    show: 'both' | 'mine' | 'rival',
    won: boolean
  ): RouteMapScene {
    // Both sides found the same loop: draw it once, numbered the way the player went round.
    const theirs = rival !== null && view.sameLoop(mine, rival) ? mine : rival;
    const mineClosed = mine.length === instance.stops;
    const minePath = mine.length === 0 ? [] : mineClosed ? [0, ...mine, 0] : [0, ...mine];
    const mineRoute: MapRoute = { id: 'mine', path: minePath, color };
    const theirRoute: MapRoute | null = theirs && { id: 'rival', path: [0, ...theirs, 0], color: 'go' };
    const mineInFront = theirs === null || show === 'mine' || (show === 'both' && won);

    const routes: MapRoute[] = [];
    if (theirRoute && show === 'both') routes.push({ ...(mineInFront ? theirRoute : mineRoute), style: 'ghost' });
    routes.push(theirRoute && !mineInFront ? theirRoute : mineRoute);
    const place = new Map<number, number>();
    (mineInFront ? mine : theirs).forEach((stop, index) => place.set(stop, index + 1));
    const markers: MapMarker[] = [{ node: 0, shape: 'home', color: 'ink' }];
    for (let stop = 1; stop <= instance.stops; stop++) {
      const at = place.get(stop);
      markers.push(
        at === undefined
          ? { node: stop, color: 'idle', state: 'open' }
          : { node: stop, color: mineInFront ? color : 'goInk', label: String(at) }
      );
    }
    return {
      width: field,
      height: field,
      ...view.scene(instance),
      padding: 'none',
      nodes: instance.points,
      routes,
      markers,
    };
  }

  /**
   * "Optimize from here": the stops that stay are the player's way so far, and optimaru goes on from there. The loop the
   * player has closed lies thin and faint under it, where there is one. While the engine works, `answer` is no more than
   * what stays, and the board waits as it would for the next stop.
   */
  function filledScene(
    instance: I,
    mine: readonly number[],
    keep: readonly number[],
    answer: readonly number[]
  ): RouteMapScene {
    const last = keep.at(-1) ?? 0;
    const whole = answer.length === instance.stops;
    const routes: MapRoute[] = [];
    if (mine.length === instance.stops && !view.sameLoop(mine, answer)) {
      routes.push({ id: 'before', path: [0, ...mine, 0], color, style: 'ghost' });
    }
    if (!whole) routes.push({ id: 'home-leg', path: [last, 0], color: 'idle', style: 'dashed' });
    else if (keep.length < instance.stops) {
      routes.push({ id: 'rival', path: [last, ...answer.slice(keep.length), 0], color: 'go' });
    }
    routes.push({ id: 'mine', path: keep.length === instance.stops ? [0, ...keep, 0] : [0, ...keep], color });

    const place = new Map(answer.map((stop, index) => [stop, index + 1]));
    const markers: MapMarker[] = [
      { node: 0, shape: 'home', color: 'ink', ring: keep.length === 0 ? 'head' : undefined },
    ];
    for (let stop = 1; stop <= instance.stops; stop++) {
      const at = place.get(stop);
      markers.push(
        at === undefined
          ? { node: stop, color: 'idle', state: 'open' }
          : {
              node: stop,
              color: at <= keep.length ? color : 'goInk',
              label: String(at),
              ring: stop === last && keep.length < instance.stops ? 'head' : undefined,
            }
      );
    }
    return {
      width: field,
      height: field,
      ...view.scene(instance),
      padding: 'none',
      nodes: instance.points,
      routes,
      markers,
    };
  }

  /** Whether the player's loop is complete and shorter than optimaru's. */
  function beats(instance: I, mine: readonly number[], rival: readonly number[]): boolean {
    return mine.length === instance.stops && loopLength(instance, mine) < loopLength(instance, rival);
  }

  function Board({
    lang,
    instance,
    answer,
    evaluation,
    commit,
    locked,
    fill,
    rival,
    show,
    target,
    say,
  }: BoardProps<I, LoopAnswer>) {
    const words = useMemo(() => view.words(lang, instance), [lang, instance]);
    const { order } = answer;
    const closed = evaluation.complete;
    const [lifted, setLifted] = useState<number | null>(null);
    const [drag, setDrag] = useState<Drag | null>(null);
    // What the drag under way began as: the slide that takes the last stop must not go on to move stops.
    const gesture = useRef<Drag['kind'] | null>(null);

    // Whatever was picked up belongs to the answer it was picked up in.
    useEffect(() => {
      setLifted(null);
      setDrag(null);
    }, [answer, locked]);

    /** The loop as it would be if the dragged stop were dropped where the pointer is. */
    const preview = useMemo(() => {
      if (drag?.kind !== 'move' || !closed) return null;
      const rest = order.filter((stop) => stop !== drag.stop);
      return moveIntoLeg(order, drag.stop, view.nearestLeg(instance, rest, drag));
    }, [drag, closed, order, instance]);

    const scene = useMemo<RouteMapScene>(() => {
      if (fill) return filledScene(instance, order, fill.keep.order, fill.answer.order);
      if (locked) {
        // During the replay optimaru is still on its way: who has won shows when it has arrived.
        const arrived = rival !== null && loopLength(instance, rival.order) === target;
        const won = arrived && beats(instance, order, rival.order);
        return comparisonScene(instance, order, rival ? rival.order : null, show, won);
      }

      const shown = preview ?? order;
      const place = new Map<number, number>();
      shown.forEach((stop, index) => place.set(stop, index + 1));
      const last = shown[shown.length - 1];

      const routes: MapRoute[] = [];
      if (shown.length > 0) {
        if (closed) {
          routes.push({ id: 'mine', path: [0, ...shown, 0], color });
        } else {
          // The way home from where the path stands: not travelled yet, but already counted.
          routes.push({ id: 'home-leg', path: [last as number, 0], color: 'idle', style: 'dashed' });
          routes.push({ id: 'mine', path: [0, ...shown], color });
        }
      }

      const markers: MapMarker[] = [
        {
          node: 0,
          shape: 'home',
          color: 'ink',
          ring: shown.length === 0 ? 'head' : undefined,
          tappable: closed && lifted !== null,
          draggable: shown.length === 0,
          name: closed && lifted !== null ? words.homeTarget : words.home,
        },
      ];
      for (let stop = 1; stop <= instance.stops; stop++) {
        const at = place.get(stop);
        if (at === undefined) {
          markers.push({ node: stop, color: 'idle', state: 'open', tappable: true, name: words.open(stop) });
        } else if (!closed) {
          const isLast = stop === last;
          markers.push({
            node: stop,
            color,
            label: String(at),
            ring: isLast ? 'head' : undefined,
            tappable: isLast,
            draggable: isLast,
            name: isLast ? words.last(stop, at) : undefined,
          });
        } else {
          const isLifted = stop === lifted || (drag?.kind === 'move' && stop === drag.stop);
          markers.push({
            node: stop,
            color,
            label: String(at),
            ring: isLifted ? 'lifted' : undefined,
            tappable: true,
            draggable: true,
            name: isLifted
              ? words.lifted(stop)
              : lifted !== null
                ? words.target(stop, at)
                : words.placed(stop, at, instance.stops),
          });
        }
      }

      const spots: MapSpot[] = [];
      if (closed && !drag && view.crossings) {
        for (const crossing of view.crossings.find(instance, order)) {
          spots.push({
            id: `${crossing.a}-${crossing.b}`,
            kind: 'cross',
            x: crossing.x,
            y: crossing.y,
            name: view.crossings.name(lang, crossing.a + 1, crossing.b + 1),
          });
        }
      }

      let tether: RouteMapScene['tether'] = null;
      if (drag?.kind === 'draw' && !closed) {
        tether = { node: last ?? 0, x: drag.x, y: drag.y };
      } else if (drag?.kind === 'move' && preview) {
        const change = loopLength(instance, preview) - loopLength(instance, order);
        const label = change === 0 ? undefined : `${change < 0 ? '\u2212' : '+'}${view.format(Math.abs(change), lang)}`;
        tether = { node: drag.stop, x: drag.x, y: drag.y, label, good: change < 0 };
      }

      return {
        width: field,
        height: field,
        ...view.scene(instance),
        padding: 'none',
        nodes: instance.points,
        routes,
        markers,
        spots,
        tether,
      };
    }, [instance, order, closed, locked, fill, rival, show, target, lifted, drag, preview, words, lang]);

    /** Takes a stop next. */
    const take = (stop: number): void => {
      commit({ order: [...order, stop] });
      if (words.saidTake) say(words.saidTake(order.at(-1) ?? 0, stop));
    };

    const onTap = (target: MapTarget): void => {
      if (locked) return;
      if (!closed) {
        if (target.kind !== 'node' || target.node === 0) return;
        if (!order.includes(target.node)) take(target.node);
        else if (target.node === order[order.length - 1]) commit({ order: order.slice(0, -1) });
        return;
      }
      if (target.kind === 'spot') {
        if (!view.crossings) return;
        const [a, b] = target.id.split('-').map(Number) as [number, number];
        const next = view.crossings.uncross(order, a, b);
        commit({ order: next });
        say(
          view.crossings.said(lang, changeText(words, lang, loopLength(instance, order), loopLength(instance, next)))
        );
        return;
      }
      if (target.kind === 'empty') {
        if (lifted !== null) {
          setLifted(null);
          say(null);
        }
        return;
      }
      if (lifted === null) {
        if (target.node === 0) return;
        setLifted(target.node);
        say(words.saidLift(target.node));
        return;
      }
      if (target.node === lifted) {
        setLifted(null);
        say(null);
        return;
      }
      const next = moveNextTo(instance, order, lifted, target.node);
      setLifted(null);
      commit({ order: next });
      say(words.saidMove(changeText(words, lang, loopLength(instance, order), loopLength(instance, next))));
    };

    /** Sliding from the end of the path: every stop the pointer reaches is taken next. */
    const onDraw = (event: MapDragEvent): void => {
      const over = event.over;
      if (!closed && event.phase !== 'cancel' && over !== null && over !== 0 && !order.includes(over)) {
        take(over);
      } else if (closed || event.phase === 'end' || event.phase === 'cancel') {
        setDrag(null);
      } else {
        setDrag({ kind: 'draw', x: event.x, y: event.y });
      }
    };

    /** Dragging a stop of the closed loop: it goes into the leg nearest to the pointer. */
    const onMove = (event: MapDragEvent): void => {
      if (event.phase === 'cancel' || !closed) {
        setDrag(null);
        say(null);
        return;
      }
      const rest = order.filter((stop) => stop !== event.node);
      const next = moveIntoLeg(order, event.node, view.nearestLeg(instance, rest, event));
      const before = loopLength(instance, order);
      const after = loopLength(instance, next);
      const unchanged = next.every((stop, index) => stop === order[index]);
      if (event.phase === 'end') {
        setDrag(null);
        if (unchanged) {
          say(null);
        } else {
          commit({ order: next });
          say(words.saidMove(changeText(words, lang, before, after)));
        }
        return;
      }
      setLifted(null);
      setDrag({ kind: 'move', stop: event.node, x: event.x, y: event.y });
      say(
        unchanged ? words.saidSame : words.saidDrag(view.format(after, lang), changeText(words, lang, before, after))
      );
    };

    const onDrag = (event: MapDragEvent): void => {
      if (event.phase === 'start') gesture.current = locked ? null : closed ? 'move' : 'draw';
      if (locked || gesture.current === null) return;
      if (gesture.current === 'draw') onDraw(event);
      else onMove(event);
      if (event.phase === 'end' || event.phase === 'cancel') gesture.current = null;
    };

    return (
      <div className="loop-board">
        <RouteMap scene={scene} label={words.map} onTap={onTap} onDrag={onDrag} />
        {view.credit && (
          <a className="loop-credit" href={view.credit.href} target="_blank" rel="noopener">
            {view.credit.text}
          </a>
        )}
      </div>
    );
  }

  /** The board as a picture: both loops, the better one in front. */
  function paintBoard(
    context: CanvasRenderingContext2D,
    box: { x: number; y: number; width: number; height: number },
    { instance, answer, rival, palette }: BoardPicture<I, LoopAnswer>
  ): void {
    const won = rival !== null && beats(instance, answer.order, rival.order);
    const scene = comparisonScene(instance, answer.order, rival ? rival.order : null, 'both', won);
    context.save();
    context.translate(box.x, box.y);
    context.beginPath();
    context.rect(0, 0, box.width, box.height);
    context.clip();
    paintMap(context, scene, layoutMap(scene, box.width, box.height), palette);
    if (view.credit) {
      // The picture leaves the site, and the credit has to go along.
      context.font = `500 10px ${palette.font}`;
      context.textAlign = 'right';
      context.textBaseline = 'alphabetic';
      const width = context.measureText(view.credit.text).width;
      context.globalAlpha = 0.82;
      context.fillStyle = palette.surface;
      context.fillRect(box.width - width - 12, box.height - 17, width + 12, 17);
      context.globalAlpha = 1;
      context.fillStyle = palette.ink2;
      context.fillText(view.credit.text, box.width - 6, box.height - 5);
    }
    context.restore();
  }

  return { Board, paintBoard };
}
