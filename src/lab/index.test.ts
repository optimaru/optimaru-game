// The page is built from docs/lab-data.md alone, so the guide must name everything there is, and what the page
// imports must run in a window, in a worker and under Node alike.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as lab from './index.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = (file: string): string => readFileSync(path.join(here, file), 'utf8');
const guide = readFileSync(path.join(here, '../../docs/lab-data.md'), 'utf8');

/** The row of a guide table that starts with `code` (the instance and the solution parser share one code). */
function rowOf(code: string): string {
  const rows = guide.split('\n').filter((line) => line.startsWith(`| \`${code}\` |`));
  if (rows.length === 0) throw new Error(`docs/lab-data.md has no row for \`${code}\``);
  return rows.join('\n');
}

describe('docs/lab-data.md', () => {
  it('names every export, values and types', () => {
    const named = (name: string): boolean => new RegExp(`\`${name}\\b`).test(guide);
    const reference = guide.slice(guide.indexOf('\n## Reference\n'));
    const values = Object.keys(lab);
    const types = Array.from(source('index.ts').matchAll(/export type \{([^}]*)\}/g)).flatMap((match) =>
      match[1]
        .split(',')
        .map((name) => name.trim())
        .filter((name) => name !== '')
    );
    expect(values.length).toBeGreaterThan(50);
    expect(types.length).toBeGreaterThan(30);
    expect([...values, ...types].filter((name) => !named(name))).toEqual([]);
    expect([...values, ...types].filter((name) => !new RegExp(`\`${name}\\b`).test(reference))).toEqual([]);
  });

  it('has a row for every refusal, with its data', () => {
    const union = /export type LabErrorCode =([\s\S]*?);/.exec(source('errors.ts'))?.[1] ?? '';
    const codes = Array.from(union.matchAll(/^\s*\| '([a-z-]+)';? *(?:\/\/ (.*))?$/gm));
    // The last one carries the semicolon, which the expression above cut off together with its comment.
    expect(codes.length).toBeGreaterThan(35);
    for (const [, code, comment = ''] of codes) {
      const row = rowOf(code);
      const data = /\{([^}]*)\}/.exec(comment)?.[1] ?? '';
      for (const key of data.split(',').map((part) => part.split(':')[0].trim())) {
        if (key !== '') expect(`${code}: ${row}`).toContain(`\`${key}\``);
      }
    }
  });

  it('has a row for every warning and every violation, with its data', () => {
    const warnings = /export type InstanceWarningCode =([\s\S]*?);/.exec(source('instance.ts'))?.[1] ?? '';
    const codes = Array.from(warnings.matchAll(/'([a-z-]+)'(?:.*\{([^}]*)\})?/g));
    expect(codes.length).toBe(4);
    for (const [, code, data = ''] of codes) {
      for (const key of data.split(',').map((part) => part.trim())) {
        if (key !== '') expect(rowOf(code)).toContain(`\`${key}\``);
      }
    }
    const violations = /export type Violation =([\s\S]*?)\nexport type ViolationCode/.exec(source('check.ts'))?.[1];
    const shapes = Array.from((violations ?? '').matchAll(/\{\s*code: '([a-z-]+)';([^}]*)\}/g));
    expect(shapes.length).toBe(7);
    for (const [, code, data] of shapes) {
      for (const [, key] of data.matchAll(/(\w+): /g)) expect(rowOf(code)).toContain(`\`${key}\``);
    }
  });

  it('names files that exist', () => {
    const named = new Set(Array.from(guide.matchAll(/`((?:src|scripts|docs)\/[\w./-]+\.\w+)`/g), (match) => match[1]));
    expect(named.size).toBeGreaterThan(5);
    // The code runner's guide is written with the runner.
    named.delete('docs/lab-code-runner.md');
    expect([...named].filter((file) => !existsSync(path.join(here, '../..', file)))).toEqual([]);
  });
});

describe('the modules the page imports', () => {
  const files = new Set<string>();
  const outside = new Set<string>();
  const visit = (file: string): void => {
    if (files.has(file)) return;
    files.add(file);
    const text = readFileSync(file, 'utf8');
    for (const [, kind, target] of text.matchAll(/^(import|export) (?:[^;]*? from )?'([^']+)'/gm)) {
      const typeOnly = new RegExp(`^${kind} type [^;]*'${target.replace(/[.*+?^$()|[\]\\]/g, '\\$&')}'`, 'm').test(
        text
      );
      if (target.startsWith('.')) visit(path.resolve(path.dirname(file), target));
      else if (!typeOnly) outside.add(target);
    }
  };
  visit(path.join(here, 'index.ts'));
  const modules = [...files].filter((file) => file.endsWith('.ts'));

  it('are the data layer and nothing else', () => {
    expect(modules.map((file) => path.relative(here, file)).sort()).toEqual([
      'baseline.ts',
      'check.ts',
      'data/bks.ts',
      'data/catalog.ts',
      'data/snapshot.ts',
      'engine.ts',
      'errors.ts',
      'index.ts',
      'instance.ts',
      'isqrt.ts',
      'load.ts',
      'problem.ts',
      'rules.ts',
      'solution.ts',
    ]);
    expect([...outside]).toEqual([]);
  });

  it('use neither the DOM nor Node, and never Math.random', () => {
    for (const file of modules) {
      // Comments may speak of them.
      const code = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '');
      const used =
        /\b(?:window|document|navigator|localStorage|process|globalThis)\s*[.[]|\bBuffer\b|\brequire\(|\b__dirname\b|\bMath\.random\b/.exec(
          code
        );
      expect(used === null ? null : `${path.basename(file)} uses ${used[0]}`).toBeNull();
    }
  });
});
