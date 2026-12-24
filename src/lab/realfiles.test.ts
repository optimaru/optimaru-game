// The acceptance test of the Lab's data layer: every published best-known solution, replayed.
//
// The published files are not part of this repository. This suite reads them from .cache/instances/ (what fills it:
// src/lab/tools/corpus.mjs; docs/lab-data.md, "The real files") and skips itself where they are missing. It holds the
// parsers, the rules, the checker, the solution writer, the baseline, the catalogue and the snapshot to the files
// and pages as they were published, and prints the numbers it finds (vitest run --reporter=verbose shows them).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  baseline,
  baselineSource,
  bestKnown,
  bestKnownFor,
  bksSnapshot,
  buildProblem,
  catalogSets,
  check,
  chooseRules,
  compareOutcomes,
  costAgreement,
  formatSolution,
  parseInstance,
  parseSolution,
  rulesForSet,
  setActivity,
} from './index.ts';
import type { CatalogEntry, Instance, Problem, SetId } from './index.ts';
import { parseHistoryPage, parseInstanceTable } from './data/cvrplib-html.ts';
import { setOfTableName } from './data/snapshot.ts';
import { CORPUS, entriesOf, hasFiles, missing, readCorpus } from './testing/corpus.ts';

const all = entriesOf();
const classics = entriesOf('solomon', 'homberger');
const table = path.join(CORPUS, 'pages', 'table.html');
const history = (entry: CatalogEntry): string => path.join(CORPUS, 'history', `${entry.cvrplibId}.html`);

const parsed = new Map<string, Instance>();
/** The published file, parsed under a name that says nothing. */
function published(entry: CatalogEntry): Instance {
  let instance = parsed.get(entry.name);
  if (instance === undefined) {
    instance = parseInstance(readCorpus(entry, 'instance'), { fileName: 'upload.txt' });
    parsed.set(entry.name, instance);
  }
  return instance;
}

/** What a mismatch most likely means once the numbers of a file and of the snapshot part. */
const OUT_OF_STEP =
  'the solution files and src/lab/data/bks.json are of different days: node scripts/update-bks.mjs brings both up to date';

const perSet = <T>(make: () => T): Record<SetId, T> => ({ xtw: make(), solomon: make(), homberger: make() });

