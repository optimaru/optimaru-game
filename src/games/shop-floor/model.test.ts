import { describe, expect, it } from 'vitest';
import { levelOf } from '@/lib/game';
import { createRng } from '@/lib/rng';
import { format, jobName, model } from './model';
import type { ShopFloorAnswer, ShopFloorInstance } from './plan';
import { planOf } from './plan';

/** Two jobs that cross: A goes to machine 0 for 3 and then to 1 for 2, B to machine 1 for 4 and then to 0 for 1. */
const crossing: ShopFloorInstance = {
  machines: 2,
  jobs: [
    [
      { machine: 0, length: 3 },
      { machine: 1, length: 2 },
    ],
    [
      { machine: 1, length: 4 },
      { machine: 0, length: 1 },
    ],
  ],
};
const [A, B] = [0, 1];
const evaluate = (...order: number[]) => model.evaluate(crossing, { order });

describe('evaluate', () => {
  it('is the end of the last step', () => {
    // A1 0-3, B1 0-4, A2 4-6, B2 4-5.
    expect(evaluate(A, B, A, B)).toEqual({
      complete: true,
      valid: true,
      value: 6,
      broken: [],
      progress: { done: 4, total: 4 },
    });
    // A first on both machines: A1 0-3, A2 3-5, B1 5-9, B2 9-10.
    expect(evaluate(A, A, B, B).value).toBe(10);
    // B first on both: B1 0-4, B2 4-5, A1 5-8, A2 8-10.
    expect(evaluate(B, B, A, A).value).toBe(10);
  });

  it('runs along while the plan is made', () => {
    expect(evaluate()).toEqual({
      complete: false,
      valid: true,
      value: 0,
      broken: [],
      progress: { done: 0, total: 4 },
    });
    expect(evaluate(A)).toMatchObject({ complete: false, value: 3, progress: { done: 1, total: 4 } });
    expect(evaluate(A, B)).toMatchObject({ complete: false, value: 4, progress: { done: 2, total: 4 } });
    // It never goes down: a step only ever comes behind.
    expect(evaluate(A, B, B)).toMatchObject({ complete: false, value: 5 });
  });

  it('is what a clock says that ticks through the day', () => {
    /** The rules as they are told: a machine takes its steps in turn, and a step waits for the one before it in its job. */
    const ticks = ({ jobs, machines }: ShopFloorInstance, order: readonly number[]): number => {
      const waiting = Array.from({ length: machines }, (): { job: number; step: number; left: number }[] => []);
      const given = jobs.map(() => 0);
      for (const job of order) {
        const step = given[job]!++;
        const { machine, length } = jobs[job]![step]!;
        waiting[machine]!.push({ job, step, left: length });
      }
      const done = jobs.map(() => 0);
      let time = 0;
      for (; waiting.some((row) => row.length > 0); time++) {
        const atWork = waiting.filter(([front]) => front && done[front.job] === front.step);
        for (const row of atWork) row[0]!.left -= 1;
        for (const row of atWork) if (row[0]!.left === 0) done[row.shift()!.job]! += 1;
      }
      return time;
    };
    const rng = createRng('ticks');
    for (const level of model.levels) {
      const boards = [0, 1, 2, 3, 4].map((k) => model.generate(`ticks/${level.id}/${k}`, level));
      for (let k = 0; k < 100; k++) {
        const instance = boards[k % 5]!;
        const all = rng.shuffle(instance.jobs.flatMap((steps, job) => steps.map(() => job)));
        const order = all.slice(0, k % 3 === 0 ? rng.int(0, all.length) : all.length);
        expect(model.evaluate(instance, { order }).value).toBe(ticks(instance, order));
      }
    }
  });
});

describe('the number as the site shows it', () => {
  it('is hours and minutes', () => {
    expect(format(38, 'en')).toBe('6 h 20 min');
    expect(format(38, 'ko')).toBe('6시간 20분');
    expect(format(36, 'en')).toBe('6 h');
    expect(format(36, 'ko')).toBe('6시간');
    expect(format(4, 'en')).toBe('40 min');
    expect(format(4, 'ko')).toBe('40분');
    expect(format(0, 'en')).toBe('0 min');
    expect(format(0, 'ko')).toBe('0분');
  });

  it('comes with letters for the jobs', () => {
    expect([0, 1, 5].map(jobName)).toEqual(['A', 'B', 'F']);
  });
});

