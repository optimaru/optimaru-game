// The committed modules (public/engine/) were built from the current sources (engine/src/), flags and pins:
// whoever edits a wrapper without rebuilding it fails here. Needs no Emscripten.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkModules, discoverModules } from './build.mjs';
import { checkOsrm } from '../osrm/build.mjs';

const folder = (name: string): string => fileURLToPath(new URL(`../${name}/`, import.meta.url));

describe('the committed engine modules', () => {
  it('belong to the current sources', () => {
    expect(discoverModules().length).toBeGreaterThan(0);
    expect(checkModules()).toEqual([]);
  });

  it('link no runtime library whose license is not in THIRD-PARTY-LICENSES', () => {
    // Every entry there names the archives it covers in its head: "Archives:  libc, ...".
    const licenses = readFileSync(`${folder('.')}THIRD-PARTY-LICENSES`, 'utf8');
    const covered = new Set<string>();
    for (const [, archives] of licenses.matchAll(/^ {2}Archives:((?:.+\n)+?)-+$/gm)) {
      for (const [archive] of archives.matchAll(/\blib[\w+.-]*\w/g)) covered.add(archive);
    }
    const manifests = discoverModules().map(({ name }) => `${folder('public/engine')}${name}.json`);
    for (const name of [...manifests, `${folder('public/osrm')}osrm.json`]) {
      const { runtimeLibraries } = JSON.parse(readFileSync(name, 'utf8')) as {
        runtimeLibraries: string[];
      };
      expect(runtimeLibraries, name).not.toEqual([]);
      expect(
        runtimeLibraries.filter((library) => !covered.has(library)),
        `${name} links these; THIRD-PARTY-LICENSES has no entry for them`
      ).toEqual([]);
    }
  });
});

describe('the committed OSRM module', () => {
  it('belongs to the current sources', () => {
    expect(checkOsrm()).toEqual([]);
  });
});
