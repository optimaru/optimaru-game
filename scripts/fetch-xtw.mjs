#!/usr/bin/env node
// Downloads the XTW instance files from CVRPLIB into public/instances/xtw/, for local use of the Lab.
//
// THESE FILES ARE CVRPLIB'S, NOT OURS. Its terms say: "CVRPLib instances, datasets, and challenge materials are
// provided for research use. Redistribution may be subject to additional terms". So they are neither committed
// (public/instances/ is git-ignored) nor deployed without CVRPLIB's permission. Mind the second part: a build
// copies everything under public/ into dist/, so a site built on a machine where this script has run contains
// the files. Remove dist/instances/ before such a build goes anywhere.
//
//   node scripts/fetch-xtw.mjs                      all 100 instances
//   node scripts/fetch-xtw.mjs XTW-n101 XTW-n201    only these
//
//   --force         fetch again what is already there
//   --pause <ms>    between two requests (default 1500)
//   --to <folder>   another folder than public/instances/xtw/
//
// One request at a time, with a pause and a plain user agent (src/lab/tools/polite.mjs). A file that is there and
// sound is skipped, so an interrupted run resumes. Every download is parsed by the Lab's own parser and held to
// the catalogue's fingerprint of the published data before it is written; anything else is reported, not saved.
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { XTW_LOCAL_DIRECTORY, catalogSet, findInstance, instanceLinks } from '../src/lab/data/catalog.ts';
import { parseInstance } from '../src/lab/instance.ts';
import { createFetcher } from '../src/lab/tools/polite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** After this many failures in a row the site, or the network, is the problem: stop asking. */
const GIVE_UP_AFTER = 3;

/** Null when the text is this published instance, else what is wrong with it. */
function complaint(entry, text) {
  try {
    const { fingerprint } = parseInstance(text, { fileName: `${entry.name}.vrp` });
    return fingerprint === entry.fingerprint ? null : 'holds other data than the published instance';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * Brings `directory` up to date with `entries`: skips the sound files, downloads the others with `get` and writes
 * those that are what they should be.
 *
 * @param {object} options
 * @param {readonly import('../src/lab/data/catalog.ts').CatalogEntry[]} options.entries
 * @param {string} options.directory
 * @param {(url: string) => Promise<{ text: string }>} options.get
 * @param {boolean} [options.force] fetch again what is already there
 * @param {(line: string) => void} [options.log]
 */
export async function fetchInstances({ entries, directory, get, force = false, log = () => {} }) {
  const summary = { fetched: [], present: [], failed: [], notTried: [], bytes: 0 };
  await mkdir(directory, { recursive: true });
  let inARow = 0;
  for (const entry of entries) {
    const file = path.join(directory, `${entry.name}.vrp`);
    if (!force && existsSync(file)) {
      const wrong = complaint(entry, await readFile(file, 'utf8'));
      if (wrong === null) {
        summary.present.push(entry.name);
        continue;
      }
      log(`${entry.name}: the file here ${wrong}; fetching it again`);
    }
    if (inARow >= GIVE_UP_AFTER) {
      summary.notTried.push(entry.name);
      continue;
    }
    try {
      const { text } = await get(instanceLinks(entry).download);
      const wrong = complaint(entry, text);
      if (wrong !== null) throw new Error(`the download ${wrong}`);
      // Written under another name first: a run that is cut off leaves no half file that looks whole.
      const partial = `${file}.part`;
      await writeFile(partial, text);
      await rename(partial, file).catch(async (error) => {
        await rm(partial, { force: true });
        throw error;
      });
      summary.fetched.push(entry.name);
      summary.bytes += Buffer.byteLength(text);
      inARow = 0;
      log(`${entry.name}: ${entry.customers} customers, saved`);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      summary.failed.push({ name: entry.name, reason });
      inARow += 1;
      log(`${entry.name}: failed (${reason})`);
    }
  }
  return summary;
}

function parseArguments(args) {
  const options = { force: false, pauseMs: 1500, directory: path.join(ROOT, 'public', XTW_LOCAL_DIRECTORY), names: [] };
  for (let i = 0; i < args.length; i++) {
    const argument = args[i];
    if (argument === '--force') options.force = true;
    else if (argument === '--pause') {
      options.pauseMs = Number(args[++i]);
      if (!Number.isFinite(options.pauseMs) || options.pauseMs < 0) throw new Error('--pause takes milliseconds');
    } else if (argument === '--to') {
      const folder = args[++i];
      if (!folder) throw new Error('--to takes a folder');
      options.directory = path.resolve(folder);
    } else if (argument.startsWith('-')) throw new Error(`unknown option ${argument}`);
    else options.names.push(argument);
  }
  return options;
}

async function main() {
  const { names, directory, force, pauseMs } = parseArguments(process.argv.slice(2));
  const entries =
    names.length === 0
      ? catalogSet('xtw').instances
      : names.map((name) => {
          const entry = findInstance(name);
          if (entry?.set !== 'xtw') throw new Error(`${name} is no XTW instance`);
          return entry;
        });
  const fetcher = createFetcher({ pauseMs });
  const { fetched, present, failed, notTried, bytes } = await fetchInstances({
    entries,
    directory,
    get: (url) => fetcher.get(url),
    force,
    log: (line) => console.log(`  ${line}`),
  });
  console.log(`${path.relative(process.cwd(), directory) || '.'}: ${entries.length} instances asked for`);
  console.log(`  fetched ${fetched.length} (${(bytes / 1024).toFixed(0)} KB, ${fetcher.requests} requests)`);
  console.log(`  already there ${present.length}`);
  console.log(`  failed ${failed.length}${failed.length > 0 ? `: ${failed.map(({ name }) => name).join(', ')}` : ''}`);
  if (notTried.length > 0) {
    console.log(`  not tried ${notTried.length}: stopped after ${GIVE_UP_AFTER} failures in a row; run again later`);
  }
  console.log(
    "These files are CVRPLIB's, for research use: do not commit them, and do not deploy a dist/ that holds them."
  );
  if (failed.length > 0) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
