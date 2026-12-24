// Files are whatever a visitor drops, so a line may hold anything. However it is made, it is read or refused in a
// time that grows with its length and no faster, and what is refused is refused with a LabError.
import { describe, expect, it } from 'vitest';
import { isLabError } from './errors.ts';
import { detectFormat, parseInstance } from './instance.ts';
import { tenthsRules, xtwRules } from './rules.ts';
import { parseSolution } from './solution.ts';

/** LINE SEPARATOR: a blank to \s and trim(), no line break to our parsers, and a character a dot does not match. */
const LS = '\u2028';
const blanks = (n: number): string => ' '.repeat(n);
const ones = (n: number): string => '1'.repeat(n);
const vrplib = (line: string): string => `NAME : a\n${line}\nNODE_COORD_SECTION\n1 0 0\n`;
const classic = (line: string): string => `a\nVEHICLE\nNUMBER CAPACITY\n${line}\nCUSTOMER\nCUST NO.\n`;
const solution = (line: string): string => `Route #1: 1\n${line}\n`;

/** Each makes a text around one line of about n characters. */
const texts: Record<string, { read: (text: string) => unknown; make: (n: number) => string }> = {
  'blanks before a cost': { read: parseSolution, make: (n) => solution(`Cost${blanks(n)}x${LS}y`) },
  'digits of a cost': { read: parseSolution, make: (n) => solution(`Cost ${ones(n)}x`) },
  'blanks around a route number': {
    read: parseSolution,
    make: (n) => solution(`Route${blanks(n)}2${blanks(n)}:${blanks(n)}x${LS}y`),
  },
  'blanks after a route sign': { read: parseSolution, make: (n) => solution(`Route #${blanks(n)}x`) },
  'digits of a route number': { read: parseSolution, make: (n) => solution(`Route ${ones(n)}x`) },
  'digits of a customer': { read: parseSolution, make: (n) => solution(`Route #2: ${ones(n)}`) },
  'blanks before a header value': { read: parseInstance, make: (n) => vrplib(`CAPACITY :${blanks(n)}x${LS}y`) },
  'blanks in place of a colon': { read: parseInstance, make: (n) => vrplib(`CAPACITY${blanks(n)}x`) },
  'quotes in a comment': { read: parseInstance, make: (n) => vrplib(`COMMENT : "${'"'.repeat(n)}x`) },
  'a section name without an end': { read: parseInstance, make: (n) => vrplib(`${'A_SECTION'.repeat(n / 9)}x`) },
  'blanks after a section name': { read: parseInstance, make: (n) => vrplib(`DEMAND_SECTION${blanks(n)}x`) },
  'digits of a header': { read: parseInstance, make: (n) => vrplib(`DIMENSION : ${ones(n)}x`) },
  'digits of a row': { read: parseInstance, make: (n) => classic(`${ones(n)}.${ones(n)}x 200`) },
  'blanks in a label': { read: parseInstance, make: (n) => classic(`NUMBER${blanks(n)}x`) },
  'blanks in the column titles': { read: parseInstance, make: (n) => classic(`CUST${blanks(n)}NOx${LS}y`) },
  'blanks after a keyword': { read: detectFormat, make: (n) => `NAME${blanks(n)}x` },
  'digits of a distance': { read: (text) => tenthsRules.parseDistance(text), make: (n) => `${ones(n)}x` },
};

/** Milliseconds; the best of a few tries, so that other work on this machine does not count. */
function quickest(read: (text: string) => unknown, text: string): number {
  let best = Infinity;
  for (let k = 0; k < 3 && best > 100; k++) {
    const started = performance.now();
    try {
      read(text);
    } catch (error) {
      if (!isLabError(error)) throw error;
      expect(error.message.length).toBeLessThan(300);
    }
    best = Math.min(best, performance.now() - started);
  }
  return best;
}

describe('a very long line', () => {
  it.each(Object.keys(texts))('%s: refused or read at once', (name) => {
    const { read, make } = texts[name];
    // The short one first: a cubic pattern fails here within seconds, and would not come back from the long one.
    expect(quickest(read, make(2_000))).toBeLessThan(1000);
    expect(quickest(read, make(200_000))).toBeLessThan(1000);
  });
});

describe('what no file should hold', () => {
  const junk: Record<string, string> = {
    'binary data': String.fromCharCode(...Array.from({ length: 4000 }, (_, i) => (i * 7919) % 256)),
    'only line breaks': '\r\n'.repeat(100_000),
    'only NUL characters': '\0'.repeat(10_000),
    'a web page': '<!doctype html><html><body><h1>404</h1></body></html>',
    'half a surrogate pair': '\ud83d',
    json: '{"name": "C101", "__proto__": {"x": 1}}',
  };

  it.each(Object.keys(junk))('%s is refused by both parsers with a LabError', (name) => {
    for (const read of [parseInstance, parseSolution]) {
      let refusal: unknown = null;
      try {
        read(junk[name]);
      } catch (error) {
        refusal = error;
      }
      expect(isLabError(refusal)).toBe(true);
    }
  });

  it('names of an object’s own machinery are names like any other', () => {
    for (const name of ['__proto__', 'constructor', 'toString']) {
      const text = `NAME : ${name}\nDIMENSION : 2\nCAPACITY : 5\n${name} : 1\nNODE_COORD_SECTION\n1 0 0\n2 3 4\nDEMAND_SECTION\n1 0\n2 1\nTIME_WINDOW_SECTION\n1 0 100\n2 0 100\nDEPOT_SECTION\n1\n-1\nEOF\n`;
      const read = (): unknown => parseInstance(text);
      if (name === '__proto__') {
        // A header key starts with a letter.
        expect(read).toThrow(/expected "KEY : value"/);
        continue;
      }
      expect(parseInstance(text)).toMatchObject({ name, set: null, n: 1 });
      expect(() => parseInstance(`${text.replace('DEMAND_SECTION', `${name}_SECTION`)}`)).toThrow(
        /not read by the Lab/
      );
    }
    expect(xtwRules.parseDistance('__proto__')).toBeNull();
  });
});
