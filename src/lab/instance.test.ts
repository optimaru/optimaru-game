import { describe, expect, it } from 'vitest';
import { createRng } from '@/lib/rng';
import { LabError, isLabError } from './errors.ts';
import type { LabErrorCode, LabErrorData } from './errors.ts';
import {
  CAPACITY_MAX,
  COORD_MAX,
  DEMAND_MAX,
  MAX_NODES,
  TIME_MAX,
  VEHICLES_MAX,
  detectFormat,
  fingerprintOf,
  parseInstance,
} from './instance.ts';
import { randomSample, writeClassic, writeMirror, writeXtw } from './testing/samples.ts';

// One small instance of our own in the three layouts, written out by hand. Line numbers matter below.
const XTW = [
  'NAME : LAB-n5', //                                            1
  'COMMENT : "Written for the tests of optimaru play"',
  'TYPE : VRPTW',
  'DIMENSION : 5',
  'EDGE_WEIGHT_TYPE : EUC_2D', //                                5
  'CAPACITY : 20',
  'NODE_COORD_SECTION',
  '1    10   10   ',
  '2    13   14   ',
  '3    16   18   ', //                                         10
  '4    10   20   ',
  '5    11   11   ',
  'DEMAND_SECTION',
  '1    0    ',
  '2    7    ', //                                              15
  '3    8    ',
  '4    9    ',
  '5    3    ',
  'SERVICE_TIME_SECTION',
  '1    0    ', //                                              20
  '2    5    ',
  '3    5    ',
  '4    5    ',
  '5    5    ',
  'TIME_WINDOW_SECTION', //                                     25
  '1    0      100  ',
  '2    0      100  ',
  '3    12     40   ',
  '4    30     60   ',
  '5    0      9    ', //                                       30
  'DEPOT_SECTION',
  '1',
  '-1',
  'EOF', //                                                     34
  '',
].join('\n');

const MIRROR = [
  'NAME : LAB-n5', //                                            1
  'COMMENT : Written for the tests of optimaru play',
  'TYPE : CVRPTW',
  'DIMENSION : 5',
  'VEHICLES : 3', //                                             5
  'CAPACITY : 20',
  'SERVICE_TIME : 5',
  'EDGE_WEIGHT_TYPE : EUC_2D',
  'NODE_COORD_SECTION',
  '1\t10\t10',
  '2\t13\t14',
  '3\t16\t18',
  '4\t10\t20',
  '5\t11\t11',
  'DEMAND_SECTION',
  '1\t0',
  '2\t7',
  '3\t8',
  '4\t9',
  '5\t3',
  'TIME_WINDOW_SECTION',
  '1\t0\t100',
  '2\t0\t100',
  '3\t12\t40',
  '4\t30\t60',
  '5\t0\t9',
  'DEPOT_SECTION',
  '1',
  '-1',
  'EOF',
  '',
].join('\n');

const CLASSIC = [
  'LAB-n5', //                                                   1
  '',
  'VEHICLE',
  'NUMBER     CAPACITY',
  '   3           20', //                                        5
  '',
  'CUSTOMER',
  'CUST NO.  XCOORD.   YCOORD.    DEMAND   READY TIME  DUE DATE   SERVICE   TIME',
  '',
  '    0      10         10          0          0        100          0    ', // 10
  '    1      13         14          7          0        100          5    ',
  '    2      16         18          8         12         40          5    ',
  '    3      10         20          9         30         60          5    ',
  '    4      11         11          3          0          9          5    ', // 14
  '',
].join('\n');

const DATA = {
  n: 4,
  x: [10, 13, 16, 10, 11],
  y: [10, 14, 18, 20, 11],
  demand: [0, 7, 8, 9, 3],
  ready: [0, 0, 12, 30, 0],
  due: [100, 100, 40, 60, 9],
  service: [0, 5, 5, 5, 5],
  capacity: 20,
  horizon: 100,
};

