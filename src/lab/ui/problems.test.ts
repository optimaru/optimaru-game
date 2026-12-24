import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LabError, check, parseInstance, parseSolution, tenthsRules, xtwRules } from '@/lab';
import type { InstanceField, InstanceWarningCode, LabErrorCode, LabErrorData, Violation } from '@/lab';
import { EngineError } from '@/lib/engine/types';
import { randomSample, writeClassic, writeXtw } from '../testing/samples.ts';
import {
  NotLoaded,
  describeCode,
  describeError,
  describeViolation,
  describeWarning,
  violationTitles,
} from './problems';

/** Data for every code, as the comments of errors.ts list them. */
const DATA: Record<LabErrorCode, LabErrorData> = {
  empty: {},
  'unknown-format': {},
  'header-bad': { text: 'hello' },
  'header-missing': { key: 'CAPACITY' },
  'header-duplicate': { key: 'CAPACITY' },
  'header-value': { key: 'CAPACITY', value: 'many' },
  'type-unsupported': { value: 'TSP' },
  'edge-weight-unsupported': { value: 'GEO' },
  'section-unsupported': { section: 'PICKUP_SECTION' },
  'section-missing': { section: 'DEMAND_SECTION' },
  'section-duplicate': { section: 'DEMAND_SECTION' },
  'service-conflict': {},
  'row-fields': { section: 'CUSTOMER', expected: 7, found: 6 },
  'number-bad': { token: 'forty', field: 'demand' },
  'number-fraction': { token: '40.5', field: 'x' },
  'number-range': { token: '-4', field: 'due', min: 0, max: 100_000_000 },
  'node-id': { id: 104, min: 1, max: 101 },
  'node-duplicate': { id: 12, section: 'DEMAND_SECTION' },
  'node-count': { section: 'DEMAND_SECTION', expected: 101, found: 100 },
  'depot-count': { count: 2 },
  'depot-position': { depot: 7 },
  'depot-demand': { value: 5 },
  'depot-service': { value: 5 },
  'window-inverted': { node: 3, ready: 20, due: 10 },
  'too-large': { nodes: 200_000, max: 100_001 },
  'line-unexpected': { text: 'hello' },
  'solution-empty': {},
  'route-duplicate': { number: 3 },
  'customer-bad': { token: 'x' },
  'cost-duplicate': {},
  'cost-bad': { token: 'cheap' },
  'matrix-size': { nodes: 6001, max: 5001 },
  'engine-range': { what: 'cost', value: 2_000_000_000, max: 1_000_000_000 },
  'engine-fleet': { routes: 30, vehicles: 25 },
  'engine-visit': { customer: 12 },
  'instance-unavailable': { name: 'R101', set: 'solomon', reason: 'HTTP 500' },
};

const HANGUL = /[가-힣]/;

/** A sentence that is fit to be shown: whole, ended, without a hole where a value should be. */
function expectSentence(text: string, lang: 'en' | 'ko'): void {
  expect(text).toMatch(/[.)]$/);
  expect(text).not.toMatch(/undefined|null|NaN|\[object|\(\)|“”| {2}|!/);
  // Korean particles that depend on the word before them are written around, never "을(를)".
  expect(text).not.toMatch(/을\(를\)|이\(가\)|은\(는\)|와\(과\)/);
  if (lang === 'ko') expect(text).toMatch(HANGUL);
  else expect(text).not.toMatch(HANGUL);
}

describe('what went wrong, in words', () => {
  const codes = Object.keys(DATA) as LabErrorCode[];

  it('knows every code of the data layer', () => {
    // The union itself cannot be listed at run time: read it from its source.
    const source = readFileSync(new URL('../errors.ts', import.meta.url), 'utf8');
    const union = source.slice(source.indexOf('LabErrorCode ='), source.indexOf('LabErrorData'));
    const listed = [...union.matchAll(/^ {2}\| '([a-z-]+)'/gm)].map((match) => match[1]);
    expect([...codes].sort()).toEqual(listed.sort());
  });

  it.each(codes)('%s', (code) => {
    for (const lang of ['en', 'ko'] as const) {
      const text = describeCode(code, DATA[code], lang);
      expectSentence(text, lang);
      // What the data say is in the sentence.
      for (const [key, value] of Object.entries(DATA[code])) {
        if (['field', 'what', 'set', 'reason'].includes(key)) continue;
        expect(text).toContain(typeof value === 'number' ? value.toLocaleString('en') : value);
      }
    }
  });

  it('names every field of an instance', () => {
    const fields: InstanceField[] = [
      'node',
      'x',
      'y',
      'demand',
      'service',
      'ready',
      'due',
      'depot',
      'capacity',
      'vehicles',
    ];
    for (const lang of ['en', 'ko'] as const) {
      const texts = fields.map((field) => describeCode('number-bad', { token: '?', field }, lang));
      expect(new Set(texts).size).toBe(fields.length);
    }
  });

  it('names the line', () => {
    const wrong = (read: () => unknown): string => {
      try {
        read();
      } catch (error) {
        return describeError(error, 'en');
      }
      return '';
    };
    expect(wrong(() => parseSolution('Route #1: 1 2\nRoute #2: 3 x\n'))).toBe('Line 2: “x” is not a customer number.');
    expect(describeError(new LabError('cost-bad', '', { token: 'x' }, 1204), 'ko')).toBe(
      '1,204번째 줄: Cost 줄의 “x” 부분이 숫자가 아닙니다.'
    );
  });

  it('an XTW file that is not here is asked for, not blamed on the connection', () => {
    const text = describeCode('instance-unavailable', { name: 'XTW-n101', set: 'xtw', reason: '' }, 'en');
    expect(text).toContain('CVRPLIB');
    expect(text).not.toContain('connection');
  });

  it('an engine that is not there, one that refuses, and the unexpected', () => {
    for (const lang of ['en', 'ko'] as const) {
      expectSentence(describeError(new EngineError('no', 'unavailable'), lang), lang);
      expect(describeError(new EngineError('capacity must be ...', 'refused'), lang)).toContain('capacity must be');
      expect(describeError(new TypeError('x is not a function'), lang)).toContain('x is not a function');
      // Every browser has its own words for a part that did not arrive, and none of them helps.
      const lost = describeError(new NotLoaded(new TypeError('Importing a module script failed.')), lang);
      expectSentence(lost, lang);
      expect(lost).not.toContain('script');
      expectSentence(describeError(undefined, lang), lang);
    }
  });
});

