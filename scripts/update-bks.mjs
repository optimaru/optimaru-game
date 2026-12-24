#!/usr/bin/env node
// Refreshes the best-known snapshot, src/lab/data/bks.json, from CVRPLIB.
//
//   node scripts/update-bks.mjs              read the live table of best-known values (one request), then, for
//                                            every instance whose value changed, its best-known solution file,
//                                            and for an XTW instance its history page (one request each)
//   node scripts/update-bks.mjs --history    also read all 100 XTW history pages again; pages saved less than
//                                            --max-age minutes ago are reused, so an interrupted run resumes
//   node scripts/update-bks.mjs --offline    no request at all: rebuild from the pages and solution files
//                                            saved in .cache/instances/ (see src/lab/tools/corpus.mjs)
//
//   --full            do not reuse the committed snapshot: read every solution file and history page
//   --dry-run         print what would change and write nothing
//   --fetched <iso>   with --offline: when the saved table page was fetched (default: the file's date)
//   --pause <ms>      between two requests (default 1500)
//   --max-age <min>   with --history: how old a saved history page may be to be reused (default 720)
//
// Requests go one at a time with a pause and a plain user agent (src/lab/tools/polite.mjs). Every page and
// solution file that is fetched is also saved in .cache/instances/, so the real-file suite (npm test) keeps
// comparing the snapshot with the solution files it was made from.
//
// A value is not taken on trust where it can be checked: a changed solution file is replayed by the Lab's own
// checker when the instance file is on this machine, and its routes and cost must equal the table's. A
// history page also says who reported each value; that is never read (src/lab/data/cvrplib-html.ts).
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { check } from '../src/lab/check.ts';
import { BEST_KNOWN_TABLE_URL, catalog, findInstance, instanceLinks } from '../src/lab/data/catalog.ts';
import { parseHistoryPage, parseInstanceTable } from '../src/lab/data/cvrplib-html.ts';
import { diffSnapshots, readSnapshot, serializeSnapshot, setOfTableName } from '../src/lab/data/snapshot.ts';
import { parseInstance } from '../src/lab/instance.ts';
import { rulesForSet } from '../src/lab/rules.ts';
import { parseSolution } from '../src/lab/solution.ts';
import { createFetcher } from '../src/lab/tools/polite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORPUS = path.join(ROOT, '.cache', 'instances');
const TARGET = path.join(ROOT, 'src', 'lab', 'data', 'bks.json');

function option(name) {
  const at = process.argv.indexOf(name);
  return at === -1 ? null : (process.argv[at + 1] ?? '');
}
const flag = (name) => process.argv.includes(name);

const offline = flag('--offline');
const full = flag('--full');
const allHistory = flag('--history');
const dryRun = flag('--dry-run');
const pauseMs = Number(option('--pause') ?? 1500);
const maxAgeMs = Number(option('--max-age') ?? 720) * 60_000;
const fetcher = createFetcher({ pauseMs });

function save(file, text) {
  if (dryRun) return;
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function saved(file, what) {
  if (!existsSync(file)) throw new Error(`${what}: ${path.relative(ROOT, file)} is missing (run without --offline)`);
  return readFileSync(file, 'utf8');
}

const instanceFile = (entry) => path.join(CORPUS, entry.set, `${entry.name}.${entry.set === 'xtw' ? 'vrp' : 'txt'}`);
const solutionFile = (entry) => path.join(CORPUS, entry.set, `${entry.name}.sol`);
const historyFile = (entry) => path.join(CORPUS, 'history', `${entry.cvrplibId}.html`);
const tableFile = path.join(CORPUS, 'pages', 'table.html');

/** The instance as far as this machine has it: the corpus, the local XTW folder, or the mirror's copy. */
function localInstance(entry) {
  const candidates = [
    instanceFile(entry),
    path.join(ROOT, 'public', 'instances', 'xtw', `${entry.name}.vrp`),
    path.join(CORPUS, 'mirror', `${entry.name}.vrp`),
  ];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const instance = parseInstance(readFileSync(file, 'utf8'), { fileName: path.basename(file) });
    if (instance.fingerprint === entry.fingerprint) return instance;
  }
  return null;
}