describe.skipIf(missing(hasFiles(all, 'instance', 'solution'), 'the replay of the 456 best-known solutions'))(
  'the published files (.cache/instances/)',
  { timeout: 600_000 },
  () => {
    it('are recognised by their data, with their set’s rules, and parse without a warning', () => {
      const wrong: string[] = [];
      for (const entry of all) {
        const instance = published(entry);
        const { rules, reason } = chooseRules(instance);
        if (
          instance.name !== entry.name ||
          instance.set !== entry.set ||
          instance.n !== entry.customers ||
          instance.fingerprint !== entry.fingerprint ||
          instance.warnings.length > 0 ||
          (instance.vehicles === null) !== (entry.set === 'xtw') ||
          rules !== rulesForSet(entry.set) ||
          reason !== 'published'
        ) {
          wrong.push(entry.name);
        }
      }
      expect(wrong).toEqual([]);
      console.info(`recognised ${all.length} of ${all.length} published files`);
    });

    it('their best-known solutions are feasible, with exactly the routes and the cost they are published with', () => {
      const wrong: string[] = [];
      const apart: string[] = [];
      const replayed = perSet(() => 0);
      const mostRoutes = perSet(() => 0);
      let fleetBinds = 0;
      for (const entry of all) {
        const instance = published(entry);
        const rules = rulesForSet(entry.set);
        const solution = parseSolution(readCorpus(entry, 'solution'));
        const problem = buildProblem(instance, rules);
        const result = check(instance, rules, solution.routes, { matrix: problem.matrix });
        // Without a matrix every leg is computed on its own; it is the same distance.
        const again = check(instance, rules, solution.routes);
        if (
          !result.feasible ||
          result.emptyRoutes > 0 ||
          result.routes !== solution.routes.length ||
          costAgreement(rules, solution.cost, result.distance).status !== 'agrees' ||
          JSON.stringify(again) !== JSON.stringify(result)
        ) {
          wrong.push(`${entry.name}: ${rules.formatOutcome(result)}, the file says ${solution.cost}`);
        }
        const best = bestKnownFor(instance, rules);
        const comparison = best === null ? null : compareOutcomes(rules, result, best);
        if (comparison?.verdict !== 'equal' || comparison.routes !== 0 || comparison.distance !== 0) {
          apart.push(`${entry.name}: ${result.routes} routes, ${result.distance}; snapshot ${JSON.stringify(best)}`);
        }
        replayed[entry.set] += 1;
        mostRoutes[entry.set] = Math.max(mostRoutes[entry.set], result.routes);
        if (problem.vehicles !== null && result.routes === problem.vehicles) fleetBinds += 1;
      }
      expect(wrong).toEqual([]);
      expect(apart, OUT_OF_STEP).toEqual([]);
      expect(replayed).toEqual({ xtw: 100, solomon: 56, homberger: 300 });
      console.info(
        `replayed ${JSON.stringify(replayed)}: all feasible, routes and cost equal to the Cost line and the snapshot; ` +
          `most routes ${JSON.stringify(mostRoutes)}; the fleet limit is reached by ${fleetBinds}`
      );
    });

    it('our solution files are theirs, but for blanks at the end of a line', () => {
      const lines = (text: string): string[] =>
        text
          .split(/\r?\n/)
          .map((line) => line.trimEnd())
          .filter((line) => line !== '');
      const wrong: string[] = [];
      const same = perSet(() => 0);
      for (const entry of all) {
        const instance = published(entry);
        const rules = rulesForSet(entry.set);
        const text = readCorpus(entry, 'solution');
        const { routes } = parseSolution(text);
        const written = formatSolution(routes, rules, check(instance, rules, routes).distance);
        if (JSON.stringify(lines(written)) !== JSON.stringify(lines(text))) wrong.push(entry.name);
        if (written === text) same[entry.set] += 1;
        expect(parseSolution(written).routes).toEqual(routes);
      }
      expect(wrong).toEqual([]);
      console.info(`written byte for byte like the published solution file: ${JSON.stringify(same)}`);
    });

    it('one customer moved, dropped or doubled is always noticed', () => {
      for (const entry of all) {
        const instance = published(entry);
        const rules = rulesForSet(entry.set);
        const { routes } = parseSolution(readCorpus(entry, 'solution'));
        const best = bestKnown(entry);
        const codes = (candidate: number[][]): string[] => [
          ...new Set(check(instance, rules, candidate).violations.map((violation) => violation.code)),
        ];
        const [first, ...others] = routes;
        expect(codes([first.slice(1), ...others])).toContain('customer-missing');
        expect(codes([...routes, [first[0]]])).toContain('customer-repeated');
        // A best-known plan that could do without a detour would not be the best known.
        const alone = check(instance, rules, [first.slice(1), ...others, [first[0]]]);
        if (alone.feasible && best !== null) expect(rules.compare(alone, best)).toBeGreaterThanOrEqual(0);
      }
    });

    it('the baseline answers all of them feasibly, and its source text answers the same', () => {
      const solve = new Function(`${baselineSource}; return solve;`)() as (problem: Problem) => number[][];
      const sums = perSet(() => ({ gap: 0, worst: 0, extraRoutes: 0, slowest: 0 }));
      const wrong: string[] = [];
      for (const entry of all) {
        const instance = published(entry);
        const rules = rulesForSet(entry.set);
        const problem = buildProblem(instance, rules);
        const started = performance.now();
        const routes = baseline(problem);
        const took = performance.now() - started;
        const result = check(instance, rules, routes, { matrix: problem.matrix });
        if (!result.feasible) wrong.push(`${entry.name}: ${JSON.stringify(result.violations[0])}`);
        if (JSON.stringify(solve(problem)) !== JSON.stringify(routes)) wrong.push(`${entry.name}: the source differs`);
        const best = bestKnown(entry);
        if (best === null) continue;
        const gap = result.distance / best.distance - 1;
        const sum = sums[entry.set];
        sum.gap += gap;
        sum.worst = Math.max(sum.worst, gap);
        sum.extraRoutes += result.routes - best.routes;
        sum.slowest = Math.max(sum.slowest, took);
      }
      expect(wrong).toEqual([]);
      for (const set of catalogSets) {
        const { gap, worst, extraRoutes, slowest } = sums[set.id];
        console.info(
          `baseline on ${set.title}: +${((100 * gap) / set.instances.length).toFixed(1)} % distance on average, ` +
            `+${(100 * worst).toFixed(0)} % at worst, ${extraRoutes} routes more in all, at most ${slowest.toFixed(1)} ms`
        );
      }
    });

    it('a matrix of 1,001 nodes takes well under 100 ms', () => {
      for (const set of catalogSets) {
        const entry = set.instances.reduce((a, b) => (b.customers > a.customers ? b : a));
        const instance = published(entry);
        const rules = rulesForSet(set.id);
        let quickest = Infinity;
        // The best of several: other work on this machine must not fail the build.
        for (let k = 0; k < 8; k++) {
          const started = performance.now();
          rules.matrix(instance);
          quickest = Math.min(quickest, performance.now() - started);
        }
        console.info(`${entry.name}: ${instance.n + 1} nodes in ${quickest.toFixed(1)} ms`);
        expect(quickest).toBeLessThan(100);
      }
    });
  }
);

