// The runs of the Lab with the real engine (public/engine/routing.wasm, in this process), on step limits, so every run
// here is the same on every machine: what it hands over against the checker, on both conventions and at odd sizes.
import { describe, expect, it } from 'vitest';
import { createNodeEngine } from '@/lib/engine/node';
import { baseline } from '../baseline.ts';
import { check } from '../check.ts';
import { bestKnownFor } from '../data/bks.ts';
import { findInstance } from '../data/catalog.ts';
import type { Instance } from '../instance.ts';
import { parseInstance } from '../instance.ts';
import { buildProblem } from '../problem.ts';
import type { Rules } from '../rules.ts';
import { rulesForSet, tenthsRules, xtwRules } from '../rules.ts';
import { hasFiles, missing, readCorpus } from '../testing/corpus.ts';
import { randomSample, writeClassic, writeXtw } from '../testing/samples.ts';
import { createDrive } from './drive.ts';
import type { DriveAnswer, DriveOutcome, DriveProgress, DriveRequest } from './types.ts';

const engine = createNodeEngine();
/** Far beyond what any run here takes, so only the step limit ends it. */
const timeLimitMs = 600_000;

interface Heard {
  answers: DriveAnswer[];
  progress: DriveProgress[];
  outcome: DriveOutcome;
}

async function run(
  instance: Instance,
  rules: Rules,
  request: Omit<DriveRequest, 'problem' | 'timeLimitMs'>
): Promise<Heard> {
  const problem = buildProblem(instance, rules);
  const answers: DriveAnswer[] = [];
  const progress: DriveProgress[] = [];
  const drive = createDrive({ engine: () => engine, now: () => performance.now() });
  const outcome = await drive(
    { problem, timeLimitMs, ...request },
    { onAnswer: (answer) => answers.push(answer), onProgress: (event) => progress.push(event) }
  ).result;

  // Whatever the run is about: every answer passes the checker with the number it claims, and is better than the last.
  for (const [k, { routes, distance }] of answers.entries()) {
    const checked = check(instance, rules, routes);
    expect(checked).toMatchObject({ feasible: true, distance, emptyRoutes: 0 });
    if (k > 0) {
      const before = answers[k - 1];
      const last = { routes: before.routes.length, distance: before.distance };
      expect(rules.compare(checked, last)).toBeLessThan(0);
    }
  }
  expect(outcome.answer).toEqual(answers.at(-1) ?? null);
  const steps = progress.map((event) => event.steps);
  expect(steps).toEqual([...steps].sort((a, b) => a - b));
  if (request.stepLimit !== undefined) expect(outcome.steps).toBeLessThanOrEqual(request.stepLimit);
  return { answers, progress, outcome };
}

const story = ({ answers }: Heard): unknown => answers.map(({ routes, distance, phase }) => [routes, distance, phase]);
const count = (heard: Heard): number | undefined => heard.outcome.answer?.routes.length;

