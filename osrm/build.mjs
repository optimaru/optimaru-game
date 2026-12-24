#!/usr/bin/env node
// Compiles the query side of OSRM, pinned in osrm/osrm.json, to WebAssembly: public/osrm/osrm.mjs, osrm.wasm and
// osrm.json (what they were built from). docs/road-map.md explains what is left out and why.
//
//   node osrm/build.mjs            build (downloads the pinned sources into .cache/osrm-build the first time)
//   node osrm/build.mjs --check    verify, without a compiler, that the committed files belong to the sources here
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BuildError, execute, findEmscripten, linkedLibraries, pool, sha256, sizes } from '../engine/build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOME = path.join(ROOT, 'osrm');
const WORK = path.join(ROOT, '.cache', 'osrm-build');
const OUT = path.join(ROOT, 'public', 'osrm');

const COMPILE_FLAGS = [
  '-std=c++20', // OSRM's own standard
  '-O2',
  '-DNDEBUG',
  '-DBOOST_ASSERT_IS_VOID',
  '-DOSRM_PROJECT_DIR=""',
  '-fwasm-exceptions',
  '-ffp-contract=off', // the same arithmetic in every build, and the same as OSRM's native answers
  '-ftemplate-depth=1024',
  '-Wno-everything', // OSRM's and Boost's code, not ours to tidy
];
const LINK_FLAGS = [
  '-O2',
  '-fwasm-exceptions',
  '-lembind',
  '--no-entry',
  '-sMODULARIZE=1',
  '-sEXPORT_ES6=1',
  '-sENVIRONMENT=web,worker,node',
  '-sFILESYSTEM=0',
  '-sALLOW_MEMORY_GROWTH=1',
  '-sMAXIMUM_MEMORY=2147483648',
  '-sSTACK_SIZE=1048576',
  '-Wl,--stack-first',
  '-sASSERTIONS=0',
  '-sDYNAMIC_EXECUTION=0', // works under a strict content security policy
  '-sSUPPORT_LONGJMP=0',
  '-sINCOMING_MODULE_JS_API=wasmBinary,print,printErr',
  '-sEXPORTED_RUNTIME_METHODS=[]',
];

// The one change to OSRM's sources: it checks that the leaves of its r-tree are a file on a disk.
const EDITED = 'include/storage/view_factory.hpp';
const EDIT = ['if (!std::filesystem::exists(std::filesystem::path{path}))', 'if (path == nullptr)'];