/** The text with some lines (1-based) replaced, or removed (null). */
function edit(text: string, changes: Record<number, string | null>): string {
  return text
    .split('\n')
    .flatMap((line, index) => {
      const change = changes[index + 1];
      return change === undefined ? [line] : change === null ? [] : [change];
    })
    .join('\n');
}

const without = (text: string, from: number, to: number): string =>
  edit(text, Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [from + i, null])));

/** What a text is refused with; fails the test when it is accepted or when anything but a LabError is thrown. */
function refusal(text: string): { code: LabErrorCode; line: number | null; data: LabErrorData; message: string } {
  try {
    parseInstance(text);
  } catch (error) {
    if (!isLabError(error)) throw error;
    return { code: error.code, line: error.line, data: error.data, message: error.message };
  }
  throw new Error('the text was accepted');
}

describe('the three layouts', () => {
  it('reads VRPLIB as XTW is published', () => {
    const instance = parseInstance(XTW);
    expect(instance).toMatchObject({ ...DATA, name: 'LAB-n5', set: null, format: 'vrplib', vehicles: null });
    expect(instance.comment).toBe('Written for the tests of optimaru play');
    expect(instance.warnings).toEqual([]);
  });

  it('reads the dialect of the public mirror: a fleet and one service time for everybody', () => {
    const instance = parseInstance(MIRROR);
    expect(instance).toMatchObject({ ...DATA, name: 'LAB-n5', set: null, format: 'vrplib', vehicles: 3 });
    expect(instance.warnings).toEqual([]);
  });

  it('reads the classic Solomon text', () => {
    const instance = parseInstance(CLASSIC);
    expect(instance).toMatchObject({ ...DATA, name: 'LAB-n5', set: null, format: 'solomon-text', vehicles: 3 });
    expect(instance.warnings).toEqual([]);
  });

  it('gets the same data out of the same instance in either layout', () => {
    expect(parseInstance(MIRROR).fingerprint).toBe(parseInstance(CLASSIC).fingerprint);
    // The XTW layout states no fleet, which is part of the data.
    expect(parseInstance(XTW).fingerprint).not.toBe(parseInstance(CLASSIC).fingerprint);
    for (let k = 0; k < 20; k++) {
      const sample = randomSample(`layouts-${k}`, 30, { vehicles: 7 });
      const classic = parseInstance(writeClassic(sample));
      const mirror = parseInstance(writeMirror(sample));
      const xtw = parseInstance(writeXtw({ ...sample, vehicles: null }));
      const bare = { format: '', comment: '' };
      expect({ ...mirror, ...bare }).toEqual({ ...classic, ...bare });
      expect({ ...xtw, ...bare, fingerprint: '', vehicles: 7 }).toEqual({ ...classic, ...bare, fingerprint: '' });
    }
  });

  it('tells the layouts apart itself', () => {
    expect(detectFormat(XTW)).toBe('vrplib');
    expect(detectFormat(MIRROR)).toBe('vrplib');
    expect(detectFormat(CLASSIC)).toBe('solomon-text');
    expect(detectFormat('Route #1: 1 2 3\nCost 12\n')).toBeNull();
    expect(detectFormat('')).toBeNull();
  });
});

