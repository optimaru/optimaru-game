// A VRPTW instance in memory, and the parsers that read one from the text of a file.
//
// Three layouts are read, and `parseInstance` tells them apart itself:
//
//   - VRPLIB as the XTW set is published: "KEY : value" headers, then NODE_COORD_SECTION, DEMAND_SECTION,
//     SERVICE_TIME_SECTION, TIME_WINDOW_SECTION and DEPOT_SECTION; no fleet size.
//   - VRPLIB as the public mirror of Solomon and Gehring & Homberger writes it: a VEHICLES header and one
//     SERVICE_TIME header for every customer in place of the section.
//   - The classic Solomon text layout: the name, "VEHICLE / NUMBER CAPACITY", then one row per node
//     (CUST NO., XCOORD., YCOORD., DEMAND, READY TIME, DUE DATE, SERVICE TIME) with the depot as number 0.
//
// An instance holds the file's numbers untouched (no scaling, no distances): what a distance is and how a
// result is ranked is the business of the rules (rules.ts). Node 0 is the depot and nodes 1..n are the
// customers, numbered as solution files number them.
//
// Every number is an integer within the limits below. Those limits are what makes the arithmetic of the whole
// data layer exact: within them no distance, load or time ever leaves the integers a double holds exactly.
import { identify } from './data/catalog.ts';
import type { SetId } from './data/catalog.ts';
import { LabError, clip } from './errors.ts';
import type { LabErrorCode, LabErrorData } from './errors.ts';

/** The most nodes (depot included) a file may hold. */
export const MAX_NODES = 100_001;
/** Coordinates lie in [-COORD_MAX, COORD_MAX]. */
export const COORD_MAX = 1_000_000;
/** Ready times, due times and service times lie in [0, TIME_MAX]. */
export const TIME_MAX = 100_000_000;
/** Demands lie in [0, DEMAND_MAX]. */
export const DEMAND_MAX = 1_000_000_000;
/** The capacity lies in [0, CAPACITY_MAX]. */
export const CAPACITY_MAX = 1_000_000_000_000_000;
/** A fleet size lies in [1, VEHICLES_MAX]. */
export const VEHICLES_MAX = 1_000_000;

export type InstanceFormat = 'vrplib' | 'solomon-text';

/** What a refused number was meant to be: `field` in the data of the codes number-bad, number-fraction and number-range. */
export type InstanceField =
  'node' | 'x' | 'y' | 'demand' | 'service' | 'ready' | 'due' | 'depot' | 'capacity' | 'vehicles';

/** The words of the English messages. */
const FIELD_WORDS: Readonly<Record<InstanceField, string>> = {
  node: 'node number',
  x: 'x coordinate',
  y: 'y coordinate',
  demand: 'demand',
  service: 'service time',
  ready: 'ready time',
  due: 'due time',
  depot: 'depot number',
  capacity: 'capacity',
  vehicles: 'fleet size',
};

export type InstanceWarningCode =
  | 'header-ignored' // a header the Lab does not know and did not use { key }
  | 'service-time-absent' // a VRPLIB file without any service time: 0 is used for every customer {}
  | 'demand-above-capacity' // no route can serve this customer { customer, demand, capacity, count }
  | 'catalog-name-mismatch'; // named like a published instance, but the data differ { name, set }

export interface InstanceWarning {
  code: InstanceWarningCode;
  /** The 1-based line it is about, or null. */
  line: number | null;
  data: LabErrorData;
}

export interface Instance {
  /** The published name when the data are a published instance's, else the file's own name (or the file name). */
  name: string;
  /**
   * The benchmark set, when the file's data equal a published instance's number for number (the catalogue holds
   * a fingerprint of each). Null for any other file, also one that only carries a published name.
   */
  set: SetId | null;
  format: InstanceFormat;
  /** The number of customers; there are n + 1 nodes. */
  n: number;
  /** Per node (index 0 is the depot), as written in the file. */
  x: readonly number[];
  y: readonly number[];
  demand: readonly number[];
  /** Earliest start of service; ready[0] is when the depot opens. */
  ready: readonly number[];
  /** Latest start of service; due[0] is when the depot closes. */
  due: readonly number[];
  service: readonly number[];
  capacity: number;
  /** The fleet size the file states, or null when it states none. */
  vehicles: number | null;
  /** due[0]: the time by which every route is back. */
  horizon: number;
  /** The file's COMMENT lines, if any. */
  comment: string;
  /** 16 hexadecimal digits over every number above; equal fingerprints mean equal data. */
  fingerprint: string;
  /** What was accepted but is worth telling the visitor. */
  warnings: InstanceWarning[];
}