describe('a run with the real engine', () => {
  // The baseline has seven routes here, the insertion heuristic six, and the engine finds a plan with five.
  const instance = parseInstance(writeXtw(randomSample('drive/xtw/40/10', 40)));

  it('comes down in routes, then in distance, and is the same run for the same seed and step limit', async () => {
    const first = await run(instance, xtwRules, { stepLimit: 3000, seed: 3 });
    const steps = first.answers.map(({ routes, phase }) => `${phase} ${routes.length}`);
    expect([...new Set(steps)]).toEqual(['start 7', 'start 6', 'routes 5', 'distance 5']);
    expect(first.outcome).toMatchObject({ status: 'finished', steps: 3000 });

    const second = await run(instance, xtwRules, { stepLimit: 3000, seed: 3 });
    expect(story(second)).toEqual(story(first));
    const other = await run(instance, xtwRules, { stepLimit: 3000, seed: 4 });
    expect(story(other)).not.toEqual(story(first));
  });

  it('starts from an answer that is given and never ends below it', async () => {
    const good = (await run(instance, xtwRules, { stepLimit: 3000, seed: 3 })).outcome.answer!;
    const again = await run(instance, xtwRules, { stepLimit: 1000, seed: 9, start: good.routes });
    expect(again.answers[0]).toMatchObject({ routes: good.routes, distance: good.distance, phase: 'start' });
    expect(again.outcome).not.toHaveProperty('startRefused');
  });

  it('keeps to the vehicles there are where distance alone counts', async () => {
    const sample = randomSample('drive/xtw/40/9', 40, { vehicles: 40 });
    const free = parseInstance(writeClassic(sample));
    const roomy = await run(free, tenthsRules, { stepLimit: 2000 });
    expect(new Set(roomy.answers.map(({ phase }) => phase))).toEqual(new Set(['start', 'distance']));

    // A vehicle fewer than either of the first plans needs: the first plan that fits is the first answer.
    const tight = parseInstance(writeClassic({ ...sample, vehicles: 7 }));
    expect(baseline(buildProblem(tight, tenthsRules))).toHaveLength(8);
    const heard = await run(tight, tenthsRules, { stepLimit: 4000 });
    expect(heard.answers[0].phase).toBe('routes');
    expect(heard.answers.every(({ routes }) => routes.length <= 7)).toBe(true);
    expect(heard.outcome.answer?.phase).toBe('distance');
  });

  it.each([1, 2, 3])('takes an instance of %i customers', async (customers) => {
    for (const rules of [xtwRules, tenthsRules]) {
      const sample = randomSample(`drive/tiny/${customers}`, customers, { vehicles: customers });
      const tiny = parseInstance(rules === xtwRules ? writeXtw(sample) : writeClassic(sample));
      const heard = await run(tiny, rules, { stepLimit: 200 });
      expect(heard.outcome.status).toBe('finished');
      expect(heard.outcome.answer).not.toBeNull();
    }
  });

  it('has nothing to search for when a customer cannot be served', async () => {
    const sample = randomSample('drive/heavy', 20);
    sample.nodes[7].demand = sample.capacity + 1;
    const heard = await run(parseInstance(writeXtw(sample)), xtwRules, { stepLimit: 1000 });
    expect(heard.outcome).toMatchObject({ status: 'finished', answer: null, steps: 0 });
  });

  it('takes distances so large that lateness cannot be counted', async () => {
    // Up to about 600,000 per leg: 60 times that, for every leg of a plan, is beyond the engine's score.
    const far = randomSample('drive/far', 60);
    const nodes = far.nodes.map((node) => ({
      ...node,
      x: node.x * 4000,
      y: node.y * 4000,
      ready: node.ready * 4000,
      due: node.due * 4000,
      service: node.service * 4000,
    }));
    const heard = await run(parseInstance(writeXtw({ ...far, nodes })), xtwRules, { stepLimit: 4000 });
    expect(heard.outcome.status).toBe('finished');
    expect(count(heard)).toBeLessThan(heard.answers[0].routes.length);
  });

  it('stops at a time limit, close to it', async () => {
    const began = performance.now();
    const problem = buildProblem(instance, xtwRules);
    const drive = createDrive({ engine: () => engine, now: () => performance.now() });
    const outcome = await drive({ problem, timeLimitMs: 400 }).result;
    expect(outcome.status).toBe('finished');
    // The engine's clock and this one may disagree by a fraction of a millisecond.
    expect(outcome.elapsedMs).toBeGreaterThanOrEqual(399);
    expect(performance.now() - began).toBeGreaterThanOrEqual(399);
  });

  it('can be stopped from a callback, in either search', async () => {
    for (const at of ['routes', 'distance'] as const) {
      const problem = buildProblem(instance, xtwRules);
      let heardAfter = 0;
      let stopped = false;
      const handle = createDrive({ engine: () => engine, now: () => performance.now() })(
        { problem, timeLimitMs, stepLimit: 3000, seed: 3 },
        {
          onAnswer: ({ phase }) => {
            if (stopped) heardAfter += 1;
            if (phase !== at) return;
            stopped = true;
            handle.stop();
          },
        }
      );
      const outcome = await handle.result;
      expect(outcome.status).toBe('stopped');
      expect(outcome.answer?.phase).toBe(at);
      expect(outcome.steps).toBeLessThan(3000);
      expect(heardAfter).toBe(0);
    }
  });
});

describe('on published instances', () => {
  const files = ['XTW-n101', 'XTW-n181', 'R101'].map((name) => findInstance(name)!);
  const present = hasFiles(files, 'instance');

  it.skipIf(missing(present, 'the runs on XTW-n101, XTW-n181 and R101'))(
    'gets the number of routes of the best known within a few thousand steps, and close in distance',
    async () => {
      for (const entry of files) {
        const instance = parseInstance(readCorpus(entry, 'instance'));
        const rules = rulesForSet(entry.set);
        const known = bestKnownFor(instance, rules)!;
        const { outcome } = await run(instance, rules, { stepLimit: 4000, seed: 1 });
        if (entry.set === 'xtw') expect(outcome.answer!.routes).toHaveLength(known.routes);
        expect(outcome.answer!.distance / known.distance).toBeLessThan(1.15);
      }
    }
  );
});
