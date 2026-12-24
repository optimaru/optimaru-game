import { describe, expect, it } from 'vitest';
import { levelOf } from '@/lib/game';
import { plainBound } from './generate';
import { model } from './model';
import type { ShopFloorInstance } from './plan';
import { planOf, slackOf } from './plan';
import { hoursClear, linksOf, markSize, movedSteps, placeOfHeld, samePlan, spanOf, storeys } from './view';

/** Four jobs of one step on one machine: a plan is an order. */
const row: ShopFloorInstance = { machines: 1, jobs: [1, 2, 3, 4].map((length) => [{ machine: 0, length }]) };
const [A, B, C, D] = [0, 1, 2, 3];
const moved = (one: number[], other: number[]): number[] =>
  [...movedSteps(planOf(row, { order: one }), planOf(row, { order: other }))].sort();

describe('where two plans differ', () => {
  it('is nowhere when the orders are the same', () => {
    expect(moved([A, B, C, D], [A, B, C, D])).toEqual([]);
    expect(samePlan(planOf(row, { order: [A, B] }), planOf(row, { order: [A, B] }))).toBe(true);
    expect(samePlan(planOf(row, { order: [A, B] }), planOf(row, { order: [B, A] }))).toBe(false);
    expect(samePlan(planOf(row, { order: [A] }), planOf(row, { order: [A, B] }))).toBe(false);
    // An answer of the engine that waits for nothing ends later: it is not the same.
    expect(samePlan(planOf(row, { order: [A, B] }), planOf(row, { order: [A, B], waits: [0, 1] }))).toBe(false);
  });

  it('is at both steps that change places, or at the one that has to move', () => {
    expect(moved([A, B, C, D], [A, C, B, D])).toEqual([B, C]);
    expect(moved([A, B, C, D], [B, C, D, A])).toEqual([A]);
    expect(moved([A, B, C, D], [D, A, B, C])).toEqual([D]);
    expect(moved([A, B, C, D], [D, C, B, A])).toEqual([A, B, C, D]);
  });

  it('is not at a step that only one of them has', () => {
    expect(moved([B, A], [A, C, B, D])).toEqual([A, B]);
    expect(moved([], [A, B])).toEqual([]);
    expect(moved([A, D], [A, B, C, D])).toEqual([]);
  });
});

describe('the marks', () => {
  it('stand side by side, and one above the other where they would touch', () => {
    expect(storeys([10, 60, 110], 30)).toEqual([0, 0, 0]);
    expect(storeys([10, 25, 60], 30)).toEqual([0, 1, 0]);
    expect(storeys([10, 25, 38, 45], 30)).toEqual([0, 1, 2, 0]);
    expect(storeys([], 30)).toEqual([]);
  });

  it('are smaller in low rows, and never too small to see', () => {
    expect([130, 93, 86, 74, 68, 40].map(markSize)).toEqual([28, 28, 28, 22, 20, 20]);
  });
});

describe('a step that is dragged', () => {
  // 0 to 1, 1 to 3, 3 to 6 and 6 to 10.
  const lane = planOf(row, { order: [A, B, C, D] }).lanes[0]!;

  it('has passed another when its leading edge is past the middle of that one', () => {
    const [, b, c] = lane;
    expect([1, 1.4, 1.6, 6, 6.1, 9].map((start) => placeOfHeld(lane, b!, start))).toEqual([1, 1, 1, 2, 3, 3]);
    expect([3, 2.6, 2.1, 1.9, 0.6, 0.4].map((start) => placeOfHeld(lane, c!, start))).toEqual([2, 2, 2, 1, 1, 0]);
  });

  it('gets to both ends of its row, however long it is', () => {
    // The chart ends where the plan does: the longest step cannot begin before 0 or after 6.
    expect(lane.map((block) => placeOfHeld(lane, block, 0))).toEqual([0, 0, 0, 0]);
    expect(lane.map((block) => placeOfHeld(lane, block, 10 - (block.end - block.start)))).toEqual([3, 3, 3, 3]);
  });

  it('is where it was before it moves', () => {
    expect(lane.map((block) => placeOfHeld(lane, block, block.start))).toEqual([0, 1, 2, 3]);
  });
});

describe('the chart', () => {
  const instance = model.generate('view', levelOf(model, null));
  const order = instance.jobs.flatMap((steps, job) => steps.map(() => job));
  const plan = planOf(instance, { order });

  it('shows the same stretch of time whatever the plan, and more only when it has to', () => {
    const span = spanOf(instance);
    expect(Number.isInteger(span)).toBe(true);
    expect(span).toBeGreaterThanOrEqual(1.6 * plainBound(instance));
    expect(spanOf(instance, 5, span - 2)).toBe(span);
    expect(spanOf(instance, 5, span + 10)).toBe(span + 12);
  });

  it('writes the hours that stand clear of the flag', () => {
    // Four hours and a bit on 250 pixels: an hour is 60 of them.
    expect(hoursClear(25, 250, null)).toEqual([1, 2, 3, 4]);
    expect(hoursClear(24, 240, null)).toEqual([1, 2, 3]);
    expect(hoursClear(25, 250, [130, 170])).toEqual([1, 2, 3, 4]);
    expect(hoursClear(25, 250, [130, 172])).toEqual([1, 2, 4]);
    expect(hoursClear(25, 250, [128, 172])).toEqual([1, 4]);
    expect(hoursClear(25, 250, [0, 250])).toEqual([]);
  });

  it('joins the steps of a job that decide the end one after the other', () => {
    // One job after the other: every step decides, and each job is one chain of its own.
    const slack = slackOf(plan);
    for (const { from, to } of linksOf(plan, slack)) {
      expect(to).toMatchObject({ job: from.job, step: from.step + 1, start: from.end });
      expect([slack.get(from.id), slack.get(to.id)]).toEqual([0, 0]);
    }
    expect(linksOf(plan, slack).length).toBeGreaterThan(0);
  });
});
