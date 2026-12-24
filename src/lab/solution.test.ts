import { describe, expect, it } from 'vitest';
import { createRng } from '@/lib/rng';
import { isLabError } from './errors.ts';
import type { LabErrorCode, LabErrorData } from './errors.ts';
import { tenthsRules, xtwRules } from './rules.ts';
import { formatSolution, parseSolution } from './solution.ts';

const FILE = 'Route #1: 17 56 47 26\nRoute #2: 18 4 13\nRoute #3: 5\nCost 14427\n';
const ROUTES = [[17, 56, 47, 26], [18, 4, 13], [5]];

function refusal(text: string): { code: LabErrorCode; line: number | null; data: LabErrorData; message: string } {
  try {
    parseSolution(text);
  } catch (error) {
    if (!isLabError(error)) throw error;
    return { code: error.code, line: error.line, data: error.data, message: error.message };
  }
  throw new Error('the text was accepted');
}

describe('reading a solution file', () => {
  it('reads the layout of the published files', () => {
    expect(parseSolution(FILE)).toEqual({ routes: ROUTES, labels: [1, 2, 3], cost: '14427', costLine: 4 });
  });

  it('reads what other programs write', () => {
    const same = { routes: ROUTES, cost: '14427' };
    const variations = [
      FILE.replaceAll('\n', '\r\n'),
      FILE.replaceAll('\n', '\r'),
      `\ufeff${FILE}`,
      FILE.trimEnd(),
      FILE.replaceAll(' ', '\t'),
      FILE.replaceAll('\n', '  \t\n'),
      FILE.replaceAll('\n', '\n\n'),
      FILE.replaceAll(/^/gm, '  '),
      FILE.replaceAll('Route #', 'Route '),
      FILE.replaceAll('Route #', 'ROUTE#'),
      FILE.replaceAll('Route #', 'route # '),
      FILE.replaceAll(':', ' :'),
      FILE.replaceAll(': ', ':'),
      FILE.replace('Cost 14427', 'Cost: 14427'),
      FILE.replace('Cost 14427', 'cost :14427'),
      FILE.replace('Cost 14427', 'COST\t14427'),
      `# made by a solver\n// seed 7\n${FILE}# the end\n`,
      `Cost 14427\n${FILE.replace('Cost 14427\n', '')}`,
    ];
    for (const text of variations) expect(parseSolution(text)).toMatchObject(same);
  });

  it('keeps the routes in the order of the file, with their numbers as labels', () => {
    expect(parseSolution('Route #7: 1 2\nRoute #2: 3\nRoute #0: 4\n')).toEqual({
      routes: [[1, 2], [3], [4]],
      labels: [7, 2, 0],
      cost: null,
      costLine: null,
    });
  });

  it('keeps an empty route as one, for the checker to ignore', () => {
    expect(parseSolution('Route #1:\nRoute #2: 3\nRoute #3:   \nCost 12\n').routes).toEqual([[], [3], []]);
  });

  it('takes the numbers as they are: whether they are customers is for the checker', () => {
    expect(parseSolution('Route #1: 0 3 3 007 999999 0\n').routes).toEqual([[0, 3, 3, 7, 999999, 0]]);
  });

  it('keeps the cost as written', () => {
    expect(parseSolution('Route #1: 1\nCost 827.3\n').cost).toBe('827.3');
    expect(parseSolution('Route #1: 1\nCost: 827.30\n').cost).toBe('827.30');
  });
});

