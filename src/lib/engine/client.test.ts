// The site's client (client.ts) with its own worker (worker.ts) and the real routing module, on worker threads of
// Node in place of Web Workers. What only a browser can show is on /engine-check/ (tests/e2e/engine.spec.ts).
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { checkModule, clientChecks, fingerprint } from './check.ts';
import type { ClientEnvironment, ModuleFiles } from './client.ts';
import { createClientEngine } from './client.ts';
import { createNodeEngine } from './node.ts';
import sample from './samples/routing.ts';
import type { EngineModuleId, RoutingProblem, SolveOptions } from './types.ts';
import { EngineError } from './types.ts';

const engineDirectory = fileURLToPath(new URL('../../../public/engine/', import.meta.url));
const { problem, options } = sample;
/** Runs until it is stopped. */
const endless: SolveOptions<never> = { timeLimitMs: 60_000, seed: 1 };

/** The two names worker.ts knows of its surroundings, on a worker thread. */
const threadCode = `
  const { parentPort } = require('node:worker_threads');
  globalThis.self = {
    postMessage: (message) => parentPort.postMessage(message),
    addEventListener: (type, listener) => parentPort.on('message', (data) => listener({ data })),
  };
  import(${JSON.stringify(new URL('./worker.ts', import.meta.url).href)});
`;

let expected = '';
let scratch = '';
/** The environments of a test: their workers end with it. */
let threads: Worker[] = [];

beforeAll(async () => {
  expected = fingerprint(await createNodeEngine().solve('routing', problem, options).result);
  scratch = await mkdtemp(path.join(os.tmpdir(), 'optimaru-play-client-'));
});
afterEach(async () => {
  await Promise.all(threads.map((thread) => thread.terminate()));
  threads = [];
});
afterAll(() => rm(scratch, { recursive: true, force: true }));

function filesIn(directory: string, module: string): ModuleFiles {
  const file = path.join(directory, module);
  return {
    glue: pathToFileURL(`${file}.mjs`).href,
    wasm: readFile(`${file}.wasm`).then((bytes) => WebAssembly.compile(bytes)),
  };
}

/** An engine on worker threads, and what a test wants to know of its pool. */
function setUp(changes: Partial<ClientEnvironment> = {}) {
  const pool = { started: 0, alive: 0, most: 0, kill: (_index: number) => {} };
  const died: ((why: string) => void)[] = [];
  pool.kill = (index) => died[index]!('it was killed by the test');
  const engine = createClientEngine({
    startWorker(events) {
      const thread = new Worker(threadCode, { eval: true });
      threads.push(thread);
      died.push(events.died);
      pool.started += 1;
      pool.alive += 1;
      pool.most = Math.max(pool.most, pool.alive);
      thread.on('message', events.message);
      thread.on('error', (error) => events.died((error as Error).message));
      return {
        post: (message) => thread.postMessage(message),
        terminate() {
          pool.alive -= 1;
          void thread.terminate();
        },
      };
    },
    fetchModule: (module: EngineModuleId) => filesIn(engineDirectory, module),
    maxWorkers: 3,
    ...changes,
  });
  return { engine, pool };
}

async function errorOf(result: Promise<unknown>): Promise<EngineError> {
  const problem = await result.then(
    () => null,
    (error: unknown) => error
  );
  expect(problem).toBeInstanceOf(EngineError);
  return problem as EngineError;
}