describe('an answer that is read back', () => {
  const read = (raw: unknown) => model.readAnswer(crossing, raw);

  it('is any list of turns that the jobs have steps for', () => {
    for (const order of [[], [A], [B, B], [A, B, A, B], [B, B, A, A]]) expect(read({ order })).toEqual({ order });
    expect(read({ order: [A, B], note: 'nobody asked' })).toEqual({ order: [A, B] });
    expect(read({ order: [B, A, A, B], waits: [0, 1, 0, 2] })).toEqual({ order: [B, A, A, B], waits: [0, 1, 0, 2] });
  });

  it('is nothing else, whatever comes', () => {
    const loop: unknown[] = [];
    loop.push(loop);
    const orders: unknown[] = [
      undefined,
      null,
      'ABAB',
      { length: 4 },
      [A, A, A],
      [A, B, A, B, A],
      [2],
      [-1],
      [0.5],
      [Number.NaN],
      [Infinity],
      ['0'],
      ['length'],
      ['__proto__'],
      [null],
      [[0]],
      [true],
      new Array(3),
      new Array(5_000_000),
      loop,
    ];
    for (const order of orders) expect(read({ order }), String(typeof order)).toBeNull();
    for (const raw of [null, undefined, 0, 'x', [], () => 0, Symbol('x'), { waits: [0] }]) expect(read(raw)).toBeNull();
    expect(read(JSON.parse('{"__proto__": {"order": [0]}}'))).toBeNull();

    const order = [B, A, A, B];
    const waits: unknown[] = [
      null,
      'late',
      [],
      [0, 1, 0],
      [0, 1, 0, 2, 0],
      // An answer without a wait says so by having none.
      [0, 0, 0, 0],
      [0, -1, 0, 2],
      [0, 0.5, 0, 2],
      [0, '1', 0, 2],
      [0, Number.NaN, 0, 2],
      [0, 1e300, 0, 2],
      [0, 11, 0, 0],
      [0, , 0, 2], // eslint-disable-line no-sparse-arrays
    ];
    for (const wait of waits) expect(read({ order, waits: wait }), JSON.stringify(wait)).toBeNull();
    // Waits belong to a whole plan.
    expect(read({ order: [A, B], waits: [0, 1] })).toBeNull();
  });

  it('does not share anything with what it was read from', () => {
    const raw = { order: [B, A, A, B], waits: [0, 1, 0, 2] };
    const answer = read(raw) as ShopFloorAnswer;
    raw.order[0] = 7;
    raw.waits[1] = 7;
    expect(answer).toEqual({ order: [B, A, A, B], waits: [0, 1, 0, 2] });
  });
});

describe('the engine\u2019s side', () => {
  it('gets the steps job by job', () => {
    expect(model.toProblem(crossing)).toEqual({
      machines: 2,
      operations: [
        { job: 0, machine: 0, duration: 3 },
        { job: 0, machine: 1, duration: 2 },
        { job: 1, machine: 1, duration: 4 },
        { job: 1, machine: 0, duration: 1 },
      ],
    });
    expect(model.toSolution(crossing, { order: [A, B, A, B] })).toEqual({ start: [0, 4, 0, 4] });
  });

  it('is read back as turns: the steps by their starts', () => {
    expect(model.fromSolution(crossing, { start: [0, 4, 0, 4] })).toEqual({ order: [A, B, A, B] });
    // B2 stands a little later than it has to; the end is the same, and so is the plan.
    expect(model.fromSolution(crossing, { start: [0, 4, 0, 5] })).toEqual({ order: [A, B, A, B] });
  });

  it('keeps the engine\u2019s number when the engine left a gap that costs something', () => {
    // B2 could begin at 4, the engine has it at 6: everything is done after 7, and that is what the board must say.
    const solution = { start: [1, 4, 0, 6] };
    const answer = model.fromSolution(crossing, solution);
    expect(answer).toEqual({ order: [B, A, A, B], waits: [0, 1, 0, 2] });
    expect(model.evaluate(crossing, answer)).toMatchObject({ complete: true, value: 7 });
    expect(model.toSolution(crossing, answer)).toEqual(solution);
    // Without the waits it would end earlier than the engine said.
    expect(planOf(crossing, { order: answer.order }).end).toBe(6);
  });

  it('reads its score back as the end, and only when no machine is booked twice', () => {
    expect(model.valueOf({ hard: 0, medium: 0, soft: -38 }, crossing)).toBe(38);
    expect(model.valueOf({ hard: -1, medium: 0, soft: -38 }, crossing)).toBeNull();
    expect(model.valueOf({ hard: 0, medium: -1, soft: -38 }, crossing)).toBeNull();
    expect(Object.is(model.valueOf({ hard: 0, medium: 0, soft: 0 }, crossing), 0)).toBe(true);
  });
});

describe('the levels', () => {
  it('have a daily board of sixteen taps', () => {
    const level = levelOf(model, null);
    expect(level.id).toBe('4x4');
    expect(level.jobs * level.machines).toBe(16);
  });

  it('are named by their size', () => {
    for (const level of model.levels) {
      expect(level.id).toBe(`${level.jobs}x${level.machines}`);
      expect(level.label.en).toBe(`${level.jobs} jobs`);
      expect(level.label.ko).toBe(`작업 ${level.jobs}개`);
    }
  });
});
