import { describe, expect, it } from 'vitest';
import { dailyBoard } from '@/lib/board';
import { levelOf } from '@/lib/game';
import { loopLength, nodeAt } from '@/lib/loop';
import { hash32 } from '@/lib/rng';
import { readRoads } from '@/lib/roads/node';
import { FIELD, city, keepRight, openCity } from './city';
import { driveOf, format, model, nearestLeg, shortestLooking, tidy, waste } from './model';

await openCity(() => readRoads('gangnam'));

describe('the city', () => {
  it('has public places with a name in both languages, on the board', () => {
    const { places } = city();
    expect(places.length).toBeGreaterThan(80);
    expect(new Set(places.map((place) => place.name.ko)).size).toBe(places.length);
    for (const { name, point } of places) {
      expect(name.ko).toMatch(/[가-힣]/);
      expect(name.en).toMatch(/^[\x20-\x7e]+$/);
      for (const v of [point.x, point.y]) {
        expect(v).toBeGreaterThan(0);
        expect(v).toBeLessThan(FIELD);
      }
    }
  });

  it('has drives that differ there and back', () => {
    const { places, seconds } = city();
    const n = places.length;
    let differ = 0;
    for (let a = 0; a < n; a++) {
      for (let b = 0; b < a; b++) if (Math.abs(seconds[a * n + b]! - seconds[b * n + a]!) >= 60) differ++;
    }
    expect(differ / ((n * (n - 1)) / 2)).toBeGreaterThan(0.25);
  });

  it('draws a drive from one mark to the other', () => {
    const { places, drive } = city();
    const line = drive(0, 5);
    expect(line.length).toBeGreaterThan(5);
    expect(line[0]).toEqual(places[0]!.point);
    expect(line.at(-1)).toEqual(places[5]!.point);
    expect(drive(0, 5)).toBe(line);
  });
});

describe('a drive on the map', () => {
  it('keeps to the right', () => {
    const east = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    expect(keepRight(east, 2).map((p) => p.y)).toEqual([2, 2]);
    expect(keepRight([...east].reverse(), 2).map((p) => p.y)).toEqual([-2, -2]);
  });

  it('goes around a corner in its lane, and survives a turn on the spot', () => {
    const corner = keepRight(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      2
    );
    expect(corner[1]!.x).toBeCloseTo(8);
    expect(corner[1]!.y).toBeCloseTo(2);
    const back = keepRight(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 0, y: 0 },
      ],
      2
    );
    for (const p of back) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
  });
});

describe('the generator', () => {
  it('is pinned: daily board #1', () => {
    const { seed, level } = dailyBoard(model, '2026-12-24');
    const instance = model.generate(seed, levelOf(model, level));
    expect(instance.places.map((place) => city().places[place]!.name.ko)).toMatchInlineSnapshot(`
      [
        "선릉역",
        "신논현역",
        "대치근린공원",
        "청담근린공원",
        "개포동역",
        "대청중학교",
        "서울수서경찰서",
        "현대고등학교",
        "양재역",
        "서울학동초등학교",
        "도곡1동 주민센터",
        "매봉역",
        "도산공원",
        "역삼중학교",
        "압구정중학교",
      ]
    `);
    expect(hash32(instance.matrix.join())).toMatchInlineSnapshot(`2003585190`);
  });

  for (const level of model.levels) {
    it(`makes boards worth playing: ${level.id} stops`, () => {
      let missed = 0;
      for (let k = 0; k < 40; k++) {
        const instance = model.generate(`worth/${k}`, level);
        expect(instance.stops).toBe(level.stops);
        expect(new Set(instance.places).size).toBe(level.stops + 1);
        expect(city().places[instance.places[0]!]!.station).toBe(true);
        const { nearest, looks } = waste(instance);
        if (nearest < 10 || looks < 3) missed++;
      }
      expect(missed).toBeLessThanOrEqual(1);
    });
  }
});

describe('the number', () => {
  it('is minutes and seconds', () => {
    expect(format(2480, 'ko')).toBe('41분 20초');
    expect(format(2480, 'en')).toBe('41\u00a0min 20\u00a0s');
    expect(format(45, 'ko')).toBe('45초');
    expect(format(120, 'ko')).toBe('2분');
  });

  it('is another one the other way round', () => {
    const instance = model.generate('other-way', levelOf(model, '14'));
    const order = tidy(instance, shortestLooking(instance));
    expect(loopLength(instance, [...order].reverse())).not.toBe(loopLength(instance, order));
  });
});

describe('the leg nearest to the finger', () => {
  it('is the one whose streets pass there', () => {
    const instance = model.generate('finger', levelOf(model, '8'));
    const order = [1, 2, 3, 4, 5, 6, 7, 8];
    for (let e = 0; e <= order.length; e++) {
      const drive = driveOf(instance, nodeAt(order, e), nodeAt(order, e + 1));
      const point = drive[Math.floor(drive.length / 2)]!;
      const found = nearestLeg(instance, order, point);
      // Two drives may share a street: the leg that is found passes through the point as well.
      const other = driveOf(instance, nodeAt(order, found), nodeAt(order, found + 1));
      expect(Math.min(...other.map((p) => Math.hypot(p.x - point.x, p.y - point.y)))).toBeLessThan(30);
    }
  });
});