describe('what was accepted, in words', () => {
  const warnings: Record<InstanceWarningCode, LabErrorData> = {
    'header-ignored': { key: 'AUTHOR' },
    'service-time-absent': {},
    'demand-above-capacity': { customer: 4, demand: 300, capacity: 200, count: 1 },
    'catalog-name-mismatch': { name: 'R101', set: 'solomon' },
  };
  it.each(Object.entries(warnings))('%s', (code, data) => {
    for (const lang of ['en', 'ko'] as const) {
      expectSentence(describeWarning({ code: code as InstanceWarningCode, line: null, data }, lang), lang);
    }
  });

  it('counts the customers nobody can serve', () => {
    const data = { customer: 4, demand: 300, capacity: 200, count: 3 };
    expect(describeWarning({ code: 'demand-above-capacity', line: null, data }, 'en')).toContain('2 more');
  });
});

describe('broken rules, in words', () => {
  const samples: { [Code in Violation['code']]: Extract<Violation, { code: Code }> } = {
    'customer-missing': { code: 'customer-missing', customer: 12 },
    'customer-repeated': { code: 'customer-repeated', customer: 12, times: 2, routes: [2, 4] },
    'customer-out-of-range': { code: 'customer-out-of-range', route: 2, position: 0, value: 140 },
    'capacity-exceeded': { code: 'capacity-exceeded', route: 2, load: 210, capacity: 200, excess: 10 },
    'late-start': {
      code: 'late-start',
      route: 2,
      position: 3,
      customer: 12,
      start: 10_352,
      due: 10_000,
      late: 352,
    },
    'late-return': { code: 'late-return', route: 2, end: 12_500, due: 12_300, late: 200 },
    'fleet-exceeded': { code: 'fleet-exceeded', routes: 26, limit: 25, excess: 1 },
  };

  it.each(Object.values(samples))('$code', (violation) => {
    for (const lang of ['en', 'ko'] as const) {
      const context = { lang, rules: tenthsRules, customers: 100 };
      const { text } = describeViolation(violation, context);
      expectSentence(text, lang);
      expect(violationTitles[violation.code][lang]).toBeTruthy();
      if ('route' in violation) expect(text).toContain(lang === 'en' ? 'Route 3' : '3번 경로');
      if ('customer' in violation) expect(text).toContain('12');
    }
  });

  it('writes amounts in the units of the set, and routes by the numbers of the file', () => {
    const tenths = describeViolation(samples['late-start'], { lang: 'en', rules: tenthsRules, customers: 100 });
    expect(tenths).toEqual({
      text: 'Route 3 is 35.2 late at customer 12: service would start at 1,035.2, and the window closes at 1,000.0.',
      route: 2,
      customer: 12,
    });
    const file = { lang: 'en', rules: xtwRules, customers: 100, labels: [10, 20, 30, 40, 50] } as const;
    expect(describeViolation(samples['late-start'], file).text).toMatch(/^Route 30 is 352 late/);
    expect(describeViolation(samples['customer-repeated'], file).text).toContain('routes 30, 50');
  });

  it('describes whatever the checker finds', () => {
    const instance = parseInstance(writeClassic(randomSample('problems', 20, { vehicles: 2 })));
    const all = Array.from({ length: 20 }, (_, i) => i + 1);
    const result = check(instance, tenthsRules, [all, [0, 3, 3, 44], [5]]);
    const codes = new Set(result.violations.map(({ code }) => code));
    expect([...codes].sort()).toEqual([
      'capacity-exceeded',
      'customer-out-of-range',
      'customer-repeated',
      'fleet-exceeded',
      'late-return',
      'late-start',
    ]);
    for (const violation of result.violations) {
      const { text } = describeViolation(violation, { lang: 'ko', rules: tenthsRules, customers: 20 });
      expectSentence(text, 'ko');
    }
  });

  it('describes a file named like a published instance', () => {
    const instance = parseInstance(writeXtw({ ...randomSample('named', 5), name: 'XTW-n101' }));
    expect(instance.warnings.map(({ code }) => code)).toEqual(['catalog-name-mismatch']);
    expect(describeWarning(instance.warnings[0]!, 'en')).toContain('XTW-n101 of the XTW set');
  });
});
