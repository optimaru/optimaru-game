// The page reads a message of the sandbox only when it has exactly the shape the page knows. Everything here is what
// a program could make the sandbox say if it took it over.
import { describe, expect, it } from 'vitest';
import { createRng } from '@/lib/rng';
import { HINTS } from './hints.ts';
import { LIMITS } from './limits.ts';
import { packRoutes, readMessage, unpackRoutes } from './messages.ts';

const run = 'a token';
const news = { type: 'news', run, report: null, reports: 0, lines: [] };
const end = { type: 'end', run, status: 'finished', data: Int32Array.of(1, 1), elapsedMs: 5, reports: 0, error: null };
const failed = { ...end, status: 'error', data: null, error: { message: 'Error: no' } };

describe('messages of the sandbox', () => {
  it('reads the ones it knows, and nothing that comes along with them', () => {
    const extra = { more: 1, run };
    expect(readMessage({ type: 'frame', ...extra })).toEqual({ type: 'frame' });
    expect(readMessage({ type: 'supervisor', ...extra })).toEqual({ type: 'supervisor' });
    expect(readMessage({ type: 'prepared', language: 'python' })).toEqual({ type: 'prepared' });
    expect(readMessage({ type: 'broken', message: 'why' })).toEqual({ type: 'broken', message: 'why' });
    expect(readMessage({ type: 'unprepared', message: 7 })).toEqual({ type: 'unprepared', message: 'no reason given' });
    expect(readMessage({ type: 'running', run, more: 1 })).toEqual({ type: 'running', run });
    expect(readMessage({ type: 'alive', run })).toEqual({ type: 'alive', run });
    expect(readMessage({ ...end, more: 1 })).toEqual(end);
  });

  it('reads reports and lines', () => {
    const data = Int32Array.of(2, 1, 2);
    const lines = [
      { level: 'log', text: 'a', more: 1 },
      { level: 'warn', text: 'the last', cut: true },
      { level: 'error', text: '', cut: 'yes' },
    ];
    expect(readMessage({ ...news, report: { data, elapsedMs: 12.5, more: 1 }, reports: 3, lines })).toEqual({
      ...news,
      report: { data, elapsedMs: 12.5 },
      reports: 3,
      lines: [
        { level: 'log', text: 'a' },
        { level: 'warn', text: 'the last', cut: true },
        { level: 'error', text: '' },
      ],
    });
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a number', 7],
    ['a text', 'news'],
    ['a list', [news]],
    ['no type', { run }],
    ['an unknown type', { ...news, type: 'newest' }],
    ['no token', { ...news, run: undefined }],
    ['a token that is no text', { type: 'running', run: 7 }],
    ['a count below zero', { ...news, reports: -1 }],
    ['a count that is no whole number', { ...news, reports: 0.5 }],
    ['a count that is no number', { ...news, reports: '1' }],
    ['lines that are no list', { ...news, lines: { length: 1, 0: { level: 'log', text: '' } } }],
    ['more lines than there can be', { ...news, lines: Array(LIMITS.logLines + 2).fill({ level: 'log', text: '' }) }],
    ['a line that is a text', { ...news, lines: ['a'] }],
    ['a line of an unknown level', { ...news, lines: [{ level: 'html', text: '<b>' }] }],
    ['a line without a text', { ...news, lines: [{ level: 'log', text: null }] }],
    ['a report in a plain list', { ...news, report: { data: [1, 1], elapsedMs: 1 } }],
    ['a report of other numbers', { ...news, report: { data: Float64Array.of(1, 1), elapsedMs: 1 } }],
    ['a report without a time', { ...news, report: { data: Int32Array.of(1, 1) } }],
    ['a report before the beginning', { ...news, report: { data: Int32Array.of(1, 1), elapsedMs: -1 } }],
    ['no word on the report', { ...news, report: undefined }],
    ['an unknown end', { ...end, status: 'won' }],
    ['an end without an answer', { ...end, data: null }],
    ['a stop with an answer', { ...end, status: 'stopped' }],
    ['a time that is no number', { ...end, elapsedMs: NaN }],
    ['a time without end', { ...end, elapsedMs: Infinity }],
    ['an error without a word', { ...failed, error: null }],
    ['an error with an empty message', { ...failed, error: { message: '' } }],
    ['an error that finished', { ...end, error: { message: 'no' } }],
  ])('refuses %s', (_, message) => expect(readMessage(message)).toBeNull());

  it('cuts texts that are too long', () => {
    const text = 'x'.repeat(1_000_000);
    const read = readMessage({ ...news, lines: [{ level: 'log', text }] });
    expect(read).toMatchObject({ type: 'news' });
    expect(JSON.stringify(read).length).toBeLessThan(LIMITS.logLineChars + 200);
    expect(JSON.stringify(readMessage({ ...failed, error: { message: text } })).length).toBeLessThan(2_400);
    expect(JSON.stringify(readMessage({ type: 'broken', message: text })).length).toBeLessThan(600);
  });

  it('takes a hint by its code only, and a place only when it is one', () => {
    const error = (more: Record<string, unknown>): unknown => {
      const read = readMessage({ ...failed, error: { message: 'Error: no', ...more } });
      return read?.type === 'end' ? read.error : read;
    };
    expect(error({ line: 3, column: 7, hint: 'no-solve' })).toEqual({
      message: 'Error: no',
      line: 3,
      column: 7,
      hint: HINTS['no-solve'],
    });
    for (const hint of ['toString', '__proto__', 'constructor', '', { en: '<b>', ko: '<b>' }, 1, null]) {
      expect(error({ hint })).toEqual({ message: 'Error: no' });
    }
    for (const line of [0, -1, 1.5, NaN, '3', null])
      expect(error({ line, column: 1 })).toEqual({ message: 'Error: no' });
    expect(error({ line: 3, column: 0 })).toEqual({ message: 'Error: no', line: 3 });
  });

  it('never throws, whatever it gets', () => {
    const rng = createRng('messages');
    const leaves = [
      null,
      undefined,
      0,
      -1,
      1.5,
      NaN,
      '',
      'log',
      'error',
      'finished',
      true,
      Int32Array.of(1, 1),
      [],
      {},
    ];
    const fields = ['type', 'run', 'report', 'reports', 'lines', 'status', 'data', 'elapsedMs', 'error', 'message'];
    const types = ['news', 'end', 'running', 'alive', 'broken', 'frame'];
    const any = (depth: number): unknown => {
      if (depth === 0 || rng.next() < 0.4) return rng.pick(leaves);
      if (rng.next() < 0.3) return Array.from({ length: rng.int(0, 3) }, () => any(depth - 1));
      return Object.fromEntries(fields.filter(() => rng.next() < 0.6).map((field) => [field, any(depth - 1)]));
    };
    for (let k = 0; k < 5_000; k++) {
      const message = { ...(any(3) as object), type: rng.pick(types), run: rng.pick([run, run, 7]) };
      const read = readMessage(message);
      if (read !== null) expect(read.type).toBe(message.type);
    }
  });
});

