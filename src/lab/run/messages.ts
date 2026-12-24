// What the sandbox posts to the page, and the check every message goes through.
//
// The page trusts nothing that comes out of the frame. A message counts only when it came from the frame's own
// window (runner.ts), names the token of the run in progress, and has exactly the shape read here. Whatever is
// read is copied into fresh plain values: numbers, short texts, and arrays of whole numbers.
import type { CodeLogLine, CodeProblemReport } from './types.ts';
import { HINTS } from './hints.ts';
import type { HintCode } from './hints.ts';
import { LIMITS } from './limits.ts';

/** Routes as they travel: for every route its length, then its customers. 32-bit integers, nothing else fits. */
export type PackedRoutes = Int32Array;

export interface News {
  type: 'news';
  run: string;
  /** The latest report since the last message, if there was one. */
  report: { data: PackedRoutes; elapsedMs: number } | null;
  /** Reports so far. */
  reports: number;
  lines: CodeLogLine[];
}

export interface End {
  type: 'end';
  run: string;
  status: 'finished' | 'time-limit' | 'stopped' | 'error';
  data: PackedRoutes | null;
  elapsedMs: number;
  reports: number;
  error: CodeProblemReport | null;
}

export type FromSandbox =
  /** The frame's script runs. */
  | { type: 'frame' }
  /** The supervisor runs. */
  | { type: 'supervisor' }
  /** The supervisor could not be started. */
  | { type: 'broken'; message: string }
  /** A language can take a program, or cannot. */
  | { type: 'prepared' }
  | { type: 'unprepared'; message: string }
  /** The clock of a run has started. */
  | { type: 'running'; run: string }
  /** The supervisor's sign of life, once a second during a run. */
  | { type: 'alive'; run: string }
  | News
  | End;

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null;

const isDuration = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value < 1e9;

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  return value.length <= max ? value : `${value.slice(0, max)}...`;
}

function readLine(value: unknown): CodeLogLine | null {
  if (!isObject(value)) return null;
  const { level } = value;
  const line = text(value.text, LIMITS.logLineChars + 3);
  if (line === null || (level !== 'log' && level !== 'warn' && level !== 'error')) return null;
  return value.cut === true ? { level, text: line, cut: true } : { level, text: line };
}

function readError(value: unknown): CodeProblemReport | null {
  if (!isObject(value)) return null;
  const message = text(value.message, 2_100);
  if (message === null || message === '') return null;
  const error: CodeProblemReport = { message };
  if (isCount(value.line) && value.line > 0) {
    error.line = value.line;
    if (isCount(value.column) && value.column > 0) error.column = value.column;
  }
  if (typeof value.hint === 'string' && Object.hasOwn(HINTS, value.hint)) error.hint = HINTS[value.hint as HintCode];
  return error;
}

/** A message of the sandbox, copied into plain values, or null when it is not one. Never throws. */
export function readMessage(value: unknown): FromSandbox | null {
  if (!isObject(value)) return null;
  switch (value.type) {
    case 'frame':
    case 'supervisor':
    case 'prepared':
      return { type: value.type };
    case 'broken':
    case 'unprepared':
      return { type: value.type, message: text(value.message, 400) || 'no reason given' };
  }
  const { run } = value;
  if (typeof run !== 'string') return null;
  if (value.type === 'running' || value.type === 'alive') return { type: value.type, run };
  if (value.type === 'news') {
    const { report, reports, lines } = value;
    if (!isCount(reports) || !Array.isArray(lines) || lines.length > LIMITS.logLines + 1) return null;
    const read = lines.map(readLine);
    if (read.includes(null)) return null;
    if (report === null) return { type: 'news', run, report, reports, lines: read as CodeLogLine[] };
    if (!isObject(report) || !(report.data instanceof Int32Array) || !isDuration(report.elapsedMs)) return null;
    const { data, elapsedMs } = report;
    return { type: 'news', run, report: { data, elapsedMs }, reports, lines: read as CodeLogLine[] };
  }
  if (value.type === 'end') {
    const { status, data, elapsedMs, reports } = value;
    if (status !== 'finished' && status !== 'time-limit' && status !== 'stopped' && status !== 'error') return null;
    if (!(data === null || data instanceof Int32Array) || (status === 'finished') !== (data !== null)) return null;
    if (!isDuration(elapsedMs) || !isCount(reports)) return null;
    const error = readError(value.error);
    if ((status === 'error') !== (error !== null)) return null;
    return { type: 'end', run, status, data, elapsedMs, reports, error };
  }
  return null;
}

/** Routes packed for the way into the sandbox, or null when they are no lists of whole numbers or more than `max`. */
export function packRoutes(routes: unknown, max: number): PackedRoutes | null {
  if (!Array.isArray(routes)) return null;
  const cells: number[] = [];
  for (const route of routes as unknown[]) {
    if (!Array.isArray(route) || cells.length + 1 + route.length > max) return null;
    cells.push(route.length);
    for (const customer of route as unknown[]) {
      if (typeof customer !== 'number' || customer !== (customer | 0)) return null;
      cells.push(customer);
    }
  }
  return Int32Array.from(cells);
}

/** Packed routes as plain arrays, or null when the lengths do not add up or there are more than `max` numbers. */
export function unpackRoutes(data: PackedRoutes, max: number): number[][] | null {
  if (data.length > max) return null;
  const routes: number[][] = [];
  let at = 0;
  while (at < data.length) {
    const from = at + 1;
    const length = data[at];
    if (length < 0 || from + length > data.length) return null;
    routes.push(Array.from(data.subarray(from, from + length)));
    at = from + length;
  }
  return routes;
}
