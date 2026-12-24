import { describe, expect, it } from 'vitest';
import { answerAt, layOutRace, niceStep, placeNames, tableTimes, timeTicks } from './race';
import type { RaceBand, RaceInput, RaceLane, RaceLine, RacePath } from './race';

const line = (id: string, endMs: number, ...points: [ms: number, routes: number, distance: number][]): RaceLine => ({
  id,
  endMs,
  points: points.map(([ms, routes, distance]) => ({ ms, routes, distance })),
});

const draw = (input: Partial<RaceInput>) =>
  layOutRace({ lines: [], best: null, lanes: true, spanMs: 10_000, width: 600, height: 240, ...input });

const lanes = (rows: readonly (RaceLane | RaceBand)[]): RaceLane[] => rows.filter((row) => row.kind === 'lane');

/** The last height of a path. */
const heights = (d: string): number[] =>
  [...d.matchAll(/M[\d.]+ ([\d.]+)|V([\d.]+)/g)].map((match) => Number(match[1] ?? match[2]));

describe('the race chart', () => {
  it('fewest routes first: a better answer is always lower, also when it is longer', () => {
    const engine = line('a', 10_000, [100, 12, 9000], [2000, 11, 9400], [5000, 11, 9100], [8000, 10, 9600]);
    const { rows, paths, bestY } = draw({ lines: [engine], best: { routes: 10, distance: 9300 } });
    expect(rows.map((row) => row.kind === 'lane' && row.routes)).toEqual([12, 11, 10]);
    const down = heights(paths[0]?.d ?? '');
    expect(down).toEqual([...down].sort((a, b) => a - b));
    expect(new Set(down).size).toBe(4);
    expect(bestY).toBeGreaterThan(down.at(-1) as number);
  });

  it('one unit of distance is the same height in every lane', () => {
    const { rows } = draw({
      lines: [line('a', 10_000, [0, 12, 9000], [2000, 12, 8000], [4000, 11, 9500], [8000, 11, 9250])],
    });
    // The least height of a lane comes on top of the share by distance, so compare the shares.
    const [twelve, eleven] = lanes(rows) as [RaceLane, RaceLane];
    const share = (lane: RaceLane): number => (lane.bottom - lane.top - 22) / (lane.high - lane.low);
    expect(share(twelve)).toBeCloseTo(share(eleven), 6);
  });

  it('distance alone: one lane without a number', () => {
    const { rows, paths } = draw({
      lanes: false,
      lines: [line('a', 1000, [0, 19, 17000], [500, 20, 16500])],
      best: { routes: 20, distance: 16375 },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'lane', routes: null, low: 16375, high: 17000 });
    const [first, last] = heights(paths[0]?.d ?? '');
    expect(last).toBeGreaterThan(first as number);
  });

  it('numbers of routes a run only passed through share a narrow band', () => {
    const { rows } = draw({
      lines: [
        line(
          'a',
          10_000,
          [0, 22, 9000],
          [10, 21, 9000],
          [20, 20, 9000],
          [30, 19, 9000],
          [40, 18, 9000],
          [9000, 17, 9500]
        ),
      ],
    });
    expect(rows.map((row) => (row.kind === 'lane' ? row.routes : `${row.kind} ${row.from}-${row.to}`))).toEqual([
      'passed 22-19',
      18,
      17,
    ]);
  });

  it('numbers nobody had are a gap', () => {
    const { rows } = draw({
      lines: [line('a', 10_000, [0, 16, 9000], [5000, 15, 9000])],
      best: { routes: 11, distance: 8000 },
    });
    expect(rows.map((row) => (row.kind === 'lane' ? row.routes : `${row.kind} ${row.from}-${row.to}`))).toEqual([
      16,
      15,
      'empty 14-12',
      11,
    ]);
    // Nothing overlaps and the rows fill the height.
    rows.forEach((row, i) => expect(row.top).toBeCloseTo(i === 0 ? 0 : (rows[i - 1]?.bottom ?? 0)));
    expect(rows.at(-1)?.bottom).toBeCloseTo(240);
  });

  it('a line runs to where the run is now and not beyond the chart', () => {
    const { paths } = draw({ lines: [line('a', 4000, [0, 9, 100]), line('b', 99_000, [1000, 9, 90]), line('c', 0)] });
    expect(paths.map(({ x }) => x)).toEqual([240, 600, 0]);
    expect(paths[2]?.d).toBe('');
  });

  it('hundreds of answers become a short path', () => {
    const points = Array.from({ length: 5000 }, (_, i) => [i * 2, 9, 20_000 - i] as [number, number, number]);
    const { paths } = draw({ lines: [line('a', 10_000, ...points)] });
    expect(paths[0]?.d.length).toBeLessThan(12_000);
    expect(heights(paths[0]?.d ?? '').at(-1)).toBeCloseTo(234, 0);
  });

  it('everything at once in one place is drawn in the middle', () => {
    const { rows, bestY } = draw({ best: { routes: 9, distance: 100 } });
    expect(rows).toHaveLength(1);
    expect(bestY).toBeCloseTo(120);
  });

  it('writes round distances in one lane only: the lowest with room for them', () => {
    const { rows } = draw({
      lines: [line('a', 10_000, [0, 12, 9900], [2000, 12, 9000], [4000, 11, 9900], [8000, 11, 9100])],
      best: { routes: 9, distance: 9000 },
    });
    const marked = lanes(rows).filter((lane) => lane.ticks.length > 0);
    expect(marked.map((lane) => lane.routes)).toEqual([11]);
    expect(marked[0]?.ticks.map((tick) => tick.distance)).toEqual([9200, 9400, 9600, 9800]);
    // Lanes too thin for a scale have none.
    const thin = draw({ lines: [line('a', 10_000, [0, 12, 99_000], [2000, 12, 9000])], height: 30 });
    expect(lanes(thin.rows).map((lane) => lane.ticks)).toEqual([[]]);
  });

  describe('the names of the lines', () => {
    /** A line that goes along at each height from its `x` on, until `end`. */
    const path = (id: string, end: number, ...steps: [x: number, y: number][]): RacePath => {
      const last = (steps.at(-1) as [number, number])[1];
      return { id, d: 'M0 0', x: end, y: last, corners: [...steps, [end, last]].map(([x, y]) => ({ x, y }) as never) };
    };
    const place = (paths: RacePath[], first: string[] = [], height = 200) =>
      placeNames(paths, { widthOf: () => 14, first: (i) => first.includes(paths[i]?.id ?? ''), height });

    it('stand over the line, or under it where another line is in the way', () => {
      expect(place([path('a', 600, [0, 100]), path('b', 600, [0, 110])])).toEqual([93, 125]);
      expect(place([path('a', 600, [0, 100]), path('b', 600, [0, 140])])).toEqual([93, 133]);
      // A step down close to the end is in the way as well.
      expect(place([path('a', 600, [0, 60], [585, 100])])).toEqual([115]);
      // A line that stopped earlier is not.
      expect(place([path('a', 300, [0, 100]), path('b', 600, [310, 95])])).toEqual([93, 88]);
    });

    it('never lie on each other or on a line, and the latest runs choose first', () => {
      const many = Array.from({ length: 6 }, (_, i) => path(`${i}`, 600, [0, 60 + 4 * i]));
      const names = place(many, ['4', '5']);
      const given = names.filter((y): y is number => y !== null).sort((a, b) => a - b);
      expect(names[4] ?? names[5]).not.toBeNull();
      expect(given.length).toBeGreaterThan(1);
      given.forEach((y, i) => {
        if (i > 0) expect(y - (given[i - 1] as number)).toBeGreaterThanOrEqual(11);
        for (const { y: end } of many) expect(end < y - 11 || end > y + 2).toBe(true);
      });
    });

    it('stay inside the chart, and a line that is not there has none', () => {
      expect(place([path('a', 600, [0, 8])])).toEqual([23]);
      expect(place([path('a', 600, [0, 195])])).toEqual([188]);
      expect(place([{ id: 'a', d: '', x: 0, y: 0, corners: [] }])).toEqual([null]);
    });
  });

  it('round steps and times', () => {
    expect(niceStep(100, 5)).toBe(20);
    expect(niceStep(7, 5)).toBe(2);
    expect(niceStep(0.7, 5)).toBe(0.2);
    expect(niceStep(0, 5)).toBe(1);
    expect(timeTicks(1000)).toEqual([0, 200, 400, 600, 800, 1000]);
    expect(timeTicks(10_000)).toEqual([0, 2000, 4000, 6000, 8000, 10_000]);
    expect(timeTicks(60_000)).toEqual([0, 10_000, 20_000, 30_000, 40_000, 50_000, 60_000]);
    expect(timeTicks(300_000)).toEqual([0, 60_000, 120_000, 180_000, 240_000, 300_000]);
    expect(tableTimes(10_000)).toEqual([100, 300, 1000, 3000, 10_000]);
  });

  it('knows what a run stood at', () => {
    const run = line('a', 5000, [100, 12, 9000], [2000, 11, 9400]);
    expect(answerAt(run, 50)).toBeNull();
    expect(answerAt(run, 100)?.routes).toBe(12);
    expect(answerAt(run, 1999)?.routes).toBe(12);
    expect(answerAt(run, 9999)?.routes).toBe(11);
  });
});