export interface ParseInstanceOptions {
  /** The file's name, used when the text carries no name of its own. */
  fileName?: string;
}

// ---------------------------------------------------------------------------------------------------------
// Tokens

const INTEGER = /^[+-]?\d+$/;
const DECIMAL = /^[+-]?(?:\d+\.\d*|\.\d+)$/;

function fail(code: LabErrorCode, message: string, data: LabErrorData, line: number | null): never {
  throw new LabError(code, message, data, line);
}

/**
 * An integer field. "40", "+40" and "40.00" are 40; "40.5" is refused as a fraction, "4e1" and "forty" as no
 * number. Solomon's files appear with and without ".00" in the wild; a true fraction has no exact meaning under
 * the benchmark conventions, which are defined on integer data.
 */
function integer(token: string, field: InstanceField, line: number, min: number, max: number): number {
  const words = FIELD_WORDS[field];
  let digits = token;
  if (!INTEGER.test(token)) {
    const shown = clip(token);
    if (!DECIMAL.test(token)) {
      fail('number-bad', `${words}: "${shown}" is not a number`, { token: shown, field }, line);
    }
    const point = token.indexOf('.');
    if (/[1-9]/.test(token.slice(point + 1))) {
      fail('number-fraction', `${words}: "${shown}" is not a whole number`, { token: shown, field }, line);
    }
    digits = token.slice(0, point);
    if (!/\d/.test(digits)) digits += '0';
  }
  // Every range here ends below 2^53, so a number that a double would have to round is outside all of them, and
  // rounding cannot bring it back inside.
  const value = Number(digits);
  if (!(value >= min && value <= max)) {
    const shown = clip(token);
    fail('number-range', `${words}: ${shown} is outside ${min}..${max}`, { token: shown, field, min, max }, line);
  }
  return value === 0 ? 0 : value;
}

function splitLines(text: string): string[] {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return clean.split(/\r\n|\n|\r/);
}

function fields(line: string): string[] {
  const trimmed = line.trim();
  return trimmed === '' ? [] : trimmed.split(/\s+/);
}

// ---------------------------------------------------------------------------------------------------------
// What both parsers hand over

interface RawInstance {
  name: string;
  format: InstanceFormat;
  capacity: number;
  vehicles: number | null;
  comment: string;
  x: number[];
  y: number[];
  demand: number[];
  ready: number[];
  due: number[];
  service: number[];
  /** Per node: the line of its demand, service time and window (for error messages). */
  demandLine: number[];
  serviceLine: number[];
  windowLine: number[];
  warnings: InstanceWarning[];
}

/** A 64-bit fingerprint of the data, as two independent 32-bit streams of murmur-style mixing. */
export function fingerprintOf(data: {
  capacity: number;
  vehicles: number | null;
  x: readonly number[];
  y: readonly number[];
  demand: readonly number[];
  ready: readonly number[];
  due: readonly number[];
  service: readonly number[];
}): string {
  let a = 0x2f0b4a1d;
  let b = 0x9747b28c;
  const word = (k: number): void => {
    let ka = Math.imul(k, 0xcc9e2d51);
    ka = (ka << 15) | (ka >>> 17);
    a ^= Math.imul(ka, 0x1b873593);
    a = (a << 13) | (a >>> 19);
    a = (Math.imul(a, 5) + 0xe6546b64) | 0;
    let kb = Math.imul(k, 0x85ebca6b);
    kb = (kb << 13) | (kb >>> 19);
    b ^= Math.imul(kb, 0xc2b2ae35);
    b = (b << 17) | (b >>> 15);
    b = (Math.imul(b, 5) + 0x561ccd1b) | 0;
  };
  const add = (value: number): void => {
    word(value | 0);
    word(Math.floor(value / 4294967296) | 0);
  };
  const final = (h: number): string => {
    let v = h;
    v ^= v >>> 16;
    v = Math.imul(v, 0x85ebca6b);
    v ^= v >>> 13;
    v = Math.imul(v, 0xc2b2ae35);
    v ^= v >>> 16;
    return (v >>> 0).toString(16).padStart(8, '0');
  };
  const nodes = data.x.length;
  add(nodes);
  add(data.capacity);
  add(data.vehicles ?? -1);
  for (let i = 0; i < nodes; i++) {
    add(data.x[i]);
    add(data.y[i]);
    add(data.demand[i]);
    add(data.ready[i]);
    add(data.due[i]);
    add(data.service[i]);
  }
  return final(a) + final(b);
}

