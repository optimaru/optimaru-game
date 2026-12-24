// OSRM in WebAssembly answers what OSRM itself answers. native.json was written by the native build of the same release
// on the same roads (osrm/map.py): every drive between two places of the map, with and without the side of the road, and
// some of the ways.
import { describe, expect, it } from 'vitest';
import map from '@/games/gangnam-run/map.json';
import { checkOsrm } from '../../../osrm/build.mjs';
import osrm from '../../../public/osrm/osrm.json';
import native from './native.json';
import { readRoads } from './node';

const roads = await readRoads('gangnam');
const places = Int32Array.from(map.places.flatMap((place) => place.at));

describe('the committed OSRM module', () => {
  it('belongs to the sources in osrm/', () => {
    expect(checkOsrm()).toEqual([]);
    expect(native.osrm).toBe(osrm.osrm.version);
  });
});

describe('OSRM in WebAssembly', () => {
  it('gives the native times, to the last digit', () => {
    expect(places.length / 2).toBeGreaterThan(80);
    expect([...roads.table(places, true)]).toEqual(native.curb);
    expect([...roads.table(places, false)]).toEqual(native.unrestricted);
  });

  it('gives the native ways, point by point', () => {
    expect(native.routes.length).toBeGreaterThan(5);
    for (const [a, b, seconds, metres, line] of native.routes as [number, number, number, number, number[]][]) {
      const drive = roads.route(Int32Array.from([...map.places[a]!.at, ...map.places[b]!.at]), true);
      expect({ ...drive, line: [...drive!.line] }).toEqual({ seconds, metres, line });
    }
  });

  it('says what is wrong with a question', () => {
    expect(() => roads.table(Int32Array.of(127_030_000, 37_500_000), true)).toThrow('two places');
  });
});