describe('what real files contain', () => {
  const texts = { XTW, MIRROR, CLASSIC };
  const reference = {
    XTW: parseInstance(XTW),
    MIRROR: parseInstance(MIRROR),
    CLASSIC: parseInstance(CLASSIC),
  };
  const variations: Record<string, (text: string) => string> = {
    'Windows line ends': (text) => text.replaceAll('\n', '\r\n'),
    'old Mac line ends': (text) => text.replaceAll('\n', '\r'),
    'mixed line ends': (text) => {
      let count = 0;
      return text.replaceAll('\n', () => (count++ % 2 === 0 ? '\r\n' : '\n'));
    },
    'a byte-order mark': (text) => `\ufeff${text}`,
    'trailing blanks and tabs': (text) => text.replaceAll('\n', ' \t \n'),
    'tabs for blanks and blanks for tabs': (text) =>
      text.replace(/^( *[\d-].*)$/gm, (row) =>
        row.includes('\t') ? row.replaceAll('\t', '    ') : row.trim().replace(/\s+/g, '\t')
      ),
    'leading blanks': (text) => text.replace(/^(?=.)/gm, '   '),
    'blank lines everywhere': (text) => text.replaceAll('\n', '\n\n'),
    'no line end after the last line': (text) => text.trimEnd(),
  };
  for (const [what, change] of Object.entries(variations)) {
    it(`reads ${what}`, () => {
      for (const key of ['XTW', 'MIRROR', 'CLASSIC'] as const) {
        expect(change(texts[key])).not.toBe(texts[key]);
        expect(parseInstance(change(texts[key]))).toEqual(reference[key]);
      }
    });
  }

  it('reads keywords in any case, with and without blanks around the colon', () => {
    const lower = XTW.replace(/^[A-Z_]+/gm, (word) => word.toLowerCase());
    expect(lower).toContain('node_coord_section');
    expect(parseInstance(lower)).toEqual(reference.XTW);
    expect(parseInstance(XTW.replaceAll(' : ', ': '))).toEqual(reference.XTW);
    expect(parseInstance(XTW.replaceAll(' : ', ':'))).toEqual(reference.XTW);
    expect(parseInstance(XTW.replaceAll(' : ', '\t:\t'))).toEqual(reference.XTW);
    expect(parseInstance(XTW.replaceAll('_SECTION', '_SECTION:'))).toEqual(reference.XTW);
    expect(parseInstance(CLASSIC.replace('VEHICLE', 'Vehicle').replace('CUSTOMER', 'customer'))).toEqual(
      reference.CLASSIC
    );
  });

  it('reads a file without EOF, and without the -1 that ends the depots', () => {
    expect(parseInstance(edit(XTW, { 34: null }))).toEqual(reference.XTW);
    expect(parseInstance(edit(XTW, { 33: null, 34: null }))).toEqual(reference.XTW);
    expect(parseInstance(edit(XTW, { 32: '1 -1', 33: null }))).toEqual(reference.XTW);
  });

  it('reads headers, sections and rows in any order', () => {
    const lines = XTW.split('\n');
    const block = (from: number, to: number): string[] => lines.slice(from - 1, to);
    const shuffled = [
      ...block(4, 6).reverse(),
      ...block(1, 3),
      ...block(31, 33),
      ...block(25, 25),
      ...block(26, 30).reverse(),
      ...block(13, 24),
      ...block(7, 7),
      ...block(8, 12).reverse(),
      'EOF',
    ].join('\n');
    expect(parseInstance(shuffled)).toEqual(reference.XTW);
    const classic = CLASSIC.split('\n');
    const rows = classic.slice(9, 14).reverse();
    expect(parseInstance([...classic.slice(0, 9), ...rows].join('\n'))).toEqual(reference.CLASSIC);
  });

  it('reads whole numbers written with a sign, with leading zeros or with zeros after the point', () => {
    expect(parseInstance(edit(XTW, { 6: 'CAPACITY : 20.0', 9: '2 +13 14.00', 15: '2 007', 22: '3 5.' }))).toEqual(
      reference.XTW
    );
    const decimals = CLASSIC.replace(/^( +\d+)((?: +\d+){6}) *$/gm, (_, id: string, rest: string) =>
      id.concat(rest.replace(/\d+/g, (digits) => `${digits}.00`))
    );
    expect(decimals).toContain('16.00');
    expect(parseInstance(decimals)).toEqual(reference.CLASSIC);
  });

  it('needs no TYPE and no EDGE_WEIGHT_TYPE', () => {
    expect(parseInstance(edit(XTW, { 3: null, 5: null }))).toEqual(reference.XTW);
    expect(parseInstance(edit(XTW, { 3: 'TYPE : cvrptw', 5: 'EDGE_WEIGHT_TYPE : euc_2d' }))).toEqual(reference.XTW);
  });

  it('takes the name from the file name when the text has none', () => {
    const named = (text: string, fileName?: string): string => parseInstance(text, { fileName }).name;
    expect(named(edit(XTW, { 1: null }), 'C:\\data\\my.first instance.vrp')).toBe('my.first instance');
    expect(named(edit(CLASSIC, { 1: null }), '/tmp/other.txt')).toBe('other');
    expect(named(edit(XTW, { 1: null }))).toBe('');
    expect(named(XTW, 'other.vrp')).toBe('LAB-n5');
  });
});

