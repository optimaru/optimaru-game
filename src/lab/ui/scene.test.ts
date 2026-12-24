import { describe, expect, it } from 'vitest';
import { baseline, buildProblem, check, parseInstance, xtwRules } from '@/lab';
import { randomSample, writeXtw } from '../testing/samples.ts';
import { assignSlots, fieldOf, sceneOf } from './scene';
import { practiceInstance } from './practice';

const instance = parseInstance(writeXtw(randomSample('scene', 30)));
const field = fieldOf(instance);
const routes = baseline(buildProblem(instance, xtwRules));

describe('an answer as a map', () => {
  it('puts the instance into a field of its own size, north up', () => {
    const { width, height, nodes } = fieldOf({ x: [10, 30, 10], y: [-5, 5, 15] });
    expect([width, height]).toEqual([20, 20]);
    expect(nodes).toEqual([
      { x: 0, y: 20 },
      { x: 20, y: 10 },
      { x: 0, y: 0 },
    ]);
    // All on one spot, or on a line: still a field.
    expect(fieldOf({ x: [3, 3], y: [1, 9] })).toMatchObject({ width: 1, height: 8 });
  });

  it('before there is an answer, the customers wait', () => {
    const scene = sceneOf({ field, routes: null, slots: null });
    expect(scene.routes).toEqual([]);
    expect(scene.markers).toHaveLength(instance.n + 1);
    expect(scene.markers.slice(0, -1).every((marker) => marker.color === 'idle')).toBe(true);
    expect(scene.markers.at(-1)).toMatchObject({ node: 0, shape: 'home' });
  });

  it('draws every route and colours its customers like it', () => {
    const slots = assignSlots(field, routes, null);
    const scene = sceneOf({ field, routes, slots, labelOf: (route) => String(route + 1) });
    const drawn = scene.routes.filter((route) => route.id.startsWith('r'));
    expect(drawn.map((route) => route.path)).toEqual(routes);
    for (const route of drawn) {
      for (const customer of route.path) {
        expect(scene.markers.find((marker) => marker.node === customer)?.color).toBe(route.color);
      }
    }
    // The way out and home: faint, through the depot.
    expect(scene.routes.filter((route) => route.id.startsWith('h')).every((route) => route.style === 'ghost')).toBe(
      true
    );
    // One number beside each route, on one of its own customers.
    const notes = scene.markers.filter((marker) => marker.note !== undefined);
    expect(notes.map((marker) => marker.note).sort()).toEqual(routes.map((_, r) => String(r + 1)).sort());
    for (const { node, note } of notes) expect(routes[Number(note) - 1]).toContain(node);
  });

  it('writes the number of a route where the map has room for it', () => {
    // The depot on the left; the farthest customer of the first route is at the right edge, the second has no other.
    const place = fieldOf({ x: [0, 50, 90, 100, 99], y: [0, 10, 20, 30, 0] });
    const scene = sceneOf({ field: place, routes: [[1, 2, 3], [4]], slots: null, labelOf: (route) => `${route + 1}` });
    const notes = scene.markers.filter((marker) => marker.note !== undefined);
    expect(notes.map(({ node, note }) => [node, note])).toEqual([
      [2, '1'],
      [4, '2'],
    ]);
  });

  it('one route in focus: the others stand back and keep quiet', () => {
    const slots = assignSlots(field, routes, null);
    const scene = sceneOf({ field, routes, slots, focus: 1, labelOf: (route) => String(route + 1) });
    expect(scene.routes.filter((route) => route.style !== 'ghost').map((route) => route.id)).toEqual(['h1', 'r1']);
    // Last, so that it lies over the others.
    expect(scene.routes.at(-1)?.id).toBe('r1');
    const focused = new Set(routes[1]);
    for (const marker of scene.markers) {
      if (marker.node !== 0) expect(marker.state).toBe(focused.has(marker.node) ? undefined : 'dim');
    }
    expect(scene.markers.filter((marker) => marker.note !== undefined).map((marker) => marker.note)).toEqual(['2']);
  });

  it('marks who is late and who was forgotten', () => {
    const [gone, ...rest] = routes.flat() as [number, ...number[]];
    const report = check(instance, xtwRules, [rest]);
    const late = report.violations.flatMap((violation) =>
      violation.code === 'late-start' ? [violation.customer] : []
    );
    expect(late.length).toBeGreaterThan(0);
    const scene = sceneOf({ field, routes: [rest], slots: assignSlots(field, [rest], null), report });
    const state = (node: number) => scene.markers.find((marker) => marker.node === node)?.state;
    expect(state(gone)).toBe('unserved');
    for (const customer of late) expect(state(customer)).toBe('late');
  });

  it('survives routes with anything in them', () => {
    const odd = [[], [0, 5, 999, 5], [-1], [3]];
    const slots = assignSlots(field, odd, null);
    const scene = sceneOf({ field, routes: odd, slots, labelOf: (route) => String(route + 1) });
    for (const route of scene.routes) for (const node of route.path) expect(field.nodes[node]).toBeDefined();
  });

  it('a route keeps its colour while answers stream in', () => {
    const before = assignSlots(field, routes, null);
    expect(new Set(before.routes).size).toBe(routes.length);
    // The same routes in another order, one customer moved.
    const [a, b, ...others] = routes as [number[], number[], ...number[][]];
    const moved = [...others, b.concat(a.slice(-1)), a.slice(0, -1)].filter((route) => route.length > 0);
    const after = assignSlots(field, moved, before);
    expect(new Set(after.routes).size).toBe(moved.length);
    others.forEach((_, r) => expect(after.routes[r]).toBe(before.routes[r + 2]));
    expect(after.routes[others.length]).toBe(before.routes[1]);
  });

  it('is quick enough for a frame with four hundred customers', () => {
    const large = practiceInstance({ size: 400, seed: 1 });
    const answer = baseline(buildProblem(large, xtwRules));
    const place = fieldOf(large);
    const slots = assignSlots(place, answer, null);
    const from = performance.now();
    for (let i = 0; i < 20; i++) sceneOf({ field: place, routes: answer, slots: assignSlots(place, answer, slots) });
    expect((performance.now() - from) / 20).toBeLessThan(20);
  });
});