describe('routes on their way', () => {
  const max = 100;

  it('come out as they went in', () => {
    for (const routes of [[], [[]], [[1, 2, 3]], [[1], [], [2, 3]], [[-1, 0, 2 ** 31 - 1, -(2 ** 31)]]]) {
      expect(unpackRoutes(packRoutes(routes, max) as Int32Array, max)).toEqual(routes);
    }
  });

  it.each([
    ['nothing', undefined],
    ['a text', '1 2 3'],
    ['a list of numbers', [1, 2]],
    ['a customer that is a text', [['1']]],
    ['a customer that is no whole number', [[1.5]]],
    ['a customer that is no number', [[NaN]]],
    ['a customer beyond 32 bits', [[2 ** 31]]],
    ['a hole', [Array(3)]],
    ['too many', Array.from({ length: 60 }, () => [1])],
  ])('are not packed from %s', (_, routes) => expect(packRoutes(routes, max)).toBeNull());

  it('are not read when the lengths do not add up, or when there are too many', () => {
    for (const cells of [[1], [3, 1, 2], [-1], [1, 1, 5]]) expect(unpackRoutes(Int32Array.from(cells), max)).toBeNull();
    expect(unpackRoutes(new Int32Array(max), max)).toHaveLength(max);
    expect(unpackRoutes(new Int32Array(max + 1), max)).toBeNull();
  });
});