describe('what is worth a warning', () => {
  it('a customer nobody can serve', () => {
    const instance = parseInstance(edit(XTW, { 16: '3 21', 18: '5 99' }));
    expect(instance.warnings).toEqual([
      { code: 'demand-above-capacity', line: 16, data: { customer: 2, demand: 21, capacity: 20, count: 2 } },
    ]);
  });

  it('a header the Lab does not know', () => {
    const instance = parseInstance(edit(XTW, { 3: 'SALVAGE_VALUE : 12' }));
    expect(instance.warnings).toEqual([{ code: 'header-ignored', line: 3, data: { key: 'SALVAGE_VALUE' } }]);
    expect(parseInstance(edit(XTW, { 3: 'NODE_COORD_TYPE : TWOD_COORDS' })).warnings).toEqual([]);
  });

  it('no service time anywhere', () => {
    const instance = parseInstance(without(XTW, 19, 24));
    expect(instance.service).toEqual([0, 0, 0, 0, 0]);
    expect(instance.warnings).toEqual([{ code: 'service-time-absent', line: null, data: {} }]);
  });

  it('a published name on other data', () => {
    const instance = parseInstance(edit(CLASSIC, { 1: 'c101' }));
    expect(instance).toMatchObject({ name: 'c101', set: null });
    expect(instance.warnings).toEqual([
      { code: 'catalog-name-mismatch', line: null, data: { name: 'C101', set: 'solomon' } },
    ]);
  });
});

