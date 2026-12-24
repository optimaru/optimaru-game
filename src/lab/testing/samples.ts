// Instances for the Lab's tests, written by us: no published benchmark file is part of this repository.
//
// The writers lay a sample out as each of the three kinds of file the parsers read, column padding and all. The
// parser tests also hold literal texts, so the parsers are not only tested against these writers.
import { createRng } from '@/lib/rng';

export interface SampleNode {
  x: number;
  y: number;
  demand: number;
  ready: number;
  due: number;
  service: number;
}

export interface Sample {
  name: string;
  capacity: number;
  vehicles: number | null;
  /** Node 0 is the depot. */
  nodes: SampleNode[];
}

/** Left-aligned in a column, with a blank after it however long the value is. */
const pad = (value: number | string, width: number): string => `${String(value).padEnd(width - 1)} `;
const right = (value: number | string, width: number): string => String(value).padStart(width);

/** VRPLIB as the XTW set is published: padded columns with trailing spaces, a service time section, no fleet. */
export function writeXtw(sample: Sample): string {
  const rows = (cells: (node: SampleNode) => (number | string)[]): string[] =>
    sample.nodes.map(
      (node, i) =>
        `${pad(i + 1, 5)}${cells(node)
          .map((cell) => pad(cell, 5))
          .join('')}`
    );
  return [
    `NAME : ${sample.name}`,
    'COMMENT : "Written for the tests of optimaru play"',
    'TYPE : VRPTW',
    `DIMENSION : ${sample.nodes.length}`,
    'EDGE_WEIGHT_TYPE : EUC_2D',
    `CAPACITY : ${sample.capacity}`,
    'NODE_COORD_SECTION',
    ...rows((node) => [node.x, node.y]),
    'DEMAND_SECTION',
    ...rows((node) => [node.demand]),
    'SERVICE_TIME_SECTION',
    ...rows((node) => [node.service]),
    'TIME_WINDOW_SECTION',
    ...rows((node) => [node.ready, node.due]),
    'DEPOT_SECTION',
    '1',
    '-1',
    'EOF',
    '',
  ].join('\n');
}

/** VRPLIB as the public mirror writes Solomon and Gehring & Homberger: a fleet, one service time for everybody. */
export function writeMirror(sample: Sample): string {
  const service = sample.nodes[1].service;
  if (sample.nodes.slice(1).some((node) => node.service !== service)) {
    throw new Error('the mirror dialect holds one service time for every customer');
  }
  const rows = (cells: (node: SampleNode) => number[]): string[] =>
    sample.nodes.map((node, i) => `${i + 1}\t${cells(node).join('\t')}`);
  return [
    `NAME : ${sample.name}`,
    'COMMENT : Written for the tests of optimaru play',
    'TYPE : CVRPTW',
    `DIMENSION : ${sample.nodes.length}`,
    ...(sample.vehicles === null ? [] : [`VEHICLES : ${sample.vehicles}`]),
    `CAPACITY : ${sample.capacity}`,
    `SERVICE_TIME : ${service}`,
    'EDGE_WEIGHT_TYPE : EUC_2D',
    'NODE_COORD_SECTION',
    ...rows((node) => [node.x, node.y]),
    'DEMAND_SECTION',
    ...rows((node) => [node.demand]),
    'TIME_WINDOW_SECTION',
    ...rows((node) => [node.ready, node.due]),
    'DEPOT_SECTION',
    '1',
    '-1',
    'EOF',
    '',
  ].join('\n');
}

/** The classic Solomon text layout. */
export function writeClassic(sample: Sample, eol = '\r\n'): string {
  return [
    sample.name,
    '',
    'VEHICLE',
    'NUMBER     CAPACITY',
    `${right(sample.vehicles ?? 25, 4)}${right(sample.capacity, 13)}`,
    '',
    'CUSTOMER',
    'CUST NO.  XCOORD.   YCOORD.    DEMAND   READY TIME  DUE DATE   SERVICE   TIME',
    ' ',
    ...sample.nodes.map((node, i) =>
      [i, node.x, node.y, node.demand, node.ready, node.due, node.service].map((cell) => right(cell, 9)).join(' ')
    ),
    '',
  ].join(eol);
}

/**
 * A random instance on which every customer can be served by a route of their own under both conventions, as in
 * the published sets: windows overlap the time a vehicle can be there and still get back.
 */
export function randomSample(seed: string, customers: number, options: { vehicles?: number | null } = {}): Sample {
  const rng = createRng(`lab-sample/${seed}`);
  const size = 100;
  const horizon = 1000;
  const service = rng.int(1, 20);
  const depot = { x: rng.int(0, size), y: rng.int(0, size) };
  const nodes: SampleNode[] = [{ ...depot, demand: 0, ready: 0, due: horizon, service: 0 }];
  for (let i = 0; i < customers; i++) {
    const x = rng.int(0, size);
    const y = rng.int(0, size);
    // Rounded up, so it covers the travel time of either convention.
    const away = Math.ceil(Math.hypot(x - depot.x, y - depot.y)) + 1;
    const last = horizon - away - service;
    const ready = rng.chance(0.25) ? 0 : rng.int(0, last);
    const due = Math.min(horizon, Math.max(away, ready + rng.int(10, 200)));
    nodes.push({ x, y, demand: rng.int(1, 40), ready, due, service });
  }
  return { name: `LAB-${seed}`, capacity: 200, vehicles: options.vehicles ?? null, nodes };
}
