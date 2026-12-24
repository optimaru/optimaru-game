// The published benchmark files, for the tests that replay them. They are not part of this repository: they are
// read from .cache/instances/, which src/lab/tools/corpus.mjs fills, and a test that needs them skips itself where
// they are missing.
import { existsSync, readFileSync } from 'node:fs';
import { catalog, catalogSet } from '../data/catalog.ts';
import type { CatalogEntry, SetId } from '../data/catalog.ts';
import { CORPUS, corpusPath } from '../tools/corpus.mjs';

export type CorpusFile = 'instance' | 'solution' | 'mirror';

export { CORPUS };

/** Whether this machine has the file of every one of the entries. */
export function hasFiles(entries: readonly CatalogEntry[], ...files: CorpusFile[]): boolean {
  return entries.every((entry) => files.every((file) => existsSync(corpusPath(entry, file))));
}

export function readCorpus(entry: CatalogEntry, file: CorpusFile): string {
  return readFileSync(corpusPath(entry, file), 'utf8');
}

export function entriesOf(...sets: SetId[]): readonly CatalogEntry[] {
  return sets.length === 0 ? catalog : sets.flatMap((set) => catalogSet(set).instances);
}

const said = new Set<string>();

/** For describe.skipIf and it.skipIf: true, and one line that says why, when something is missing. */
export function missing(present: boolean, what: string): boolean {
  if (!present && !said.has(what)) {
    said.add(what);
    console.info(
      `skipped: ${what} (not in ${CORPUS}). To get them: node src/lab/tools/corpus.mjs --mirror --cvrplib; ` +
        'docs/lab-data.md, "The real files".'
    );
  }
  return !present;
}