describe('what is refused, by code and line', () => {
  type Case = [what: string, text: string, code: LabErrorCode, line: number | null, data?: LabErrorData];
  const FRACTION = { token: '20.5', field: 'capacity' };
  const cases: Case[] = [
    ['nothing', '', 'empty', null],
    ['blank lines', '\ufeff \r\n\t\n', 'empty', null],
    ['a solution file', 'Route #1: 1 2\nCost 5\n', 'unknown-format', null],
    ['prose', 'Dear customer,\nyour vehicle is ready.\n', 'unknown-format', null],
    // Headers.
    ['a header without a colon', edit(XTW, { 6: 'CAPACITY 20' }), 'header-bad', 6, { text: 'CAPACITY 20' }],
    ['a header twice', edit(XTW, { 3: 'CAPACITY : 30' }), 'header-duplicate', 6, { key: 'CAPACITY' }],
    ['no DIMENSION', edit(XTW, { 4: null }), 'header-missing', null, { key: 'DIMENSION' }],
    ['no CAPACITY', edit(XTW, { 6: null }), 'header-missing', null, { key: 'CAPACITY' }],
    ['a DIMENSION in words', edit(XTW, { 4: 'DIMENSION : five' }), 'header-value', 4],
    ['a DIMENSION of 1', edit(XTW, { 4: 'DIMENSION : 1' }), 'header-value', 4, { key: 'DIMENSION', value: '1' }],
    ['a DIMENSION below 0', edit(XTW, { 4: 'DIMENSION : -5' }), 'header-value', 4],
    ['an empty CAPACITY', edit(XTW, { 6: 'CAPACITY :' }), 'header-value', 6, { key: 'CAPACITY', value: '' }],
    ['a CAPACITY in words', edit(XTW, { 6: 'CAPACITY : lots' }), 'header-value', 6],
    ['a fractional CAPACITY', edit(XTW, { 6: 'CAPACITY : 20.5' }), 'number-fraction', 6, FRACTION],
    ['a negative CAPACITY', edit(XTW, { 6: 'CAPACITY : -1' }), 'number-range', 6],
    ['no vehicle at all', edit(MIRROR, { 5: 'VEHICLES : 0' }), 'number-range', 5],
    ['a fractional service time', edit(MIRROR, { 7: 'SERVICE_TIME : 9.5' }), 'number-fraction', 7],
    ['another problem', edit(XTW, { 3: 'TYPE : CVRP' }), 'type-unsupported', 3, { value: 'CVRP' }],
    ['given distances', edit(XTW, { 5: 'EDGE_WEIGHT_TYPE : EXPLICIT' }), 'edge-weight-unsupported', 5],
    ['another rounding', edit(XTW, { 5: 'EDGE_WEIGHT_TYPE : CEIL_2D' }), 'edge-weight-unsupported', 5],
    // Sections.
    ['a section that changes the problem', edit(XTW, { 6: 'CAPACITY : 20\nPICKUP_SECTION' }), 'section-unsupported', 7],
    ['a section twice', edit(XTW, { 19: 'DEMAND_SECTION' }), 'section-duplicate', 19, { section: 'DEMAND_SECTION' }],
    ['no coordinates', without(XTW, 7, 12), 'section-missing', null, { section: 'NODE_COORD_SECTION' }],
    ['no demands', without(XTW, 13, 18), 'section-missing', null, { section: 'DEMAND_SECTION' }],
    ['no windows', without(XTW, 25, 30), 'section-missing', null, { section: 'TIME_WINDOW_SECTION' }],
    ['no depot section', without(XTW, 31, 33), 'section-missing', null, { section: 'DEPOT_SECTION' }],
    ['two kinds of service time', edit(XTW, { 3: 'SERVICE_TIME : 5' }), 'service-conflict', 19],
    ['a file cut off in a section', XTW.split('\n').slice(0, 27).join('\n'), 'node-count', 25],
    // The number of nodes.
    ['more rows than DIMENSION', edit(XTW, { 4: 'DIMENSION : 4' }), 'node-id', 12, { id: 5, min: 1, max: 4 }],
    [
      'fewer rows than DIMENSION',
      edit(XTW, { 4: 'DIMENSION : 6' }),
      'node-count',
      7,
      { section: 'NODE_COORD_SECTION', expected: 6, found: 5 },
    ],
    ['a row too few in one section', edit(XTW, { 16: null }), 'node-count', 13],
    ['more nodes than the Lab reads', edit(XTW, { 4: `DIMENSION : ${MAX_NODES + 1}` }), 'too-large', 4],
    // Rows.
    [
      'a row with a field too few',
      edit(XTW, { 9: '2 13' }),
      'row-fields',
      9,
      { section: 'NODE_COORD_SECTION', expected: 3, found: 2 },
    ],
    ['a row with a field too many', edit(XTW, { 15: '2 7 1' }), 'row-fields', 15],
    ['a word for a number', edit(XTW, { 9: '2 13 up' }), 'number-bad', 9, { token: 'up', field: 'y' }],
    ['a number with an exponent', edit(XTW, { 9: '2 13 1e1' }), 'number-bad', 9],
    ['a decimal comma', edit(XTW, { 9: '2 13 14,5' }), 'number-bad', 9],
    ['a fractional coordinate', edit(XTW, { 9: '2 13.5 14' }), 'number-fraction', 9, { token: '13.5', field: 'x' }],
    ['a negative demand', edit(XTW, { 15: '2 -7' }), 'number-range', 15],
    ['a negative ready time', edit(XTW, { 27: '2 -1 100' }), 'number-range', 27],
    ['node 0 in a file numbered from 1', edit(XTW, { 8: '0 10 10' }), 'node-id', 8, { id: 0, min: 1, max: 5 }],
    ['a node twice', edit(XTW, { 9: '3 13 14' }), 'node-duplicate', 10, { id: 3, section: 'NODE_COORD_SECTION' }],
    // The depot.
    ['two depots', edit(XTW, { 32: '1\n2' }), 'depot-count', 33, { count: 2 }],
    ['no depot', edit(XTW, { 32: null }), 'depot-count', 31, { count: 0 }],
    ['a depot that is not the first node', edit(XTW, { 32: '3' }), 'depot-position', 32, { depot: 3 }],
    ['a depot with a demand', edit(XTW, { 14: '1 4' }), 'depot-demand', 14, { value: 4 }],
    ['a depot with a service time', edit(XTW, { 20: '1 4' }), 'depot-service', 20, { value: 4 }],
    // Windows.
    [
      'a window that closes before it opens',
      edit(XTW, { 28: '3 40 12' }),
      'window-inverted',
      28,
      { node: 2, ready: 40, due: 12 },
    ],
    [
      'a depot that closes before it opens',
      edit(XTW, { 26: '1 9 3' }),
      'window-inverted',
      26,
      { node: 0, ready: 9, due: 3 },
    ],
    // What belongs to nothing.
    ['text after EOF', `${XTW}more\n`, 'line-unexpected', 35, { text: 'more' }],
    ['a second file behind the first', XTW + XTW, 'line-unexpected', 35],
    ['text after the last depot', edit(XTW, { 33: '-1\n2' }), 'line-unexpected', 34],
    // The classic text.
    [
      'classic: no fleet line',
      edit(CLASSIC, { 5: null }),
      'row-fields',
      9,
      { section: 'VEHICLE', expected: 2, found: 7 },
    ],
    ['classic: half a fleet line', edit(CLASSIC, { 5: '3' }), 'row-fields', 5],
    ['classic: no vehicle', edit(CLASSIC, { 5: '0 20' }), 'number-range', 5],
    ['classic: nothing after the titles', without(CLASSIC, 10, 14), 'node-count', null],
    [
      'classic: only a depot',
      without(CLASSIC, 11, 14),
      'node-count',
      null,
      { section: 'CUSTOMER', expected: 2, found: 1 },
    ],
    [
      'classic: titles only',
      edit(without(CLASSIC, 10, 14), { 5: null }),
      'section-missing',
      null,
      { section: 'VEHICLE' },
    ],
    ['classic: a short row', edit(CLASSIC, { 12: '2 16 18 8 12 40' }), 'row-fields', 12],
    ['classic: a long row', edit(CLASSIC, { 12: '2 16 18 8 12 40 5 1' }), 'row-fields', 12],
    ['classic: words among the rows', edit(CLASSIC, { 12: 'and so on' }), 'line-unexpected', 12, { text: 'and so on' }],
    ['classic: words before the rows', edit(CLASSIC, { 2: 'a remark' }), 'line-unexpected', 2],
    ['classic: a word in a row', edit(CLASSIC, { 12: '2 16 x 8 12 40 5' }), 'line-unexpected', 12],
    ['classic: a fraction', edit(CLASSIC, { 12: '2 16.25 18 8 12 40 5' }), 'number-fraction', 12],
    ['classic: a negative demand', edit(CLASSIC, { 12: '2 16 18 -8 12 40 5' }), 'number-range', 12],
    ['classic: a number skipped', edit(CLASSIC, { 14: '7 11 11 3 0 9 5' }), 'node-id', 14, { id: 7, min: 0, max: 4 }],
    ['classic: a number twice', edit(CLASSIC, { 12: '1 16 18 8 12 40 5' }), 'node-duplicate', 12],
    [
      'classic: rows numbered from 1',
      CLASSIC.replace(/^ {4}(\d)/gm, (_, id: string) => `    ${Number(id) + 1}`),
      'depot-position',
      14,
    ],
    ['classic: a depot with a demand', edit(CLASSIC, { 10: '0 10 10 2 0 100 0' }), 'depot-demand', 10],
    ['classic: a depot with a service time', edit(CLASSIC, { 10: '0 10 10 0 0 100 2' }), 'depot-service', 10],
    ['classic: an inverted window', edit(CLASSIC, { 12: '2 16 18 8 41 40 5' }), 'window-inverted', 12],
  ];
  for (const [what, text, code, line, data] of cases) {
    it(what, () => {
      const got = refusal(text);
      expect({ code: got.code, line: got.line }).toEqual({ code, line });
      if (data !== undefined) expect(got.data).toEqual(data);
      if (line !== null) expect(got.message).toMatch(new RegExp(`^line ${line}: `));
    });
  }

  it('is an Error with a name, for logs', () => {
    try {
      parseInstance('');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(LabError);
      expect(error).toBeInstanceOf(Error);
      expect(String(error)).toBe('LabError: the file is empty');
    }
  });
});

