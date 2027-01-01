#!/usr/bin/env node
// Compiles the optimaru engine pinned in engine/engine.json to WebAssembly: one module per file
// engine/src/<module>.json, written to public/engine/<module>.mjs, <module>.wasm and <module>.json.
// docs/engine.md explains the pipeline, every flag below and how to add a module.
//
//   node engine/build.mjs                    build every module
//   node engine/build.mjs routing qap        build these modules
//   node engine/build.mjs --check            verify, without Emscripten, that the committed modules were built
//                                            from the current sources (npm test runs this)
//   node engine/build.mjs --list             print the modules
//
//   --jobs <n>        compile at most n files at once (default: the CPU count)
//   --checkout <dir>  the engine source (default .cache/optimaru; cloned at the pinned tag when missing)
//   --out <dir>       write the modules there instead of public/engine
//   --verbose         print every compiler command
//
// No dependencies: Node only. A module exists because engine/src/<module>.json exists; nothing lists them.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'engine', 'src');
const PINS_FILE = path.join(ROOT, 'engine', 'engine.json');
const DEFAULT_OUT_DIR = path.join(ROOT, 'public', 'engine');
const DEFAULT_CHECKOUT = path.join(ROOT, '.cache', 'optimaru');
const WORK_DIR = path.join(ROOT, '.cache', 'engine-build');

// Bump it when this script changes what it writes in a way the flags below do not show.
const FORMAT = 1;

// What every wrapper is compiled with besides itself: the files of engine/src that are not a module's own.
const SHARED_FILES = ['common.hpp', 'ext/optimaru/ext/run.hpp'];

// Flags for every translation unit, the engine's and the wrappers'. docs/engine.md gives the reason for each.
const COMPILE_FLAGS = [
  '-std=c++17', // the engine's standard; embind needs at least this
  '-O2', // as fast as -O3 on the engine and smaller
  '-DNDEBUG', // no assert()
  '-fwasm-exceptions', // WebAssembly exceptions: free until one is thrown
  '-fno-strict-aliasing', // nothing to gain here, and no surprise from a cast
  '-ffp-contract=off', // never fuse a*b+c: the arithmetic is the same in every build
  '-Wall',
  '-Wextra',
];

// Flags for the link of a module.
const LINK_FLAGS = [
  '-O2',
  '-fwasm-exceptions',
  '-lembind', // the wrappers export their functions with embind
  '--no-entry', // a library: there is no main()
  '-sMODULARIZE=1', // a factory function, not a global Module
  '-sEXPORT_ES6=1', // ... exported as the default export of an ES module
  '-sENVIRONMENT=web,worker,node', // a page, a Web Worker, Node (the unit tests)
  '-sFILESYSTEM=0', // the engine reads and writes no files
  '-sALLOW_MEMORY_GROWTH=1', // 16 MiB to start with, more when a large problem needs it
  '-sMAXIMUM_MEMORY=2147483648', // 2 GiB: pointers stay signed 32-bit in the JavaScript glue
  '-sSTACK_SIZE=1048576', // 1 MiB: about 90 times the deepest use measured
  '-Wl,--stack-first', // ... below the data, so that an overflow traps instead of writing over it
  '-sASSERTIONS=0', // no runtime checks in the glue
  '-sDYNAMIC_EXECUTION=0', // no eval() and no new Function(): works under a strict content security policy
  '-sSUPPORT_LONGJMP=0', // nothing uses setjmp
  '-sINCOMING_MODULE_JS_API=instantiateWasm,locateFile,wasmBinary,print,printErr', // the only factory options
  '-sEXPORTED_RUNTIME_METHODS=[]', // only the embind functions are reached from outside
];

// ---------------------------------------------------------------------------------------------------------
// Small helpers

export class BuildError extends Error {}

function fail(message) {
  throw new BuildError(message);
}

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