async function main() {
  const before = readSnapshot(existsSync(TARGET) ? JSON.parse(readFileSync(TARGET, 'utf8')) : {});
  const reuse = full ? { xtw: {}, solomon: {}, homberger: {} } : before;

  let tableHtml;
  let fetched;
  if (offline) {
    tableHtml = saved(tableFile, 'the table page');
    fetched =
      option('--fetched') ??
      statSync(tableFile)
        .mtime.toISOString()
        .replace(/\.\d+Z$/, 'Z');
  } else {
    fetched = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    tableHtml = (await fetcher.get(BEST_KNOWN_TABLE_URL)).text;
    save(tableFile, tableHtml);
  }
  const table = parseInstanceTable(tableHtml);

  const after = {
    fetched,
    source: BEST_KNOWN_TABLE_URL,
    xtwReleased: before.xtwReleased,
    xtw: {},
    solomon: {},
    homberger: {},
  };
  const problems = [];
  const unknownSets = new Set();
  const seen = new Set();
  const rowsByName = new Map();
  for (const row of table.rows) {
    const set = setOfTableName(row.set);
    if (set === null) {
      unknownSets.add(row.set);
      continue;
    }
    const entry = findInstance(row.name);
    if (entry === null || entry.set !== set || entry.cvrplibId !== row.id || entry.customers !== row.customers) {
      problems.push(`${row.name}: not in the catalogue as the table lists it (node src/lab/tools/build-catalog.mjs)`);
      continue;
    }
    if (seen.has(entry.name)) problems.push(`${row.name}: listed twice`);
    seen.add(entry.name);
    rowsByName.set(entry.name, row);
  }
  for (const entry of catalog) {
    if (!seen.has(entry.name)) problems.push(`${entry.name}: missing from the table`);
  }
  if (problems.length > 0) throw new Error(`the table and the catalogue disagree:\n  ${problems.join('\n  ')}`);

  let verified = 0;
  let unverified = 0;
  let released = null;
  for (const entry of catalog) {
    const row = rowsByName.get(entry.name);
    const rules = rulesForSet(entry.set);
    const distance = rules.parseDistance(row.cost);
    if (distance === null) throw new Error(`${entry.name}: the table's cost "${row.cost}" is no ${rules.id} distance`);
    const old = reuse[entry.set][entry.name];
    const changed =
      old === undefined || old.distance !== distance || (entry.set === 'xtw' && old.routes !== row.routes);
    const next = { routes: row.routes ?? old?.routes, distance, optimal: row.optimal };

    if (changed) {
      // The solution file behind the new value: its routes and cost must be the table's.
      let text;
      if (offline) text = saved(solutionFile(entry), `${entry.name}, best-known solution`);
      else {
        text = (await fetcher.get(instanceLinks(entry).bestKnownFile)).text;
        save(solutionFile(entry), text);
      }
      const solution = parseSolution(text);
      const routes = solution.routes.filter((route) => route.length > 0).length;
      if (row.routes !== null && row.routes !== routes) {
        throw new Error(`${entry.name}: the table says ${row.routes} routes, the solution file has ${routes}`);
      }
      if (solution.cost === null || rules.parseDistance(solution.cost) !== distance) {
        throw new Error(`${entry.name}: the table says ${row.cost}, the solution file says ${solution.cost}`);
      }
      const instance = localInstance(entry);
      if (instance === null) unverified += 1;
      else {
        const result = check(instance, rules, solution.routes);
        if (!result.feasible || result.distance !== distance || result.routes !== routes) {
          throw new Error(
            `${entry.name}: the checker finds ${result.routes} routes, ${rules.formatDistance(result.distance)}, ` +
              `${result.feasible ? 'feasible' : `not feasible (${result.violations[0].code})`}; ` +
              `the table says ${row.routes ?? routes} routes, ${row.cost}`
          );
        }
        verified += 1;
      }
      next.routes = routes;
    }

    if (entry.set === 'xtw') {
      if (changed || allHistory) {
        const file = historyFile(entry);
        let html;
        const fresh = existsSync(file) && Date.now() - statSync(file).mtimeMs < maxAgeMs;
        if (offline || (allHistory && !changed && fresh)) html = saved(file, `${entry.name}, history page`);
        else {
          html = (await fetcher.get(instanceLinks(entry).history)).text;
          save(file, html);
        }
        const history = parseHistoryPage(html);
        const newest = history.rows[0];
        if (history.name !== entry.name) throw new Error(`${entry.name}: its history page is about ${history.name}`);
        if (newest.routes !== row.routes || rules.parseDistance(newest.cost) !== distance) {
          throw new Error(
            `${entry.name}: the table says ${row.routes} / ${row.cost}, the history page ${newest.routes} / ` +
              `${newest.cost}: it changed between two requests, run again`
          );
        }
        for (let i = 0; i + 1 < history.rows.length; i++) {
          const a = { routes: history.rows[i].routes, distance: rules.parseDistance(history.rows[i].cost) };
          const b = { routes: history.rows[i + 1].routes, distance: rules.parseDistance(history.rows[i + 1].cost) };
          if (rules.compare(a, b) >= 0) throw new Error(`${entry.name}: its history is not a series of improvements`);
        }
        next.improvements = history.rows.length - 1;
        next.since = newest.time;
        const first = history.rows[history.rows.length - 1].time;
        if (released === null || first < released) released = first;
      } else {
        next.improvements = old.improvements;
        next.since = old.since;
      }
    }
    after[entry.set][entry.name] = next;
  }
  if (released !== null && (after.xtwReleased === '' || released < after.xtwReleased)) after.xtwReleased = released;

  // Report.
  const changes = diffSnapshots(before, after);
  const show = (set, row) =>
    row === null
      ? 'none'
      : `${rulesForSet(set).formatOutcome(row)}${set === 'xtw' ? '' : ` (${row.routes} routes)`}${row.optimal ? ', optimal' : ''}` +
        (row.improvements === undefined ? '' : `, improved ${row.improvements}x, since ${row.since}`);
  console.log(`table of ${fetched}: ${table.rows.length} rows, ${fetcher.requests} requests`);
  if (unknownSets.size > 0) console.log(`sets the Lab does not know, ignored: ${[...unknownSets].join(', ')}`);
  console.log(
    `solution files read: ${verified + unverified} (replayed by the checker: ${verified}; ` +
      `instance file not on this machine: ${unverified})`
  );
  console.log(`instances that differ from the committed snapshot: ${changes.length}`);
  for (const change of changes.slice(0, 60)) {
    console.log(`  ${change.name}: ${show(change.set, change.before)}  ->  ${show(change.set, change.after)}`);
  }
  if (changes.length > 60) console.log(`  ... and ${changes.length - 60} more`);
  const text = serializeSnapshot(after);
  if (dryRun) console.log('dry run: nothing written');
  else {
    writeFileSync(TARGET, text);
    console.log(`wrote ${path.relative(ROOT, TARGET)}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