describe('the ranges', () => {
  const at = (changes: Record<number, string>): string => edit(XTW, changes);

  it('hold the largest values and refuse the next', () => {
    expect(parseInstance(at({ 9: `2 ${COORD_MAX} ${-COORD_MAX}` })).x[1]).toBe(COORD_MAX);
    expect(refusal(at({ 9: `2 ${COORD_MAX + 1} 0` })).code).toBe('number-range');
    expect(refusal(at({ 9: `2 0 ${-COORD_MAX - 1}` })).code).toBe('number-range');
    expect(parseInstance(at({ 26: `1 0 ${TIME_MAX}` })).horizon).toBe(TIME_MAX);
    expect(refusal(at({ 26: `1 0 ${TIME_MAX + 1}` })).code).toBe('number-range');
    expect(parseInstance(at({ 15: `2 ${DEMAND_MAX}` })).demand[1]).toBe(DEMAND_MAX);
    expect(refusal(at({ 15: `2 ${DEMAND_MAX + 1}` })).code).toBe('number-range');
    expect(parseInstance(at({ 6: `CAPACITY : ${CAPACITY_MAX}` })).capacity).toBe(CAPACITY_MAX);
    expect(refusal(at({ 6: `CAPACITY : ${CAPACITY_MAX}0` })).code).toBe('number-range');
    expect(parseInstance(edit(MIRROR, { 5: `VEHICLES : ${VEHICLES_MAX}` })).vehicles).toBe(VEHICLES_MAX);
    expect(refusal(edit(MIRROR, { 5: `VEHICLES : ${VEHICLES_MAX + 1}` })).code).toBe('number-range');
    expect(refusal(at({ 15: `2 ${'9'.repeat(400)}` })).code).toBe('number-range');
  });

  it('keep every sum a route can reach exact in a double', () => {
    const longestLeg = 10 * Math.ceil(Math.SQRT2 * 2 * COORD_MAX);
    expect(MAX_NODES * (10 * TIME_MAX + longestLeg) + 10 * TIME_MAX).toBeLessThan(Number.MAX_SAFE_INTEGER);
    expect(MAX_NODES * DEMAND_MAX).toBeLessThan(Number.MAX_SAFE_INTEGER);
    expect(CAPACITY_MAX).toBeLessThan(Number.MAX_SAFE_INTEGER);
    // A single distance fits the 32-bit matrix.
    expect(longestLeg).toBeLessThan(2 ** 31);
  });
});