/** A text file as it is hashed: with LF line ends, whatever the checkout made of them. */
function sourceText(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function relative(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  if (result.error) fail(`${command} could not be run: ${result.error.message}`);
  return result;
}

function readPins() {
  const pins = JSON.parse(fs.readFileSync(PINS_FILE, 'utf8'));
  const { repository, version, tag, commit } = pins.optimaru ?? {};
  if (!repository || !version || !tag || !/^[0-9a-f]{40}$/.test(commit ?? '') || !pins.emscripten) {
    fail('engine/engine.json must give optimaru.repository, .version, .tag, .commit (40 hex digits) and emscripten');
  }
  return pins;
}

// ---------------------------------------------------------------------------------------------------------
// Modules: engine/src/<module>.json

const MODULE_FIELDS = ['description', 'wrapper', 'includeRoot', 'sources', 'extra'];

function isRelativeInside(text) {
  return typeof text === 'string' && text !== '' && !path.isAbsolute(text) && !text.split(/[\\/]/).includes('..');
}

/** Every module of engine/src, by name. */
export function discoverModules() {
  const modules = [];
  for (const file of fs.readdirSync(SRC_DIR).sort()) {
    if (!file.endsWith('.json')) continue;
    const name = file.slice(0, -'.json'.length);
    const where = `engine/src/${file}`;
    if (!/^[a-z][a-z0-9]*$/.test(name)) fail(`${where}: a module name is lowercase letters and digits`);
    let spec;
    try {
      spec = JSON.parse(fs.readFileSync(path.join(SRC_DIR, file), 'utf8'));
    } catch (error) {
      fail(`${where} is not valid JSON: ${error.message}`);
    }
    for (const key of Object.keys(spec)) {
      if (!MODULE_FIELDS.includes(key)) fail(`${where}: unknown field "${key}" (fields: ${MODULE_FIELDS.join(', ')})`);
    }
    const wrapper = spec.wrapper ?? `${name}.cpp`;
    const extra = spec.extra ?? [];
    // A module on the generic solver alone, which is all headers, has neither.
    const { includeRoot, sources = [] } = spec;
    if (includeRoot !== undefined && !isRelativeInside(includeRoot))
      fail(`${where}: "includeRoot" is the use case's include root in the engine`);
    if (!Array.isArray(sources) || !sources.every(isRelativeInside)) {
      fail(`${where}: "sources" lists the engine's .cpp files the module needs, relative to the engine checkout`);
    }
    if (!Array.isArray(extra) || ![wrapper, ...extra].every(isRelativeInside)) {
      fail(`${where}: "wrapper" and "extra" name files in engine/src`);
    }
    for (const local of [wrapper, ...extra]) {
      if (!fs.existsSync(path.join(SRC_DIR, local))) fail(`${where}: engine/src/${local} does not exist`);
      if (SHARED_FILES.includes(local)) fail(`${where}: ${local} is shared by every module already`);
    }
    modules.push({ name, wrapper, extra, includeRoot, sources });
  }
  return modules;
}

/** The files of this repository a module is built from, relative to engine/src. */
function inputFiles(module) {
  return [...SHARED_FILES, `${module.name}.json`, module.wrapper, ...module.extra];
}

/** The comment at the top of a module's .mjs. */
function banner(module, pins) {
  return [
    `// optimaru play, engine module "${module.name}": the optimaru engine ${pins.optimaru.version}`,
    `// (${pins.optimaru.repository.replace(/\.git$/, '')}, commit ${pins.optimaru.commit}) compiled to`,
    `// WebAssembly with Emscripten ${pins.emscripten}. Generated by engine/build.mjs from engine/src/${module.wrapper}:`,
    '// do not edit. Licenses and notices: LICENSE, NOTICE and THIRD-PARTY-LICENSES of optimaru play.',
    '',
  ].join('\n');
}

/** What follows the module factory in the .mjs: the build it belongs to, checked against the .wasm at load. */
function trailer(buildId) {
  return `export const buildId = ${JSON.stringify(buildId)};\n`;
}

/**
 * The hash over everything in this repository that determines a module's files: its sources, the shared
 * sources, its description, the flags, the pins and what this script adds. The engine's own sources are
 * named by the pinned commit.
 */
export function inputHash(module, pins) {
  const document = {
    format: FORMAT,
    optimaru: { version: pins.optimaru.version, tag: pins.optimaru.tag, commit: pins.optimaru.commit },
    emscripten: pins.emscripten,
    compile: COMPILE_FLAGS,
    link: LINK_FLAGS,
    banner: banner(module, pins),
    trailer: trailer('<build>'),
    files: inputFiles(module).map((file) => ({ file, sha256: sha256(sourceText(path.join(SRC_DIR, file))) })),
  };
  return sha256(JSON.stringify(document));
}

// ---------------------------------------------------------------------------------------------------------
// --check

/** The reasons the modules in `outDir` are not the ones the current sources give; empty when they are. */
export function checkModules(outDir = DEFAULT_OUT_DIR) {
  const pins = readPins();
  const modules = discoverModules();
  const problems = [];
  const rebuild = (name) =>
    `run "npm run engine:build ${name}" (it needs Emscripten ${pins.emscripten}) and commit the files`;
  for (const module of modules) {
    const manifestFile = path.join(outDir, `${module.name}.json`);
    if (!fs.existsSync(manifestFile)) {
      problems.push(`${module.name}: ${relative(manifestFile)} is missing: ${rebuild(module.name)}`);
      continue;
    }
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    if (manifest.inputHash !== inputHash(module, pins)) {
      problems.push(
        `${module.name}: its sources, the flags or the pins changed since ${relative(manifestFile)} was written: ` +
          rebuild(module.name)
      );
      continue;
    }
    for (const suffix of ['mjs', 'wasm']) {
      const file = path.join(outDir, `${module.name}.${suffix}`);
      const recorded = manifest.files?.[`${module.name}.${suffix}`];
      if (!fs.existsSync(file)) {
        problems.push(`${module.name}: ${relative(file)} is missing: ${rebuild(module.name)}`);
      } else if (!recorded || sha256(fs.readFileSync(file)) !== recorded.sha256) {
        problems.push(
          `${module.name}: ${relative(file)} is not the file ${relative(manifestFile)} describes: ${rebuild(module.name)}`
        );
      }
    }
  }
  const names = new Set(modules.map((module) => module.name));
  const built = fs.existsSync(outDir) ? fs.readdirSync(outDir) : [];
  for (const file of built.sort()) {
    const match = /^(.+)\.(json|mjs|wasm)$/.exec(file);
    if (match && !names.has(match[1])) {
      problems.push(`${relative(path.join(outDir, file))} belongs to no module of engine/src: delete it`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------------------------------------
// The engine source

function git(checkout, args) {
  return run('git', ['-C', checkout, ...args]);
}

/** Makes sure `checkout` holds the pinned release, unmodified: cloned when missing, refused when different. */
function ensureCheckout(checkout, pins) {
  const { repository, tag, commit, version } = pins.optimaru;
  if (!fs.existsSync(path.join(checkout, '.git'))) {
    if (fs.existsSync(checkout) && fs.readdirSync(checkout).length > 0) {
      fail(`${checkout} exists and is not a git checkout: move it away, or pass --checkout <dir>`);
    }
    console.log(`Cloning optimaru ${tag} into ${relative(checkout)} ...`);
    fs.mkdirSync(path.dirname(checkout), { recursive: true });
    const quiet = ['-c', 'advice.detachedHead=false', 'clone', '--quiet'];
    const clone = run('git', [...quiet, '--depth', '1', '--branch', tag, repository, checkout], {
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    if (clone.status !== 0) fail(`git clone of ${repository} at ${tag} failed`);
  }
  const head = git(checkout, ['rev-parse', 'HEAD']);
  if (head.status !== 0) fail(`${checkout} is not a git checkout: ${head.stderr.trim()}`);
  if (head.stdout.trim() !== commit) {
    fail(
      `${relative(checkout)} is at commit ${head.stdout.trim()}, but engine/engine.json pins optimaru ${version} ` +
        `(${tag}, commit ${commit}). Check out that tag there, or delete the folder to have it cloned again.`
    );
  }
  // The modules are built from unmodified sources (NOTICE says so). A stray header would also be picked up by
  // the engine's own extension points (__has_include), so files that do not belong are refused as well.
  const status = git(checkout, ['status', '--porcelain', '--untracked-files=all']);
  if (status.status !== 0) fail(`git status failed in ${checkout}: ${status.stderr.trim()}`);
  if (status.stdout.trim() !== '') {
    fail(
      `${relative(checkout)} has changes or files that are not part of optimaru ${version}:\n${status.stdout.trimEnd()}\n` +
        'The modules are built from unmodified sources: restore the checkout (git checkout . && git clean -fd there).'
    );
  }
}

// ---------------------------------------------------------------------------------------------------------
// Emscripten

function executable(name) {
  return process.platform === 'win32' ? `${name}.bat` : name;
}

/** The environment em++ needs when it lives in an emsdk folder that was not activated in this shell. */
function emscriptenEnvironment(compiler) {
  const env = { ...process.env };
  const sdk = path.resolve(path.dirname(compiler), '..', '..');
  if (path.basename(path.dirname(compiler)) !== 'emscripten' || !fs.existsSync(path.join(sdk, 'emsdk.py'))) return env;
  const firstIn = (folder, ...rest) => {
    const base = path.join(sdk, folder);
    if (!fs.existsSync(base)) return undefined;
    for (const entry of fs.readdirSync(base).sort()) {
      const file = path.join(base, entry, ...rest);
      if (fs.existsSync(file)) return file;
    }
    return undefined;
  };
  env.EMSDK ??= sdk;
  const python = firstIn('python', 'bin', 'python3') ?? firstIn('python', 'python.exe');
  const node = firstIn('node', 'bin', 'node') ?? firstIn('node', 'bin', 'node.exe');
  if (python) env.EMSDK_PYTHON ??= python;
  if (node) env.EMSDK_NODE ??= node;
  if (fs.existsSync(path.join(sdk, '.emscripten'))) env.EM_CONFIG ??= path.join(sdk, '.emscripten');
  return env;
}

/**
 * em++ of the pinned version: the first of $EMSDK, PATH and ~/.cache/emsdk that has it. A build of the same
 * number that is not the release (a distribution's "-git" build, with its own LLVM) is not accepted either.
 */
export function findEmscripten(pins) {
  const candidates = [];
  const add = (from, file) => {
    if (fs.existsSync(file) && !candidates.some((candidate) => candidate.file === file))
      candidates.push({ from, file });
  };
  if (process.env.EMSDK) add('$EMSDK', path.join(process.env.EMSDK, 'upstream', 'emscripten', executable('em++')));
  for (const folder of (process.env.PATH ?? '').split(path.delimiter)) {
    if (folder) add('PATH', path.join(folder, executable('em++')));
  }
  add('~/.cache/emsdk', path.join(os.homedir(), '.cache', 'emsdk', 'upstream', 'emscripten', executable('em++')));

  const seen = [];
  for (const { from, file } of candidates) {
    const env = emscriptenEnvironment(file);
    const result = spawnSync(file, ['--version'], { encoding: 'utf8', env });
    const line = (result.stdout ?? '').split('\n')[0];
    const match = /\) (\d+\.\d+\.\d+)(\S*)(?: \(([0-9a-f]{40})\))?/.exec(line);
    if (result.status !== 0 || !match) {
      seen.push(`  ${file} (${from}): could not report a version`);
      continue;
    }
    const [, number, suffix, revision] = match;
    if (number === pins.emscripten && suffix === '') {
      return { compiler: file, env, version: number, revision: revision ?? null };
    }
    seen.push(`  ${file} (${from}): ${number}${suffix}`);
  }
  fail(
    `Emscripten ${pins.emscripten} (the release pinned in engine/engine.json) was not found.\n` +
      (seen.length > 0
        ? `Found instead:\n${seen.join('\n')}\n`
        : 'No em++ in $EMSDK, on PATH or in ~/.cache/emsdk.\n') +
      `Install it with emsdk (emsdk install ${pins.emscripten} && emsdk activate ${pins.emscripten}) and either run its ` +
      'emsdk_env script in this shell or set EMSDK to its folder. A committed module never needs this: only a rebuild does.'
  );
}

/** Runs a command, collecting its output; resolves with what it printed, rejects with a BuildError. */
export function execute(command, args, env, verbose, label) {
  if (verbose) console.log(`+ ${[command, ...args].join(' ')}`);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', (error) => reject(new BuildError(`${label}: ${command} could not be run: ${error.message}`)));
    child.on('close', (code) => {
      if (code === 0) resolve(output);
      else reject(new BuildError(`${label} failed (exit ${code}):\n${[command, ...args].join(' ')}\n${output}`));
    });
  });
}

/** Runs the tasks, at most `limit` at once; stops starting new ones after the first failure. */
export async function pool(tasks, limit) {
  let next = 0;
  let failure = null;
  const worker = async () => {
    while (next < tasks.length && !failure) {
      const task = tasks[next++];
      try {
        await task();
      } catch (error) {
        failure ??= error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, tasks.length)) }, worker));
  if (failure) throw failure;
}

export function sizes(file) {
  const data = fs.readFileSync(file);
  return {
    bytes: data.length,
    gzip: zlib.gzipSync(data, { level: 9 }).length,
    brotli: zlib.brotliCompressSync(data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
    sha256: sha256(data),
  };
}

/** The runtime libraries the linker took code from, read off its map: libc, libc++, ... */
export function linkedLibraries(mapFile) {
  const libraries = new Set();
  for (const match of fs.readFileSync(mapFile, 'utf8').matchAll(/([\w+.-]+)\.a\(/g)) libraries.add(match[1]);
  return [...libraries].sort();
}

async function build(names, options) {
  const pins = readPins();
  const modules = discoverModules();
  const unknown = names.filter((name) => !modules.some((module) => module.name === name));
  if (unknown.length > 0) {
    fail(`No such module: ${unknown.join(', ')} (engine/src has: ${modules.map((module) => module.name).join(', ')})`);
  }
  const selected = names.length > 0 ? modules.filter((module) => names.includes(module.name)) : modules;
  if (selected.length === 0) fail('engine/src describes no module');

  ensureCheckout(options.checkout, pins);
  const { compiler, env, revision } = findEmscripten(pins);
  for (const module of selected) {
    for (const file of [module.includeRoot, ...module.sources].filter(Boolean)) {
      if (!fs.existsSync(path.join(options.checkout, file))) {
        fail(`engine/src/${module.name}.json: ${file} does not exist in optimaru ${pins.optimaru.version}`);
      }
    }
  }
  console.log(
    `optimaru ${pins.optimaru.version} (${pins.optimaru.commit.slice(0, 7)}), Emscripten ${pins.emscripten}` +
      `${revision ? ` (${revision.slice(0, 7)})` : ''}: ${selected.map((module) => module.name).join(', ')}`
  );

  // The same bytes wherever the repository and the engine checkout are: no absolute path reaches the output.
  const pathFlags = [`-ffile-prefix-map=${options.checkout}=optimaru`, `-ffile-prefix-map=${ROOT}=play`];
  const started = Date.now();
  const compiles = [];
  const plans = selected.map((module) => {
    const buildId = inputHash(module, pins);
    const work = path.join(WORK_DIR, module.name);
    fs.rmSync(work, { recursive: true, force: true });
    fs.mkdirSync(work, { recursive: true });
    const includes = [`-I${path.join(SRC_DIR, 'ext')}`, `-I${path.join(options.checkout, 'core')}`];
    if (module.includeRoot) includes.push(`-I${path.join(options.checkout, module.includeRoot)}`);
    const wrapper = path.join(SRC_DIR, module.wrapper);
    const identity = [
      `-DPLAY_MODULE="${module.name}"`,
      `-DPLAY_ENGINE_VERSION="${pins.optimaru.version}"`,
      `-DPLAY_ENGINE_COMMIT="${pins.optimaru.commit}"`,
      `-DPLAY_EMSCRIPTEN_VERSION="${pins.emscripten}"`,
      `-DPLAY_BUILD_ID="${buildId}"`,
    ];
    const units = [
      // The wrapper is this repository's code: a warning in it is an error.
      { source: wrapper, extra: [...identity, '-Werror'] },
      ...module.sources.map((source) => ({ source: path.join(options.checkout, source), extra: [] })),
    ];
    const objects = units.map((unit, index) => path.join(work, `${index}-${path.basename(unit.source)}.o`));
    units.forEach((unit, index) => {
      compiles.push(async () => {
        const args = [
          ...COMPILE_FLAGS,
          ...pathFlags,
          ...includes,
          ...unit.extra,
          '-c',
          unit.source,
          '-o',
          objects[index],
        ];
        const output = await execute(
          compiler,
          args,
          env,
          options.verbose,
          `${module.name}: compiling ${path.basename(unit.source)}`
        );
        if (output.trim() !== '') console.log(`${module.name}: ${path.basename(unit.source)}:\n${output.trimEnd()}`);
      });
    });
    return { module, buildId, work, objects };
  });
  await pool(compiles, options.jobs);

  await pool(
    plans.map(({ module, buildId, work, objects }) => async () => {
      const bannerFile = path.join(work, 'banner.js');
      const trailerFile = path.join(work, 'trailer.js');
      const mapFile = path.join(work, `${module.name}.map`);
      fs.writeFileSync(bannerFile, banner(module, pins));
      fs.writeFileSync(trailerFile, trailer(buildId));
      const target = path.join(work, `${module.name}.mjs`);
      const args = [
        ...objects,
        ...LINK_FLAGS,
        `-Wl,--Map=${mapFile}`,
        '--extern-pre-js',
        bannerFile,
        '--extern-post-js',
        trailerFile,
        '-o',
        target,
      ];
      const output = await execute(compiler, args, env, options.verbose, `${module.name}: linking`);
      if (output.trim() !== '') console.log(`${module.name}: link:\n${output.trimEnd()}`);
    }),
    options.jobs
  );

  fs.mkdirSync(options.out, { recursive: true });
  for (const { module, buildId, work } of plans) {
    const files = {};
    for (const suffix of ['mjs', 'wasm']) {
      const name = `${module.name}.${suffix}`;
      fs.copyFileSync(path.join(work, name), path.join(options.out, name));
      fs.chmodSync(path.join(options.out, name), 0o644); // the linker marks a .wasm executable
      files[name] = sizes(path.join(options.out, name));
    }
    const manifest = {
      module: module.name,
      optimaru: { version: pins.optimaru.version, tag: pins.optimaru.tag, commit: pins.optimaru.commit },
      emscripten: { version: pins.emscripten, revision },
      inputHash: buildId,
      flags: { compile: COMPILE_FLAGS, link: LINK_FLAGS },
      sources: { wrapper: [module.wrapper, ...module.extra], shared: SHARED_FILES, engine: module.sources },
      runtimeLibraries: linkedLibraries(path.join(work, `${module.name}.map`)),
      files,
    };
    fs.writeFileSync(path.join(options.out, `${module.name}.json`), `${JSON.stringify(manifest, null, 2)}\n`);
    const wasm = files[`${module.name}.wasm`];
    const glue = files[`${module.name}.mjs`];
    console.log(
      `${module.name}: wasm ${wasm.bytes} bytes (gzip ${wasm.gzip}, brotli ${wasm.brotli}), ` +
        `mjs ${glue.bytes} bytes (gzip ${glue.gzip}) -> ${relative(options.out)}/`
    );
  }
  console.log(
    `Built ${plans.length} module${plans.length === 1 ? '' : 's'} in ${((Date.now() - started) / 1000).toFixed(1)} s.`
  );
}

// ---------------------------------------------------------------------------------------------------------
// Command line

function parseArguments(argv) {
  const options = {
    check: false,
    list: false,
    verbose: false,
    jobs: os.availableParallelism(),
    checkout: DEFAULT_CHECKOUT,
    out: DEFAULT_OUT_DIR,
  };
  const names = [];
  for (let i = 0; i < argv.length; i++) {
    const argument = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) fail(`${argument} needs a value`);
      return argv[++i];
    };
    if (argument === '--check') options.check = true;
    else if (argument === '--list') options.list = true;
    else if (argument === '--verbose') options.verbose = true;
    else if (argument === '--jobs') {
      options.jobs = Number(value());
      if (!Number.isInteger(options.jobs) || options.jobs < 1) fail('--jobs needs a whole number, 1 or more');
    } else if (argument === '--checkout') options.checkout = path.resolve(value());
    else if (argument === '--out') options.out = path.resolve(value());
    else if (argument.startsWith('-')) fail(`Unknown option ${argument} (see the top of engine/build.mjs)`);
    else names.push(argument);
  }
  return { options, names };
}

async function main(argv) {
  const { options, names } = parseArguments(argv);
  if (options.list) {
    for (const module of discoverModules()) console.log(module.name);
    return;
  }
  if (options.check) {
    if (names.length > 0) fail('--check looks at every module: give no names');
    const problems = checkModules(options.out);
    if (problems.length > 0)
      fail(`The engine modules are not up to date:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    const count = discoverModules().length;
    console.log(`${count} engine module${count === 1 ? '' : 's'} up to date with engine/src.`);
    return;
  }
  await build(names, options);
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof BuildError ? error.message : error);
    process.exitCode = 1;
  });
}