function finish(raw: RawInstance, options: ParseInstanceOptions): Instance {
  const nodes = raw.x.length;
  if (raw.demand[0] !== 0) {
    fail('depot-demand', `the depot has a demand of ${raw.demand[0]}`, { value: raw.demand[0] }, raw.demandLine[0]);
  }
  if (raw.service[0] !== 0) {
    fail(
      'depot-service',
      `the depot has a service time of ${raw.service[0]}`,
      { value: raw.service[0] },
      raw.serviceLine[0]
    );
  }
  for (let i = 0; i < nodes; i++) {
    if (raw.ready[i] > raw.due[i]) {
      const data = { node: i, ready: raw.ready[i], due: raw.due[i] };
      const who = i === 0 ? 'the depot' : `customer ${i}`;
      fail(
        'window-inverted',
        `the window of ${who} opens at ${data.ready} and closes at ${data.due}`,
        data,
        raw.windowLine[i]
      );
    }
  }
  const warnings = raw.warnings;
  let heavy = 0;
  let firstHeavy = 0;
  for (let i = 1; i < nodes; i++) {
    if (raw.demand[i] > raw.capacity) {
      if (heavy === 0) firstHeavy = i;
      heavy += 1;
    }
  }
  if (heavy > 0) {
    warnings.push({
      code: 'demand-above-capacity',
      line: raw.demandLine[firstHeavy],
      data: { customer: firstHeavy, demand: raw.demand[firstHeavy], capacity: raw.capacity, count: heavy },
    });
  }

  const fingerprint = fingerprintOf(raw);
  const fileStem = (options.fileName ?? '').replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '');
  let name = raw.name !== '' ? raw.name : fileStem;
  const known = identify(fingerprint, name);
  if (known.entry !== null) name = known.entry.name;
  if (known.nameOnly !== null) {
    warnings.push({
      code: 'catalog-name-mismatch',
      line: null,
      data: { name: known.nameOnly.name, set: known.nameOnly.set },
    });
  }
  return {
    name,
    set: known.entry === null ? null : known.entry.set,
    format: raw.format,
    n: nodes - 1,
    x: raw.x,
    y: raw.y,
    demand: raw.demand,
    ready: raw.ready,
    due: raw.due,
    service: raw.service,
    capacity: raw.capacity,
    vehicles: raw.vehicles,
    horizon: raw.due[0],
    comment: raw.comment,
    fingerprint,
    warnings,
  };
}

// ---------------------------------------------------------------------------------------------------------
// VRPLIB

// Here and below, the time to refuse a line grows with its length and no faster: neighbouring parts of a pattern
// never match the same characters, and the rest of a line is [\s\S]* (a dot stops at U+2028, and the search
// would start over).
const SECTION_LINE = /^([A-Z][A-Z0-9_]*_SECTION)\s*:?$/;
const HEADER_LINE = /^([A-Za-z][A-Za-z0-9_]*)\s*:([\s\S]*)$/;

/** The sections read, with the number of fields of a row (the node number included). */
const SECTION_FIELDS: Readonly<Record<string, number>> = {
  NODE_COORD_SECTION: 3,
  DEMAND_SECTION: 2,
  SERVICE_TIME_SECTION: 2,
  TIME_WINDOW_SECTION: 3,
};

