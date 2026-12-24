#!/usr/bin/env node
// Fills .cache/instances/, the local folder of benchmark files that the real-file suite
// (src/lab/realfiles.test.ts) and the offline tests of the snapshot scripts read.
//
// The folder is not committed and its files are not ours: the instance files and best-known solutions are
// CVRPLIB's, provided for research use, and the mirror's files are the mirror's. They stay on this machine.
//
//   .cache/instances/
//     xtw/        XTW-n101.vrp  XTW-n101.sol       instance and best-known solution, from CVRPLIB
//     solomon/    C101.txt      C101.sol           CVRPLIB serves these two sets in the classic text layout
//     homberger/  C1_2_1.txt    C1_2_1.sol
//     mirror/     C101.vrp      C1_2_1.vrp         the same 356 instances as the Lab reads them at run time
//     pages/      table.html                       CVRPLIB's table of best-known values, as saved
//     history/    736.html ... 835.html            the XTW instances' history pages, as saved
//
// Usage (from the repository root):
//   node src/lab/tools/corpus.mjs --status              what is there
//   node src/lab/tools/corpus.mjs --mirror              download the 356 mirror files (pinned commit)
//   node src/lab/tools/corpus.mjs --cvrplib             download instances, best-known solutions and pages from
//                                                       CVRPLIB: about 1,000 requests, one at a time
//   node src/lab/tools/corpus.mjs --from <folder>       copy from a folder that already has them, laid out as
//                                                       above, or as the first research download was
//                                                       (x-xtw-inst/, x-xtw-sol/, x-solomon-inst/, ...)
//   --pause <ms>   between requests (default 1500 for CVRPLIB, 150 for the mirror)
//   --force        fetch again what is already there
//
// Best-known solutions change. After --cvrplib, run `node scripts/update-bks.mjs` so that the snapshot in
// src/lab/data/bks.json is of the same day as the solution files; the suite compares the two.
import { copyFile, mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { catalog, instanceLinks, BEST_KNOWN_TABLE_URL } from '../data/catalog.ts';
import { createFetcher } from './polite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const CORPUS = path.join(ROOT, '.cache', 'instances');

/** The corpus file of an instance: its published file, its best-known solution, or the mirror's copy. */
export function corpusPath(entry, kind) {
  if (kind === 'mirror') return path.join(CORPUS, 'mirror', `${entry.name}.vrp`);
  const extension = kind === 'solution' ? 'sol' : entry.set === 'xtw' ? 'vrp' : 'txt';
  return path.join(CORPUS, entry.set, `${entry.name}.${extension}`);
}

function option(name) {
  const at = process.argv.indexOf(name);
  return at === -1 ? null : (process.argv[at + 1] ?? '');
}

async function count(directory, extension) {
  if (!existsSync(directory)) return 0;
  return (await readdir(directory)).filter((file) => file.endsWith(extension)).length;
}

async function status() {
  const lines = [
    ['xtw instances', await count(path.join(CORPUS, 'xtw'), '.vrp'), 100],
    ['xtw solutions', await count(path.join(CORPUS, 'xtw'), '.sol'), 100],
    ['solomon instances', await count(path.join(CORPUS, 'solomon'), '.txt'), 56],
    ['solomon solutions', await count(path.join(CORPUS, 'solomon'), '.sol'), 56],
    ['homberger instances', await count(path.join(CORPUS, 'homberger'), '.txt'), 300],
    ['homberger solutions', await count(path.join(CORPUS, 'homberger'), '.sol'), 300],
    ['mirror instances', await count(path.join(CORPUS, 'mirror'), '.vrp'), 356],
    ['table page', await count(path.join(CORPUS, 'pages'), '.html'), 1],
    ['history pages', await count(path.join(CORPUS, 'history'), '.html'), 100],
  ];
  console.log(CORPUS);
  for (const [what, have, want] of lines) console.log(`  ${what.padEnd(20)} ${String(have).padStart(3)} / ${want}`);
}

async function copyAll(from, to, rename = (name) => name) {
  if (!existsSync(from)) return 0;
  await mkdir(to, { recursive: true });
  let copied = 0;
  for (const file of await readdir(from)) {
    const source = path.join(from, file);
    if (!(await stat(source)).isFile()) continue;
    const target = rename(file);
    if (target === null) continue;
    await copyFile(source, path.join(to, target));
    copied += 1;
  }
  return copied;
}

async function copyFrom(folder) {
  const source = path.resolve(folder);
  if (!existsSync(source)) throw new Error(`${source} does not exist`);
  let copied = 0;
  // A folder laid out like the corpus itself.
  for (const part of ['xtw', 'solomon', 'homberger', 'mirror']) {
    copied += await copyAll(path.join(source, part), path.join(CORPUS, part));
  }
  copied += await copyAll(path.join(source, 'pages'), path.join(CORPUS, 'pages'), (name) =>
    name === 'table.html' ? name : null
  );
  copied += await copyAll(path.join(source, 'history'), path.join(CORPUS, 'history'), (name) =>
    /^\d+\.html$/.test(name) ? name : null
  );
  // The layout of the first research download.
  const research = [
    ['x-xtw-inst', 'xtw'],
    ['x-xtw-sol', 'xtw'],
    ['x-solomon-inst', 'solomon'],
    ['x-solomon-sol', 'solomon'],
    ['x-hg-inst', 'homberger'],
    ['x-hg-sol', 'homberger'],
  ];
  for (const [from, to] of research) copied += await copyAll(path.join(source, from), path.join(CORPUS, to));
  copied += await copyAll(path.join(source, 'pages'), path.join(CORPUS, 'pages'), (name) =>
    name === 'vrptw_instances.html' ? 'table.html' : null
  );
  copied += await copyAll(path.join(source, 'bounds'), path.join(CORPUS, 'history'), (name) => {
    const match = /^b(\d+)\.html$/.exec(name);
    return match === null ? null : `${match[1]}.html`;
  });
  console.log(`copied ${copied} files from ${source}`);
}

async function download(jobs, pauseMs, force) {
  const fetcher = createFetcher({ pauseMs });
  let fetched = 0;
  let skipped = 0;
  const failed = [];
  for (const job of jobs) {
    if (!force && existsSync(job.file)) {
      skipped += 1;
      continue;
    }
    try {
      const { text } = await fetcher.get(job.url);
      if (!job.accept(text)) throw new Error(`${job.url}: not the expected kind of file`);
      await mkdir(path.dirname(job.file), { recursive: true });
      await writeFile(job.file, text);
      fetched += 1;
      if (fetched % 25 === 0) console.log(`  ${fetched} fetched ...`);
    } catch (error) {
      failed.push(`${path.basename(job.file)}: ${error instanceof Error ? error.message : error}`);
    }
  }
  console.log(`fetched ${fetched}, already there ${skipped}, failed ${failed.length}`);
  for (const line of failed) console.log(`  ${line}`);
  return failed.length === 0;
}

const isInstance = (text) => /NODE_COORD_SECTION|CUST\s*NO/i.test(text);
const isSolution = (text) => /^Route\s*#?\s*\d+\s*:/im.test(text);
const isPage = (text) => /<html/i.test(text);

async function main() {
  const force = process.argv.includes('--force');
  const pause = option('--pause');
  let ok = true;
  if (option('--from') !== null) await copyFrom(option('--from'));
  if (process.argv.includes('--mirror')) {
    const jobs = catalog
      .filter((entry) => entry.set !== 'xtw')
      .map((entry) => ({
        url: instanceLinks(entry).mirror.raw,
        file: corpusPath(entry, 'mirror'),
        accept: isInstance,
      }));
    ok = (await download(jobs, pause === null ? 150 : Number(pause), force)) && ok;
  }
  if (process.argv.includes('--cvrplib')) {
    const jobs = [{ url: BEST_KNOWN_TABLE_URL, file: path.join(CORPUS, 'pages', 'table.html'), accept: isPage }];
    for (const entry of catalog) {
      const links = instanceLinks(entry);
      jobs.push({ url: links.download, file: corpusPath(entry, 'instance'), accept: isInstance });
      jobs.push({ url: links.bestKnownFile, file: corpusPath(entry, 'solution'), accept: isSolution });
      if (entry.set === 'xtw') {
        jobs.push({
          url: links.history,
          file: path.join(CORPUS, 'history', `${entry.cvrplibId}.html`),
          accept: isPage,
        });
      }
    }
    ok = (await download(jobs, pause === null ? 1500 : Number(pause), force)) && ok;
  }
  await status();
  if (!ok) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