describe('fingerprints', () => {
  const base = parseInstance(MIRROR);

  it('change with any single number', () => {
    const seen = new Set([base.fingerprint]);
    const add = (changed: Parameters<typeof fingerprintOf>[0]): void => {
      seen.add(fingerprintOf(changed));
    };
    add({ ...base, capacity: 21 });
    add({ ...base, vehicles: 4 });
    add({ ...base, vehicles: null });
    let changes = 3;
    for (const key of ['x', 'y', 'demand', 'ready', 'due', 'service'] as const) {
      for (let i = 0; i < base[key].length; i++) {
        const values = [...base[key]];
        values[i] += 1;
        add({ ...base, [key]: values });
        changes += 1;
      }
    }
    expect(seen.size).toBe(changes + 1);
  });

  it('do not change with the name, the comment or the layout, nor silently with the code', () => {
    expect(parseInstance(edit(MIRROR, { 1: 'NAME : other', 2: null })).fingerprint).toBe(base.fingerprint);
    // Pinned: catalog.json holds fingerprints of the published files. A change of the function needs a new
    // catalog.json (node src/lab/tools/build-catalog.mjs), and this value with it.
    expect(base.fingerprint).toBe('30ba2afe05c59a2d');
  });
});

describe('hostile files', () => {
  const size = 5_000_000;
  const garbage = (lineLength: number): string => {
    const rng = createRng(`garbage-${lineLength}`);
    const letters = 'abcdefghijklmnopqrstuvwxyz0123456789 :.,;-_#/\\\t"()[]{}';
    const lines: string[] = [];
    for (let made = 0; made < size; made += lineLength) {
      let piece = '';
      for (let i = 0; i < 64; i++) piece += letters[rng.int(0, letters.length - 1)];
      lines.push(piece.repeat(Math.ceil(lineLength / 64)).slice(0, lineLength));
    }
    return lines.join('\n');
  };
  const files: [what: string, make: () => string][] = [
    ['5 MB of random lines', () => garbage(80)],
    ['5 MB on one line', () => garbage(size)],
    ['5 MB of one word', () => 'x'.repeat(size)],
    ['5 MB of digits', () => '7'.repeat(size)],
    ['5 MB of blanks around a word', () => `${' '.repeat(size / 2)}x${' '.repeat(size / 2)}`],
    ['5 MB of digits as a coordinate', () => edit(XTW, { 9: `2 13 ${'7'.repeat(size)}` })],
    ['5 MB of letters as a coordinate', () => edit(XTW, { 9: `2 13 ${'x'.repeat(size)}` })],
    ['5 MB of blanks in a row', () => edit(XTW, { 9: `2 13${' '.repeat(size)}x` })],
    ['a 5 MB header', () => edit(XTW, { 3: `TYPE : ${'x'.repeat(size)}` })],
    ['a 5 MB keyword', () => edit(XTW, { 6: 'X'.repeat(size) })],
    ['a 5 MB section name', () => edit(XTW, { 6: `${'X'.repeat(size)}_SECTION` })],
    ['garbage behind a good start', () => `${XTW.split('\n').slice(0, 8).join('\n')}\n${garbage(80)}`],
    ['200,000 depots', () => edit(XTW, { 32: '1\n'.repeat(200_000) })],
    ['classic titles, then garbage', () => `${CLASSIC.split('\n').slice(0, 9).join('\n')}\n${garbage(80)}`],
    ['5 MB of zero bytes', () => '\0'.repeat(size)],
  ];
  for (const [what, make] of files) {
    it(`refuses ${what}, soon and briefly`, () => {
      const text = make();
      const started = performance.now();
      const got = refusal(text);
      expect(performance.now() - started).toBeLessThan(5000);
      expect(got.message.length).toBeLessThan(300);
      expect(JSON.stringify(got.data).length).toBeLessThan(300);
    });
  }

  it('reads 10,000 customers without trouble', () => {
    const sample = randomSample('large', 10_000);
    const text = writeXtw(sample);
    const started = performance.now();
    const instance = parseInstance(text);
    expect(performance.now() - started).toBeLessThan(3000);
    expect(instance.n).toBe(10_000);
    expect(instance.x[10_000]).toBe(sample.nodes[10_000].x);
  });
});
