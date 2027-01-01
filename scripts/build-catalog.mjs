#!/usr/bin/env node
// Rebuilds src/lab/data/catalog.json from the local corpus (.cache/instances/, see scripts/corpus.mjs): the
// names, CVRPLIB numbers and sizes from the saved table page, and each instance's fingerprint from its
// published file. Works offline; needed only when a set is added or the fingerprint changes.
//
//   node scripts/build-catalog.mjs           write catalog.json
//   node scripts/build-catalog.mjs --check   compare with the committed file, write nothing
//
// Every file is held against its row of the table (customers, capacity, fleet size), and a mirror file that is
// present must hold the same data as CVRPLIB's file of that name.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parseInstanceTable } from '../src/lab/data/cvrplib-html.ts';
import { serializeCatalog, setOfTableName } from '../src/lab/data/snapshot.ts';
import { parseInstance } from '../src/lab/instance.ts';
import { CORPUS, corpusPath } from './corpus.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = path.join(ROOT, 'src', 'lab', 'data', 'catalog.json');

function main() {
  const { values } = parseArgs({ options: { check: { type: 'boolean' } } });
  const tablePath = path.join(CORPUS, 'pages', 'table.html');
  if (!existsSync(tablePath)) {
    throw new Error(`${tablePath} is missing: fill the corpus first (node scripts/corpus.mjs)`);
  }
  const table = parseInstanceTable(readFileSync(tablePath, 'utf8'));
  const rows = { xtw: [], solomon: [], homberger: [] };
  const problems = [];
  let mirrored = 0;
  for (const row of table.rows) {
    const set = setOfTableName(row.set);
    if (set === null) {
      problems.push(`${row.name}: the table lists it under "${row.set}", a set the Lab does not know`);
      continue;
    }
    const entry = { set, name: row.name };
    const file = corpusPath(entry, 'instance');
    if (!existsSync(file)) {
      problems.push(`${row.name}: ${file} is missing`);
      continue;
    }
    const instance = parseInstance(readFileSync(file, 'utf8'), { fileName: path.basename(file) });
    const own = set === 'xtw' ? /^NAME\s*:\s*(\S+)/m.exec(readFileSync(file, 'utf8'))?.[1] : instance.name;
    if (String(own).toUpperCase() !== row.name.toUpperCase()) {
      problems.push(`${row.name}: the file calls itself ${own}`);
    }
    if (instance.n !== row.customers)
      problems.push(`${row.name}: ${instance.n} customers, the table says ${row.customers}`);
    if (instance.capacity !== row.capacity) {
      problems.push(`${row.name}: capacity ${instance.capacity}, the table says ${row.capacity}`);
    }
    if (instance.vehicles !== row.vehicles) {
      problems.push(`${row.name}: fleet ${instance.vehicles}, the table says ${row.vehicles}`);
    }
    const mirror = corpusPath(entry, 'mirror');
    if (set !== 'xtw' && existsSync(mirror)) {
      mirrored += 1;
      const copy = parseInstance(readFileSync(mirror, 'utf8'), { fileName: path.basename(mirror) });
      if (copy.fingerprint !== instance.fingerprint) {
        problems.push(`${row.name}: the mirror's file holds other data than CVRPLIB's`);
      }
    }
    rows[set].push([row.name, row.id, row.customers, instance.fingerprint]);
  }
  const fingerprints = new Set(Object.values(rows).flatMap((list) => list.map((row) => row[3])));
  const total = rows.xtw.length + rows.solomon.length + rows.homberger.length;
  if (fingerprints.size !== total) problems.push(`${total - fingerprints.size} instances share a fingerprint`);

  console.log(`xtw ${rows.xtw.length}, solomon ${rows.solomon.length}, homberger ${rows.homberger.length}`);
  console.log(`mirror files compared: ${mirrored}`);
  for (const line of problems) console.log(`  ! ${line}`);
  if (problems.length > 0) {
    process.exitCode = 1;
    return;
  }
  const text = serializeCatalog(rows);
  if (values.check) {
    const same = existsSync(TARGET) && readFileSync(TARGET, 'utf8') === text;
    console.log(same ? 'catalog.json is up to date' : 'catalog.json differs');
    if (!same) process.exitCode = 1;
    return;
  }
  writeFileSync(TARGET, text);
  console.log(`wrote ${path.relative(ROOT, TARGET)}`);
}

main();