describe('what a solution file is refused for', () => {
  const cases: [what: string, text: string, code: LabErrorCode, line: number | null, data?: LabErrorData][] = [
    ['nothing', '', 'solution-empty', null],
    ['only a cost', 'Cost 5\n', 'solution-empty', null],
    ['only comments', '# Route #1: 1 2\n', 'solution-empty', null],
    ['a name for a customer', 'Route #1: 1 two 3\n', 'customer-bad', 1, { token: 'two' }],
    ['commas between customers', 'Route #1: 1, 2, 3\n', 'customer-bad', 1, { token: '1,' }],
    ['a negative customer', 'Route #1: 1\nRoute #2: -4\n', 'customer-bad', 2, { token: '-4' }],
    ['a fractional customer', 'Route #1: 1 2.0\n', 'customer-bad', 1, { token: '2.0' }],
    ['a customer no double can hold', `Route #1: ${'9'.repeat(17)}\n`, 'customer-bad', 1],
    ['a cost on the line of a route', 'Route #1: 1 2 Cost 5\n', 'customer-bad', 1, { token: 'Cost' }],
    ['a route number twice', 'Route #1: 1\nRoute #2: 2\nRoute #1: 3\n', 'route-duplicate', 3, { number: 1 }],
    ['two solutions in one file', FILE + FILE, 'route-duplicate', 5, { number: 1 }],
    ['two costs', `${FILE}Cost 14427\n`, 'cost-duplicate', 5],
    ['a cost in words', 'Route #1: 1\nCost unknown\n', 'cost-bad', 2, { token: 'unknown' }],
    ['a cost without a value', 'Route #1: 1\nCost\n', 'cost-bad', 2, { token: '' }],
    ['a cost with separators', 'Route #1: 1\nCost 14,427\n', 'cost-bad', 2, { token: '14,427' }],
    ['a cost with an exponent', 'Route #1: 1\nCost 1.4e4\n', 'cost-bad', 2],
    ['a route without a number', 'Route: 1 2\n', 'line-unexpected', 1, { text: 'Route: 1 2' }],
    ['a route without a colon', 'Route #1 1 2\n', 'line-unexpected', 1],
    ['another line', `${FILE}Time 12.5\n`, 'line-unexpected', 5, { text: 'Time 12.5' }],
    ['an instance file', 'NAME : C101\nTYPE : CVRPTW\n', 'line-unexpected', 1],
  ];
  for (const [what, text, code, line, data] of cases) {
    it(what, () => {
      const got = refusal(text);
      expect({ code: got.code, line: got.line }).toEqual({ code, line });
      if (data !== undefined) expect(got.data).toEqual(data);
    });
  }

  it('is refused soon and briefly, however large the file', () => {
    const size = 5_000_000;
    const files = [
      'x'.repeat(size),
      '7'.repeat(size),
      `Route #1: ${'7'.repeat(size)}`,
      `Route #${'7'.repeat(size)}`,
      `Route #1: 1\nCost ${'7'.repeat(size)}x`,
      `Route #1: 1${' '.repeat(size)}x`,
      `Route${' '.repeat(size)}x`,
      `Cost${' '.repeat(size)}x`,
      'one line of prose\n'.repeat(size / 20),
      '\0'.repeat(size),
    ];
    for (const text of files) {
      const started = performance.now();
      const got = refusal(text);
      expect(performance.now() - started).toBeLessThan(5000);
      expect(got.message.length + JSON.stringify(got.data).length).toBeLessThan(400);
    }
  });
});

describe('writing a solution file', () => {
  it('writes the layout of the published files, byte for byte', () => {
    expect(formatSolution(ROUTES, xtwRules, 14427)).toBe(FILE);
    expect(formatSolution([[2, 1], [3]], tenthsRules, 8273)).toBe('Route #1: 2 1\nRoute #2: 3\nCost 827.3\n');
    expect(formatSolution([[1]], tenthsRules, 10680)).toBe('Route #1: 1\nCost 1068.0\n');
  });

  it('leaves empty routes out and numbers the others from 1', () => {
    expect(formatSolution([[], [4, 2], [], [1], []], xtwRules, 9)).toBe('Route #1: 4 2\nRoute #2: 1\nCost 9\n');
    expect(formatSolution([[]], xtwRules, 0)).toBe('Cost 0\n');
  });

  it('writes what it reads back as the same routes and cost', () => {
    const rng = createRng('solution-round-trip');
    for (let k = 0; k < 50; k++) {
      const customers = rng.shuffle(Array.from({ length: rng.int(1, 200) }, (_, i) => i + 1));
      const routes: number[][] = [];
      while (customers.length > 0) routes.push(customers.splice(0, rng.int(1, 12)));
      for (const rules of [xtwRules, tenthsRules]) {
        const distance = rng.int(0, 5_000_000);
        const read = parseSolution(formatSolution(routes, rules, distance));
        expect(read.routes).toEqual(routes);
        expect(read.labels).toEqual(routes.map((_, i) => i + 1));
        expect(rules.parseDistance(read.cost ?? '')).toBe(distance);
      }
    }
  });
});