describe('the engine client', () => {
  it('gives the answers the module gives in-process', async () => {
    const { engine } = setUp();
    const check = await checkModule(engine, 'routing', sample);
    expect(check.fingerprint).toBe(expected);
    expect(check.engineVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it.each(clientChecks(setUp().engine, 'routing', sample).map(({ name }) => name))(
    'keeps its promise: %s',
    async (name) => {
      const { engine } = setUp();
      const check = clientChecks(engine, 'routing', sample).find((one) => one.name === name)!;
      expect(await check.run()).not.toBe('');
    }
  );

  it('uses one worker for solves that follow each other', async () => {
    const { engine, pool } = setUp();
    await engine.preload('routing');
    for (let i = 0; i < 3; i++)
      expect(fingerprint(await engine.solve('routing', problem, options).result)).toBe(expected);
    const everybody = Array.from({ length: problem.nodeCount - 1 }, (_, i) => i + 1);
    expect((await engine.score('routing', problem, { routes: [], unassigned: everybody })).medium).toBe(-24);
    expect(pool.started).toBe(1);
  });

  it.each([1, 2])('with room for %i workers never runs more, and serves what waits in order', async (maxWorkers) => {
    const { engine, pool } = setUp({ maxWorkers });
    const done: number[] = [];
    const handles = [0, 1, 2, 3, 4].map((i) => {
      const handle = engine.solve('routing', problem, { ...options, seed: i });
      handle.result.then(
        () => done.push(i),
        () => {}
      );
      return handle;
    });
    // One that waits is called off; it never takes a worker.
    handles[3]!.cancel();
    expect((await errorOf(handles[3]!.result)).reason).toBe('cancelled');
    const results = await Promise.all([0, 1, 2, 4].map((i) => handles[i]!.result));
    expect(pool.most).toBe(maxWorkers);
    expect(pool.started).toBe(maxWorkers);
    if (maxWorkers === 1) expect(done).toEqual([0, 1, 2, 4]);
    expect(done.at(-1) === 0).toBe(false);
    expect(fingerprint(results[1]!)).toBe(expected);
  });

  it('ends the worker of a solve that is cancelled, and only that one', async () => {
    const { engine, pool } = setUp();
    const other = engine.solve('routing', problem, options);
    let calls = 0;
    const handle = engine.solve('routing', problem, endless, () => {
      calls += 1;
      if (calls === 2) handle.cancel();
    });
    const result = await handle.result;
    expect(result.cancelled).toBe(true);
    expect(result.reproducible).toBe(false);
    expect(result.bests).toHaveLength(2);
    expect(result.solution).toEqual(result.bests[1]!.solution);
    expect(result.steps).toBeGreaterThanOrEqual(result.bests[1]!.step);
    handle.cancel(); // again, and after the end: nothing happens
    expect(fingerprint(await other.result)).toBe(expected);
    await engine.solve('routing', problem, options).result;
    expect(calls).toBe(2);
    expect(pool.alive).toBeLessThanOrEqual(2);
  });

  it("gives a callback's own error back, and ends the solve", async () => {
    const { engine, pool } = setUp();
    const mistake = new Error('a mistake of the page');
    const fail = (): never => {
      throw mistake;
    };
    await expect(engine.solve('routing', problem, endless, fail).result).rejects.toBe(mistake);
    await expect(engine.solve('routing', problem, endless, undefined, fail).result).rejects.toBe(mistake);
    expect(pool.alive).toBe(0);
    expect(fingerprint(await engine.solve('routing', problem, options).result)).toBe(expected);
  });

  it('refuses what it cannot send to a worker, and keeps the worker', async () => {
    const { engine, pool } = setUp();
    const unsendable = { ...problem, capacity: () => 45 } as unknown as RoutingProblem;
    expect((await errorOf(engine.solve('routing', unsendable, options).result)).reason).toBe('refused');
    expect((await errorOf(engine.score('routing', unsendable, { routes: [], unassigned: [] }))).reason).toBe('refused');
    expect(fingerprint(await engine.solve('routing', problem, options).result)).toBe(expected);
    expect(pool.started).toBe(1);
  });

  it('recovers from a worker that dies', async () => {
    const { engine, pool } = setUp();
    const handle = engine.solve('routing', problem, endless, () => pool.kill(0));
    const error = await errorOf(handle.result);
    expect(error.reason).toBe('unavailable');
    expect(error.message).toMatch(/killed by the test/);
    expect(fingerprint(await engine.solve('routing', problem, options).result)).toBe(expected);
    expect(pool.started).toBe(2);
  });

  it('says so when no worker can be started', async () => {
    const { engine } = setUp({
      startWorker() {
        throw new Error('workers are forbidden here');
      },
    });
    const error = await errorOf(engine.solve('routing', problem, options).result);
    expect(error.reason).toBe('unavailable');
    expect(error.message).toMatch(/workers are forbidden here/);
  });

  describe('loading a module', () => {
    it('fails with the reason, and is tried again by the next call', async () => {
      const attempts: number[] = [];
      const { engine } = setUp({
        fetchModule(module, attempt) {
          attempts.push(attempt);
          if (attempts.length === 1) throw new Error('this site has no such module');
          if (attempts.length === 2)
            return { ...filesIn(engineDirectory, module), wasm: Promise.reject(new Error('offline')) };
          if (attempts.length === 3)
            return { ...filesIn(engineDirectory, module), glue: 'file:///nowhere/routing.mjs' };
          return filesIn(engineDirectory, module);
        },
      });
      for (const why of [/no such module/, /offline/, /nowhere/]) {
        const error = await errorOf(engine.preload('routing'));
        expect(error.reason).toBe('unavailable');
        expect(error.message).toMatch(/^The engine module "routing" could not be loaded: /);
        expect(error.message).toMatch(why);
      }
      expect(fingerprint(await engine.solve('routing', problem, options).result)).toBe(expected);
      // Each failure is counted, so that the browser's caches can be passed by.
      expect(attempts).toEqual([0, 1, 2, 3]);
    });

    it('fetches both files again when they are of different builds', async () => {
      const glue = await readFile(path.join(engineDirectory, 'routing.mjs'), 'utf8');
      const stale = glue.replace(/buildId = "[0-9a-f]{64}"/, `buildId = "${'0'.repeat(64)}"`);
      expect(stale).not.toBe(glue);
      await writeFile(path.join(scratch, 'routing.mjs'), stale);
      await copyFile(path.join(engineDirectory, 'routing.wasm'), path.join(scratch, 'routing.wasm'));

      const attempts: number[] = [];
      const { engine } = setUp({
        fetchModule(module, attempt) {
          attempts.push(attempt);
          return filesIn(attempt === 0 ? scratch : engineDirectory, module);
        },
      });
      expect(fingerprint(await engine.solve('routing', problem, options).result)).toBe(expected);
      expect(attempts).toEqual([0, 1]);

      // Once is enough: files that never fit are reported.
      const { engine: hopeless } = setUp({ fetchModule: (module) => filesIn(scratch, module) });
      const error = await errorOf(hopeless.solve('routing', problem, options).result);
      expect(error.reason).toBe('unavailable');
      expect(error.message).toMatch(/of different builds/);
    });

    it('takes a new instance after a fault in the module', async () => {
      const faulty = path.join(scratch, 'faulty.mjs');
      await writeFile(
        faulty,
        `let instances = 0;
         export const buildId = 'faulty';
         export default async () => {
           const own = ++instances;
           return {
             version: () => ({ module: 'routing', engine: '0.0.0', commit: '', emscripten: '', build: 'faulty' }),
             solve() { throw new WebAssembly.RuntimeError('unreachable'); },
             score: () => ({ score: { hard: 0, medium: 0, soft: own } }),
           };
         };`
      );
      const wasm = filesIn(engineDirectory, 'routing').wasm;
      const { engine, pool } = setUp({ fetchModule: () => ({ glue: pathToFileURL(faulty).href, wasm }) });
      const nothing = { routes: [], unassigned: [] };
      expect((await engine.score('routing', problem, nothing)).soft).toBe(1);
      const error = await errorOf(engine.solve('routing', problem, options).result);
      expect(error.reason).toBe('unavailable');
      expect(error.message).toMatch(/stopped with a fault: unreachable/);
      expect((await engine.score('routing', problem, nothing)).soft).toBe(2);
      expect(pool.started).toBe(1);
    });
  });
});
