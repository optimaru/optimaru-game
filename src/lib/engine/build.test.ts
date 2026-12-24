// The committed modules (public/engine/) were built from the current sources (engine/src/), flags and pins:
// whoever edits a wrapper without rebuilding it fails here. Needs no Emscripten.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkModules, discoverModules } from '../../../engine/build.mjs';
import { checkOsrm } from '../../../osrm/build.mjs';

const folder = (name: string): string => fileURLToPath(new URL(`../../../${name}/`, import.meta.url));

describe('the committed engine modules', () => {
  it('belong to the current sources', () => {
    expect(discoverModules().length).toBeGreaterThan(0);
    expect(checkModules()).toEqual([]);
  });

  it('link no runtime library whose license is not in engine/licenses', () => {
    // Every text there names the archives it covers in its head: "Archives:  libc, ...".
    const covered = new Set<string>();
    for (const file of readdirSync(folder('engine/licenses'))) {
      const head = /^ {2}Archives:((?:.+\n)+?)-+$/m.exec(readFileSync(folder('engine/licenses') + file, 'utf8'));
      for (const [archive] of head?.[1].matchAll(/\blib[\w+.-]*\w/g) ?? []) covered.add(archive);
    }
    const manifests = discoverModules().map(({ name }) => `${folder('public/engine')}${name}.json`);
    for (const name of [...manifests, `${folder('public/osrm')}osrm.json`]) {
      const { runtimeLibraries } = JSON.parse(readFileSync(name, 'utf8')) as {
        runtimeLibraries: string[];
      };
      expect(runtimeLibraries, name).not.toEqual([]);
      expect(
        runtimeLibraries.filter((library) => !covered.has(library)),
        `${name} links these; engine/licenses/ has no text for them`
      ).toEqual([]);
    }
  });
});

describe('the committed OSRM module', () => {
  it('belongs to the current sources', () => {
    expect(checkOsrm()).toEqual([]);
  });
});