function filesIn(folder) {
  return fs
    .readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(HOME, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
}

function pins() {
  return JSON.parse(fs.readFileSync(path.join(HOME, 'osrm.json'), 'utf8'));
}

/** The hash of everything here that decides what the build gives. */
function inputHash() {
  const files = ['osrm.json', ...filesIn(path.join(HOME, 'src')), ...filesIn(path.join(HOME, 'shim'))];
  const text = (file) => fs.readFileSync(path.join(HOME, file), 'utf8').replace(/\r\n/g, '\n');
  return sha256(
    JSON.stringify({ COMPILE_FLAGS, LINK_FLAGS, EDITED, EDIT, files: files.map((file) => [file, sha256(text(file))]) })
  );
}

/** Why the files in public/osrm are not the ones the sources here give; empty when they are. */
export function checkOsrm() {
  const manifestFile = path.join(OUT, 'osrm.json');
  if (!fs.existsSync(manifestFile)) return ['public/osrm/osrm.json is missing: run "npm run osrm:build"'];
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const problems = [];
  if (manifest.inputHash !== inputHash()) problems.push('osrm/ changed since the build: run "npm run osrm:build"');
  for (const [name, { sha256: recorded }] of Object.entries(manifest.files)) {
    const file = path.join(OUT, name);
    if (!fs.existsSync(file) || sha256(fs.readFileSync(file)) !== recorded) {
      problems.push(`public/osrm/${name} is not the file osrm.json describes: run "npm run osrm:build"`);
    }
  }
  return problems;
}

/** A pinned archive, downloaded once, checked against its hash and unpacked. */
async function source(name, { url, version, sha256: wanted }) {
  const folder = path.join(WORK, `${name}-${version}`);
  if (fs.existsSync(path.join(folder, '.complete'))) return folder;
  console.log(`Downloading ${name} ${version} ...`);
  const response = await fetch(url);
  if (!response.ok) throw new BuildError(`${url} answered ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (sha256(data) !== wanted) throw new BuildError(`${url} is not the archive osrm/osrm.json pins (another sha256)`);
  fs.mkdirSync(folder, { recursive: true });
  const archive = path.join(WORK, path.basename(new URL(url).pathname).replace(/^v/, `${name}-`));
  fs.writeFileSync(archive, data);
  const unpack = archive.endsWith('.zip')
    ? spawnSync('unzip', ['-qo', archive, '-d', folder])
    : spawnSync('tar', ['xzf', archive, '-C', folder, '--strip-components', '1']);
  if (unpack.status !== 0) throw new BuildError(`${archive} could not be unpacked: ${unpack.stderr}`);
  fs.writeFileSync(path.join(folder, '.complete'), '');
  return folder;
}

async function build() {
  const pinned = pins();
  const { compiler, env } = findEmscripten(pinned);
  const [osrm, boost, flatbuffers] = await Promise.all(
    ['osrm', 'boost', 'flatbuffers'].map((name) => source(name, pinned[name]))
  );

  // The headers written here: OSRM's version, which its own build fills in, and the edited one.
  const written = path.join(WORK, 'written');
  fs.mkdirSync(path.join(written, 'util'), { recursive: true });
  fs.mkdirSync(path.join(written, 'storage'), { recursive: true });
  const [major, minor, patch] = pinned.osrm.version.split('.');
  const version = fs
    .readFileSync(path.join(osrm, 'include/util/version.hpp.in'), 'utf8')
    .replace('@OSRM_VERSION_MAJOR@', major)
    .replace('@OSRM_VERSION_MINOR@', minor)
    .replace('@OSRM_VERSION_PATCH@', patch)
    .replace('@OSRM_VERSION_PRERELEASE_BUILD@', '');
  fs.writeFileSync(path.join(written, 'util/version.hpp'), version);
  const original = fs.readFileSync(path.join(osrm, EDITED), 'utf8');
  if (original.split(EDIT[0]).length !== 3) throw new BuildError(`${EDITED} is not what the edit was made for`);
  fs.writeFileSync(path.join(written, 'storage/view_factory.hpp'), original.replaceAll(EDIT[0], EDIT[1]));

  const shim = path.join(HOME, 'shim');
  const flags = [
    ...COMPILE_FLAGS,
    `-DPLAY_OSRM_VERSION="${pinned.osrm.version}"`,
    `-ffile-prefix-map=${WORK}=osrm`,
    `-ffile-prefix-map=${ROOT}=play`,
    ...[shim, path.join(shim, 'engine/api/flatbuffers'), written, path.join(osrm, 'include')].map((dir) => `-I${dir}`),
    ...[boost, path.join(flatbuffers, 'include')].flatMap((dir) => ['-isystem', dir]),
  ];
  const objects = path.join(WORK, 'objects');
  fs.mkdirSync(objects, { recursive: true });
  const units = [path.join(HOME, 'src/osrm.cpp'), ...pinned.sources.map((file) => path.join(osrm, file))].map(
    (file, index) => ({ file, object: path.join(objects, `${index}-${path.basename(file)}.o`) })
  );
  await pool(
    units.map(({ file, object }) => () => {
      return execute(compiler, [...flags, '-c', file, '-o', object], env, false, `compiling ${path.basename(file)}`);
    }),
    os.availableParallelism()
  );

  const buildId = inputHash();
  const banner = path.join(WORK, 'banner.js');
  fs.writeFileSync(
    banner,
    `// The query side of OSRM ${pinned.osrm.version} (https://github.com/Project-OSRM/osrm-backend, BSD-2-Clause)\n` +
      `// compiled to WebAssembly with Emscripten ${pinned.emscripten}. Generated by osrm/build.mjs from osrm/src/osrm.cpp:\n` +
      '// do not edit. Licenses and notices: NOTICE and THIRD-PARTY-LICENSES of optimaru play.\n'
  );
  const trailer = path.join(WORK, 'trailer.js');
  fs.writeFileSync(trailer, `export const buildId = ${JSON.stringify(buildId)};\n`);
  const target = path.join(WORK, 'osrm.mjs');
  const map = path.join(WORK, 'osrm.map');
  const wrap = ['--extern-pre-js', banner, '--extern-post-js', trailer, `-Wl,--Map=${map}`, '-o', target];
  await execute(compiler, [...units.map((unit) => unit.object), ...LINK_FLAGS, ...wrap], env, false, 'linking');

  fs.mkdirSync(OUT, { recursive: true });
  const files = {};
  for (const name of ['osrm.mjs', 'osrm.wasm']) {
    fs.copyFileSync(path.join(WORK, name), path.join(OUT, name));
    fs.chmodSync(path.join(OUT, name), 0o644);
    files[name] = sizes(path.join(OUT, name));
  }
  const versions = Object.fromEntries(
    ['osrm', 'boost', 'flatbuffers'].map((name) => [name, { version: pinned[name].version, url: pinned[name].url }])
  );
  const manifest = {
    ...versions,
    emscripten: pinned.emscripten,
    inputHash: buildId,
    flags: { compile: COMPILE_FLAGS, link: LINK_FLAGS },
    runtimeLibraries: linkedLibraries(map),
    files,
  };
  fs.writeFileSync(path.join(OUT, 'osrm.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`osrm.wasm: ${files['osrm.wasm'].bytes} bytes, ${files['osrm.wasm'].gzip} with gzip -> public/osrm/`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  if (process.argv.includes('--check')) {
    const problems = checkOsrm();
    for (const problem of problems) console.error(problem);
    process.exitCode = problems.length > 0 ? 1 : 0;
  } else {
    build().catch((error) => {
      console.error(error instanceof BuildError ? error.message : error);
      process.exitCode = 1;
    });
  }
}