describe.skipIf(missing(hasFiles(classics, 'instance', 'mirror'), 'the comparison with the mirror’s 356 files'))(
  'the mirror’s files (.cache/instances/mirror/)',
  { timeout: 600_000 },
  () => {
    it('hold the same instances as the classic files of the same names', () => {
      const wrong: string[] = [];
      for (const entry of classics) {
        const classic = published(entry);
        const mirror = parseInstance(readCorpus(entry, 'mirror'));
        // Everything but how the file was written.
        const strip = ({ format: _format, comment: _comment, ...data }: Instance): string => JSON.stringify(data);
        if (mirror.format !== 'vrplib' || classic.format !== 'solomon-text' || strip(mirror) !== strip(classic)) {
          wrong.push(entry.name);
        }
      }
      expect(wrong).toEqual([]);
      console.info(`${classics.length} mirror files equal the classic files`);
    });
  }
);

describe.skipIf(missing(existsSync(table), 'the snapshot against the saved table page'))(
  'the saved table page (.cache/instances/pages/)',
  () => {
    it('lists the catalogue and the snapshot, nothing more and nothing less', () => {
      const page = parseInstanceTable(readFileSync(table, 'utf8'));
      const wrong: string[] = [];
      const seen = new Set<string>();
      for (const row of page.rows) {
        const set = setOfTableName(row.set);
        // Other VRPTW sets may join the table; the Lab only speaks for its three.
        if (set === null) continue;
        seen.add(row.name);
        const entry = all.find((candidate) => candidate.name === row.name);
        const best = bestKnown(row.name);
        if (
          entry?.set !== set ||
          entry.cvrplibId !== row.id ||
          entry.customers !== row.customers ||
          best?.distance !== rulesForSet(set).parseDistance(row.cost) ||
          best.optimal !== row.optimal ||
          (row.routes !== null && best.routes !== row.routes) ||
          (row.routes === null) !== (set !== 'xtw')
        ) {
          wrong.push(`${row.name}: ${JSON.stringify(row)}, snapshot ${JSON.stringify(best)}`);
        }
      }
      expect(wrong, OUT_OF_STEP).toEqual([]);
      expect(seen.size).toBe(all.length);
      for (const set of catalogSets) {
        expect(page.sets).toContainEqual({ name: set.cvrplibName, id: set.cvrplibSetId });
      }
    });
  }
);

const xtw = entriesOf('xtw');
describe.skipIf(
  missing(
    xtw.every((entry) => existsSync(history(entry))),
    'the XTW improvements against the saved history pages'
  )
)('the saved history pages (.cache/instances/history/)', () => {
  it('tell how often each XTW value was improved, and when last', () => {
    const wrong: string[] = [];
    let improvements = 0;
    for (const entry of xtw) {
      const page = parseHistoryPage(readFileSync(history(entry), 'utf8'));
      const best = bestKnown(entry);
      improvements += page.rows.length - 1;
      if (
        page.name !== entry.name ||
        best?.improvements !== page.rows.length - 1 ||
        best.since !== page.rows[0].time ||
        best.routes !== page.rows[0].routes ||
        String(best.distance) !== page.rows[0].cost ||
        page.rows.filter((row) => row.current).length !== 1 ||
        !page.rows[0].current ||
        page.rows[page.rows.length - 1].time < bksSnapshot.xtwReleased
      ) {
        wrong.push(entry.name);
      }
    }
    expect(wrong, OUT_OF_STEP).toEqual([]);
    const activity = setActivity('xtw');
    expect(activity.improvements).toBe(improvements);
    console.info(`XTW as of ${bksSnapshot.fetched}: ${JSON.stringify(activity)}`);
  });

  it('scripts/update-bks.mjs rebuilds the committed snapshot from the saved files alone', { timeout: 300_000 }, () => {
    const root = path.resolve(CORPUS, '..', '..');
    const said = execFileSync(
      process.execPath,
      [path.join('scripts', 'update-bks.mjs'), '--offline', '--full', '--dry-run', '--fetched', bksSnapshot.fetched],
      { cwd: root, encoding: 'utf8' }
    );
    expect(said, OUT_OF_STEP).toContain('instances that differ from the committed snapshot: 0\n');
    expect(said).toContain('replayed by the checker: 456;');
    expect(said).toContain('dry run: nothing written');
  });
});
