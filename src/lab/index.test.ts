// Every file docs/lab-data.md names exists, and what the page imports runs in a window, in a worker and under Node.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const guide = readFileSync(path.join(here, '../../docs/lab-data.md'), 'utf8');

describe('docs/lab-data.md', () => {
  it('names files that exist', () => {
    const named = new Set(Array.from(guide.matchAll(/`((?:src|scripts|docs)\/[\w./-]+\.\w+)`/g), (match) => match[1]));
    expect(named.size).toBeGreaterThan(5);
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
  const modules = [...files].filter((file) => /\.[jt]s$/.test(file));

  it('use neither the DOM nor Node, and never Math.random', () => {
    expect([...outside]).toEqual([]);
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