/** Headers that are read, and headers that say nothing the Lab needs (no warning for those). */
const HEADERS_READ = new Set([
  'NAME',
  'COMMENT',
  'TYPE',
  'DIMENSION',
  'EDGE_WEIGHT_TYPE',
  'CAPACITY',
  'VEHICLES',
  'SERVICE_TIME',
]);
const HEADERS_HARMLESS = new Set(['NODE_COORD_TYPE', 'DISPLAY_DATA_TYPE']);

interface SectionRows {
  /** The line of the section's own name. */
  line: number;
  rows: { line: number; tokens: string[] }[];
}

function looksLikeVrplib(lines: readonly string[]): boolean {
  return lines.some((line) => {
    const text = line.trim();
    return SECTION_LINE.test(text.toUpperCase()) || /^(NAME|TYPE|DIMENSION|CAPACITY|EDGE_WEIGHT_TYPE)\s*:/i.test(text);
  });
}

function parseVrplib(lines: readonly string[]): RawInstance {
  const headers = new Map<string, { value: string; line: number }>();
  const comments: string[] = [];
  const sections = new Map<string, SectionRows>();
  const warnings: InstanceWarning[] = [];
  let current: SectionRows | null = null;
  let ended = false;

  for (let index = 0; index < lines.length; index++) {
    const line = index + 1;
    const text = lines[index].trim();
    if (text === '') continue;
    if (ended) {
      fail('line-unexpected', 'text after EOF', { text: clip(text) }, line);
    }
    const upper = text.toUpperCase();
    if (upper === 'EOF') {
      ended = true;
      continue;
    }
    const section = SECTION_LINE.exec(upper);
    if (section !== null) {
      const name = section[1];
      if (name !== 'DEPOT_SECTION' && !(name in SECTION_FIELDS)) {
        fail('section-unsupported', `${clip(name)} is not read by the Lab`, { section: clip(name) }, line);
      }
      if (sections.has(name)) {
        fail('section-duplicate', `${name} appears twice`, { section: name }, line);
      }
      current = { line, rows: [] };
      sections.set(name, current);
      continue;
    }
    if (current !== null) {
      current.rows.push({ line, tokens: fields(text) });
      continue;
    }
    const header = HEADER_LINE.exec(text);
    if (header === null) {
      fail('header-bad', `expected "KEY : value" or a section name, found "${clip(text)}"`, { text: clip(text) }, line);
    }
    const key = header[1].toUpperCase();
    const value = header[2].trim();
    if (key === 'COMMENT') {
      comments.push(value.replace(/^"([\s\S]*)"$/, '$1'));
    } else if (headers.has(key)) {
      fail('header-duplicate', `${clip(key)} is given twice`, { key: clip(key) }, line);
    } else {
      headers.set(key, { value, line });
      if (!HEADERS_READ.has(key) && !HEADERS_HARMLESS.has(key)) {
        warnings.push({ code: 'header-ignored', line, data: { key: clip(key) } });
      }
    }
  }

  const headerNumber = (key: string, field: InstanceField, min: number, max: number): number | null => {
    const header = headers.get(key);
    if (header === undefined) return null;
    if (!INTEGER.test(header.value) && !DECIMAL.test(header.value)) {
      const value = clip(header.value);
      fail('header-value', `${key}: "${value}" is not a number`, { key, value }, header.line);
    }
    return integer(header.value, field, header.line, min, max);
  };
  const type = headers.get('TYPE');
  if (type !== undefined && !/^C?VRPTW$/i.test(type.value)) {
    const value = clip(type.value);
    fail('type-unsupported', `TYPE is ${value}; the Lab reads VRPTW and CVRPTW`, { value }, type.line);
  }
  const edge = headers.get('EDGE_WEIGHT_TYPE');
  if (edge !== undefined && edge.value.toUpperCase() !== 'EUC_2D') {
    const value = clip(edge.value);
    fail('edge-weight-unsupported', `EDGE_WEIGHT_TYPE is ${value}; the Lab reads EUC_2D`, { value }, edge.line);
  }

  const dimensionHeader = headers.get('DIMENSION');
  if (dimensionHeader === undefined) {
    fail('header-missing', 'the DIMENSION header is missing', { key: 'DIMENSION' }, null);
  }
  if (!INTEGER.test(dimensionHeader.value)) {
    const value = clip(dimensionHeader.value);
    fail(
      'header-value',
      `DIMENSION: "${value}" is not a whole number`,
      { key: 'DIMENSION', value },
      dimensionHeader.line
    );
  }
  const nodes = Number(dimensionHeader.value);
  if (nodes > MAX_NODES) {
    fail(
      'too-large',
      `${nodes} nodes; the Lab reads up to ${MAX_NODES}`,
      { nodes, max: MAX_NODES },
      dimensionHeader.line
    );
  }
  if (nodes < 2) {
    fail(
      'header-value',
      `DIMENSION is ${dimensionHeader.value}; a depot and one customer are the least`,
      { key: 'DIMENSION', value: dimensionHeader.value },
      dimensionHeader.line
    );
  }
  const capacity = headerNumber('CAPACITY', 'capacity', 0, CAPACITY_MAX);
  if (capacity === null) {
    fail('header-missing', 'the CAPACITY header is missing', { key: 'CAPACITY' }, null);
  }
  const vehicles = headerNumber('VEHICLES', 'vehicles', 1, VEHICLES_MAX);
  const serviceOfAll = headerNumber('SERVICE_TIME', 'service', 0, TIME_MAX);

  /** Reads a section into columns indexed by node - 1; every node must be listed exactly once. */
  const columns = (name: string, ranges: readonly (readonly [InstanceField, number, number])[]) => {
    const section = sections.get(name);
    if (section === undefined) {
      fail('section-missing', `${name} is missing`, { section: name }, null);
    }
    const width = SECTION_FIELDS[name];
    const values = ranges.map(() => new Array<number>(nodes).fill(0));
    const lineOf = new Array<number>(nodes).fill(0);
    let found = 0;
    for (const row of section.rows) {
      if (row.tokens.length !== width) {
        fail(
          'row-fields',
          `${name}: expected ${width} fields (the node number and ${width - 1} values), found ${row.tokens.length}`,
          { section: name, expected: width, found: row.tokens.length },
          row.line
        );
      }
      const id = integer(row.tokens[0], 'node', row.line, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
      if (id < 1 || id > nodes) {
        fail('node-id', `${name}: node ${id} is outside 1..${nodes}`, { id, min: 1, max: nodes }, row.line);
      }
      if (lineOf[id - 1] !== 0) {
        fail('node-duplicate', `${name}: node ${id} is listed twice`, { id, section: name }, row.line);
      }
      lineOf[id - 1] = row.line;
      for (let c = 0; c < ranges.length; c++) {
        const [field, min, max] = ranges[c];
        values[c][id - 1] = integer(row.tokens[c + 1], field, row.line, min, max);
      }
      found += 1;
    }
    if (found !== nodes) {
      fail(
        'node-count',
        `${name} lists ${found} nodes; DIMENSION says ${nodes}`,
        { section: name, expected: nodes, found },
        section.line
      );
    }
    return { values, lineOf };
  };

  const coords = columns('NODE_COORD_SECTION', [
    ['x', -COORD_MAX, COORD_MAX],
    ['y', -COORD_MAX, COORD_MAX],
  ]);
  const demands = columns('DEMAND_SECTION', [['demand', 0, DEMAND_MAX]]);
  const windows = columns('TIME_WINDOW_SECTION', [
    ['ready', 0, TIME_MAX],
    ['due', 0, TIME_MAX],
  ]);

  let service: number[];
  let serviceLine: number[];
  const serviceSection = sections.get('SERVICE_TIME_SECTION');
  if (serviceSection !== undefined) {
    const serviceHeader = headers.get('SERVICE_TIME');
    if (serviceHeader !== undefined) {
      fail('service-conflict', 'both a SERVICE_TIME header and a SERVICE_TIME_SECTION', {}, serviceSection.line);
    }
    const read = columns('SERVICE_TIME_SECTION', [['service', 0, TIME_MAX]]);
    service = read.values[0];
    serviceLine = read.lineOf;
  } else {
    // One service time for every customer; the depot has none. A file that states no service time at all is
    // read as "no time", which a visitor should know: a lost section looks the same.
    service = new Array<number>(nodes).fill(serviceOfAll ?? 0);
    service[0] = 0;
    serviceLine = new Array<number>(nodes).fill(headers.get('SERVICE_TIME')?.line ?? 0);
    if (serviceOfAll === null) warnings.push({ code: 'service-time-absent', line: null, data: {} });
  }

  const depotSection = sections.get('DEPOT_SECTION');
  if (depotSection === undefined) {
    fail('section-missing', 'DEPOT_SECTION is missing', { section: 'DEPOT_SECTION' }, null);
  }
  const depots: { id: number; line: number }[] = [];
  let closed = false;
  for (const row of depotSection.rows) {
    for (const token of row.tokens) {
      if (closed) {
        fail('line-unexpected', 'text after the -1 that ends DEPOT_SECTION', { text: clip(token) }, row.line);
      }
      const id = integer(token, 'depot', row.line, -1, Number.MAX_SAFE_INTEGER);
      if (id === -1) closed = true;
      else depots.push({ id, line: row.line });
    }
  }
  if (depots.length !== 1) {
    fail(
      'depot-count',
      `DEPOT_SECTION lists ${depots.length} depots; the Lab reads instances with one`,
      { count: depots.length },
      depots.length > 1 ? depots[1].line : depotSection.line
    );
  }
  if (depots[0].id !== 1) {
    // Solution files number customers 1..n as "node - 1", which only means something with the depot first.
    fail(
      'depot-position',
      `the depot is node ${depots[0].id}; the Lab reads instances whose depot is node 1`,
      { depot: depots[0].id },
      depots[0].line
    );
  }

  return {
    name: headers.get('NAME')?.value ?? '',
    format: 'vrplib',
    capacity,
    vehicles,
    comment: comments.join('\n'),
    x: coords.values[0],
    y: coords.values[1],
    demand: demands.values[0],
    ready: windows.values[0],
    due: windows.values[1],
    service,
    demandLine: demands.lineOf,
    serviceLine,
    windowLine: windows.lineOf,
    warnings,
  };
}

// ---------------------------------------------------------------------------------------------------------
// The classic Solomon text layout

const CLASSIC_LABEL = /^(VEHICLE|NUMBER\s+CAPACITY|CUSTOMER|CUST\s*NO\b[\s\S]*)$/i;
const NUMBER_LIKE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

function looksLikeClassic(lines: readonly string[]): boolean {
  let vehicle = false;
  let customer = false;
  for (const line of lines) {
    const text = line.trim();
    if (/^VEHICLE$/i.test(text) || /^NUMBER\s+CAPACITY$/i.test(text)) vehicle = true;
    if (/^CUSTOMER$/i.test(text) || /^CUST\s*NO\b/i.test(text)) customer = true;
    if (vehicle && customer) return true;
  }
  return false;
}

function parseClassic(lines: readonly string[]): RawInstance {
  let name = '';
  let first = true;
  let fleet: { vehicles: number; capacity: number } | null = null;
  const rows: { line: number; id: number; values: number[] }[] = [];

  for (let index = 0; index < lines.length; index++) {
    const line = index + 1;
    const text = lines[index].trim();
    if (text === '') continue;
    const tokens = fields(text);
    const numeric = tokens.every((token) => NUMBER_LIKE.test(token));
    if (!numeric) {
      const label = CLASSIC_LABEL.test(text);
      if (first && !label) {
        name = text;
      } else if (!label || rows.length > 0) {
        fail(
          'line-unexpected',
          rows.length > 0
            ? `expected a row of 7 numbers, found "${clip(text)}"`
            : `expected VEHICLE, NUMBER CAPACITY, CUSTOMER or the column titles, found "${clip(text)}"`,
          { text: clip(text) },
          line
        );
      }
      first = false;
      continue;
    }
    first = false;
    if (fleet === null) {
      if (tokens.length !== 2) {
        fail(
          'row-fields',
          `expected the fleet size and the capacity (2 numbers), found ${tokens.length}`,
          { section: 'VEHICLE', expected: 2, found: tokens.length },
          line
        );
      }
      fleet = {
        vehicles: integer(tokens[0], 'vehicles', line, 1, VEHICLES_MAX),
        capacity: integer(tokens[1], 'capacity', line, 0, CAPACITY_MAX),
      };
      continue;
    }
    if (tokens.length !== 7) {
      fail(
        'row-fields',
        `expected 7 numbers (CUST NO., XCOORD., YCOORD., DEMAND, READY TIME, DUE DATE, SERVICE TIME), found ${tokens.length}`,
        { section: 'CUSTOMER', expected: 7, found: tokens.length },
        line
      );
    }
    if (rows.length >= MAX_NODES) {
      fail('too-large', `more than ${MAX_NODES} nodes`, { nodes: rows.length + 1, max: MAX_NODES }, line);
    }
    rows.push({
      line,
      id: integer(tokens[0], 'node', line, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
      values: [
        integer(tokens[1], 'x', line, -COORD_MAX, COORD_MAX),
        integer(tokens[2], 'y', line, -COORD_MAX, COORD_MAX),
        integer(tokens[3], 'demand', line, 0, DEMAND_MAX),
        integer(tokens[4], 'ready', line, 0, TIME_MAX),
        integer(tokens[5], 'due', line, 0, TIME_MAX),
        integer(tokens[6], 'service', line, 0, TIME_MAX),
      ],
    });
  }

  if (fleet === null) {
    fail('section-missing', 'the fleet size and capacity line is missing', { section: 'VEHICLE' }, null);
  }
  const nodes = rows.length;
  if (nodes < 2) {
    fail(
      'node-count',
      `${nodes} rows; a depot (number 0) and one customer are the least`,
      { section: 'CUSTOMER', expected: 2, found: nodes },
      null
    );
  }
  const columns = Array.from({ length: 6 }, () => new Array<number>(nodes).fill(0));
  const lineOf = new Array<number>(nodes).fill(0);
  for (const row of rows) {
    if (row.id < 0 || row.id >= nodes) {
      // With rows numbered from 1 there is no number 0: the depot must be the row numbered 0.
      const code = row.id === nodes && !rows.some((other) => other.id === 0) ? 'depot-position' : 'node-id';
      fail(
        code,
        code === 'depot-position'
          ? 'the rows are numbered from 1; the Lab reads files whose depot is number 0'
          : `customer number ${row.id} is outside 0..${nodes - 1}`,
        code === 'depot-position' ? { depot: 1 } : { id: row.id, min: 0, max: nodes - 1 },
        row.line
      );
    }
    if (lineOf[row.id] !== 0) {
      fail(
        'node-duplicate',
        `customer number ${row.id} is listed twice`,
        { id: row.id, section: 'CUSTOMER' },
        row.line
      );
    }
    lineOf[row.id] = row.line;
    for (let c = 0; c < 6; c++) columns[c][row.id] = row.values[c];
  }

  return {
    name,
    format: 'solomon-text',
    capacity: fleet.capacity,
    vehicles: fleet.vehicles,
    comment: '',
    x: columns[0],
    y: columns[1],
    demand: columns[2],
    ready: columns[3],
    due: columns[4],
    service: columns[5],
    demandLine: lineOf,
    serviceLine: lineOf,
    windowLine: lineOf,
    warnings: [],
  };
}

// ---------------------------------------------------------------------------------------------------------

/** The layout of a file's text, or null when it is neither. */
export function detectFormat(text: string): InstanceFormat | null {
  const lines = splitLines(text);
  if (looksLikeVrplib(lines)) return 'vrplib';
  if (looksLikeClassic(lines)) return 'solomon-text';
  return null;
}

/**
 * Reads an instance from the text of a file in any of the three layouts.
 * Throws a LabError that names the line and what was expected.
 */
export function parseInstance(text: string, options: ParseInstanceOptions = {}): Instance {
  const lines = splitLines(text);
  if (lines.every((line) => line.trim() === '')) {
    fail('empty', 'the file is empty', {}, null);
  }
  if (looksLikeVrplib(lines)) return finish(parseVrplib(lines), options);
  if (looksLikeClassic(lines)) return finish(parseClassic(lines), options);
  return fail(
    'unknown-format',
    'neither a VRPLIB file (KEY : value headers and _SECTION blocks) nor the classic Solomon text layout',
    {},
    null
  );
}
