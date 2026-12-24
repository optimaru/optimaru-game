import { describe, expect, it } from 'vitest';
import type { MapMarker, RouteMapScene } from './routeMapPaint';
import { layoutMap, lightPalette, paintMap, placeSpots, spotRadius } from './routeMapPaint';

const scene = (change: Partial<RouteMapScene> = {}): RouteMapScene => ({
  width: 1000,
  height: 1000,
  nodes: [
    { x: 100, y: 100 },
    { x: 900, y: 100 },
    { x: 500, y: 800 },
  ],
  routes: [],
  markers: [],
  ...change,
});

describe('layoutMap', () => {
  it('fits the field into its box, in the middle, without stretching it', () => {
    const wide = layoutMap(scene({ padding: 'none' }), 800, 400);
    expect(wide).toMatchObject({ scale: 0.4, offsetX: 200, offsetY: 0 });
    const tall = layoutMap(scene({ padding: 'none' }), 300, 500);
    expect(tall).toMatchObject({ scale: 0.3, offsetX: 0, offsetY: 100 });
  });

  it('leaves room for the marks at the edge unless the field has a margin of its own', () => {
    const { scale, offsetX, radius } = layoutMap(scene(), 400, 400);
    expect(offsetX).toBeGreaterThanOrEqual(radius + 8);
    expect(offsetX * 2 + 1000 * scale).toBeCloseTo(400);
  });

  it('draws marks smaller where nodes are close, and without labels when they cannot be read', () => {
    const roomy = layoutMap(scene(), 600, 600);
    expect(roomy).toMatchObject({ radius: 13, labels: true });
    const crowd = Array.from({ length: 1001 }, (_, i) => ({ x: (i % 32) * 31, y: Math.floor(i / 32) * 31 }));
    const crowded = layoutMap(scene({ nodes: crowd }), 360, 360);
    expect(crowded.radius).toBeLessThan(5);
    expect(crowded.labels).toBe(false);
  });

  it('survives a map without nodes and a box without room', () => {
    expect(layoutMap(scene({ nodes: [] }), 400, 400).radius).toBeGreaterThan(0);
    expect(layoutMap(scene(), 1, 1).scale).toBeGreaterThan(0);
  });
});

describe('placeSpots', () => {
  const layout = layoutMap(scene({ padding: 'none' }), 1000, 1000);
  const place = (...spots: Array<[number, number]>) =>
    placeSpots(
      scene({ padding: 'none', spots: spots.map(([x, y], i) => ({ id: `s${i}`, x, y, kind: 'cross' })) }),
      layout
    );
  const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

  it('leaves a spot in the open where it is', () => {
    expect(place([500, 400])).toEqual([{ x: 500, y: 400 }]);
    expect(place()).toEqual([]);
  });

  it('moves a spot out from under a mark, just far enough', () => {
    const clear = layout.radius + spotRadius(layout) + 1;
    const [beside] = place([505, 800]);
    expect(apart(beside!, { x: 500, y: 800 })).toBeCloseTo(clear);
    expect(beside!.x).toBeGreaterThan(500);
    // Exactly on it there is no direction to go: up.
    expect(place([500, 800])).toEqual([{ x: 500, y: 800 - clear }]);
  });

  it('keeps two spots apart, so each can be tapped', () => {
    const [a, b] = place([300, 500], [302, 500]);
    expect(apart(a!, b!)).toBeGreaterThanOrEqual(2 * spotRadius(layout));
  });

  it('keeps a spot on the field', () => {
    for (const { x, y } of place([0, 0], [1000, 1000], [-50, 2000])) {
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
      expect(Math.max(x, y)).toBeLessThanOrEqual(1000);
    }
  });
});

describe('paintMap', () => {
  /** A canvas context that writes down what it is told. */
  function recorder() {
    const calls: Array<[string, ...unknown[]]> = [];
    const context = new Proxy({} as Record<string, unknown>, {
      get: (state, name: string) => {
        if (name === 'measureText') return () => ({ width: 40 });
        if (name in state) return state[name];
        return (...args: unknown[]) => {
          calls.push([name, ...args]);
        };
      },
    });
    return { context: context as unknown as CanvasRenderingContext2D, calls };
  }

  const markers: MapMarker[] = [
    { node: 0, shape: 'home', color: 'ink', ring: 'head' },
    { node: 1, color: 1, label: '1', state: 'late', note: '+12 min' },
    { node: 2, color: 'idle', label: '2', state: 'open' },
  ];

  function paint(change: Partial<RouteMapScene>, effects = {}) {
    const { context, calls } = recorder();
    const full = scene({ markers, grid: 100, ...change });
    paintMap(context, full, layoutMap(full, 600, 600), lightPalette, effects);
    for (const [name, ...args] of calls) {
      for (const arg of args) if (typeof arg === 'number') expect(arg, name).not.toBeNaN();
    }
    return { calls, words: calls.filter(([name]) => name === 'fillText').map(([, words]) => words) };
  }

  it('writes the numbers of the stops that are taken, and the notes', () => {
    expect(paint({}).words).toEqual(['1', '+12 min']);
  });

  it('draws every state of a mark, every style of a route, and a drag', () => {
    const states: MapMarker[] = ([undefined, 'open', 'late', 'unserved', 'dim'] as const).flatMap((state) =>
      ([undefined, 'head', 'lifted'] as const).map((ring) => ({
        node: 1,
        color: 'goInk' as const,
        label: '7',
        state,
        ring,
      }))
    );
    const { calls } = paint(
      {
        markers: states,
        routes: [
          { id: 'a', path: [0, 1, 2, 0], color: 1 },
          { id: 'b', path: [0, 2, 1], color: 'go', style: 'ghost' },
          { id: 'c', path: [1, 0], color: 'ink', style: 'dashed' },
          { id: 'd', path: [], color: 2 },
        ],
        spots: [{ id: 's', x: 500, y: 500, kind: 'cross' }],
        tether: { node: 2, x: 10, y: 5, label: '\u22123.1 km', good: true },
      },
      {
        pop: new Map([[1, 0.4]]),
        drawn: new Map([['a', 1.5]]),
        fading: [{ route: { id: 'old', path: [0, 1], color: 3 }, alpha: 0.5 }],
        spotPop: new Map([['s', 0.2]]),
        pulse: 0.3,
        hover: { kind: 'node', node: 1 },
      }
    );
    expect(calls.length).toBeGreaterThan(100);
    // What it changed on the context it puts back.
    expect(calls[0]).toEqual(['save']);
    expect(calls.at(-1)).toEqual(['restore']);
  });

  it('skips a marker or a route whose node does not exist', () => {
    expect(() =>
      paint({ markers: [{ node: 99, color: 1 }], routes: [{ id: 'x', path: [0, 99], color: 1 }] })
    ).not.toThrow();
  });
});
