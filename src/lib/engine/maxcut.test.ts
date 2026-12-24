// The maxcut module itself (public/engine/maxcut.*), run under Node and held against arithmetic and an
// exhaustive search that share nothing with it.
import { describe, expect, it } from 'vitest';
import type { Rng } from '../rng.ts';
import { createRng } from '../rng.ts';
import { fingerprint } from './check.ts';
import { createNodeEngine } from './node.ts';
import sample from './samples/maxcut.ts';
import type { BestEvent, EngineScore, MaxCutProblem, MaxCutSolution, SolveResult } from './types.ts';
import { EngineError } from './types.ts';

const engine = createNodeEngine();

/** Far above what any solve here takes, also on a busy machine: only the step limit ends a search. */
const timeLimitMs = 60_000;

/** A random graph: every pair of nodes is joined with the given probability, weights from 0 to 9. */
function graph(rng: Rng, nodeCount: number, density: number): MaxCutProblem {
  const edges: number[] = [];
  for (let a = 0; a < nodeCount; a++) {
    for (let b = a + 1; b < nodeCount; b++) {
      if (!rng.chance(density)) continue;
      // Either way round: an edge has no direction.
      if (rng.chance(0.5)) edges.push(a, b, rng.int(0, 9));
      else edges.push(b, a, rng.int(0, 9));
    }
  }
  return { nodeCount, edges };
}

function anySides(rng: Rng, nodeCount: number): MaxCutSolution {
  return { side: Array.from({ length: nodeCount }, () => rng.int(0, 1)) };
}

function mirrored({ side }: MaxCutSolution): MaxCutSolution {
  return { side: side.map((s) => 1 - s) };
}

/** The score as types.ts defines it: the weight of the edges between the sides. No split breaks a rule. */
function scoreByHand({ edges }: MaxCutProblem, { side }: MaxCutSolution): EngineScore {
  let cut = 0;
  for (let e = 0; e < edges.length; e += 3) {
    if (side[edges[e]!] !== side[edges[e + 1]!]) cut += edges[e + 2]!;
  }
  return { hard: 0, medium: 0, soft: cut };
}

/** The heaviest cut, by going through every split of the open nodes once, flipping one node at a time. */
function optimum({ nodeCount: n, edges, fixed }: MaxCutProblem): number {
  const weight = new Float64Array(n * n);
  for (let e = 0; e < edges.length; e += 3) {
    const [a, b, w] = [edges[e]!, edges[e + 1]!, edges[e + 2]!];
    weight[a * n + b]! += w;
    weight[b * n + a]! += w;
  }
  const side = Array.from({ length: n }, (_, v) => Math.max(0, fixed?.[v] ?? 0));
  const isOpen = side.map((_, v) => (fixed?.[v] ?? -1) === -1);
  // With nothing fixed, node 0 stays: the mirror images cut the same.
  if (!isOpen.includes(false)) isOpen[0] = false;
  const open = [...side.keys()].filter((v) => isOpen[v]);
  let cut = scoreByHand({ nodeCount: n, edges }, { side }).soft;
  let best = cut;
  // A Gray code: between split k - 1 and split k, exactly one node changes sides, the one below.
  for (let k = 1; k < 2 ** open.length; k++) {
    const node = open[31 - Math.clz32(k & -k)]!;
    for (let other = 0; other < n; other++) {
      const w = weight[node * n + other]!;
      cut += side[node] === side[other] ? w : -w;
    }
    side[node] = 1 - side[node]!;
    best = Math.max(best, cut);
  }
  return best;
}

/** What must be the same on every run: everything but the times. */
function answerOf(result: SolveResult<MaxCutSolution>) {
  const { solution, score, steps, cancelled, reproducible, engineVersion } = result;
  const bests = result.bests.map((best) => ({ step: best.step, score: best.score, solution: best.solution }));
  return { solution, score, steps, cancelled, reproducible, engineVersion, bests };
}

function expectBestsToClimb(bests: readonly BestEvent<MaxCutSolution>[], problem: MaxCutProblem): void {
  expect(bests[0]?.step).toBe(0);
  for (const [k, best] of bests.entries()) {
    expect(best.score).toEqual(scoreByHand(problem, best.solution));
    if (problem.fixed === undefined) expect(best.solution.side[0]).toBe(0);
    if (k === 0) continue;
    const before = bests[k - 1]!;
    expect(best.step).toBeGreaterThan(before.step);
    expect(best.elapsedMs).toBeGreaterThanOrEqual(before.elapsedMs);
    expect(best.score.soft).toBeGreaterThan(before.score.soft);
  }
}

describe('the maxcut module', () => {
  it('gives the same answer for the same seed and step limit, on a used and on a new instance', async () => {
    const problem = graph(createRng('maxcut/repeat'), 24, 0.4);
    const options = { timeLimitMs, stepLimit: 20_000, seed: 7 };
    const first = await engine.solve('maxcut', problem, options).result;
    const second = await engine.solve('maxcut', problem, options).result;
    const third = await createNodeEngine().solve('maxcut', problem, options).result;
    const other = await engine.solve('maxcut', problem, { ...options, seed: 8 }).result;
    expect(first.steps).toBe(20_000);
    expect(first.reproducible).toBe(true);
    expect(answerOf(second)).toEqual(answerOf(first));
    expect(answerOf(third)).toEqual(answerOf(first));
    // Another seed takes another way, so the comparison above means something.
    expect(answerOf(other)).not.toEqual(answerOf(first));
  });

  it('scores any split as this file does, and its mirror image the same', async () => {
    const rng = createRng('maxcut/score');
    for (let round = 0; round < 400; round++) {
      const problem = graph(rng, rng.int(1, 30), rng.next());
      const solution = anySides(rng, problem.nodeCount);
      const byHand = scoreByHand(problem, solution);
      expect(await engine.score('maxcut', problem, solution)).toEqual(byHand);
      expect(await engine.score('maxcut', problem, mirrored(solution))).toEqual(byHand);
    }
  });

  it('finds the heaviest cut on boards of 10 to 24 nodes', async () => {
    const rng = createRng('maxcut/optimum');
    const boards = [10, 12, 14, 16, 18, 20].flatMap((nodes) => [0.25, 0.4, 0.6].map((density) => ({ nodes, density })));
    for (const { nodes, density } of [...boards, { nodes: 24, density: 0.25 }]) {
      const problem = graph(rng, nodes, density);
      const result = await engine.solve('maxcut', problem, { timeLimitMs, stepLimit: 50_000 }).result;
      expect(result.score).toEqual({ hard: 0, medium: 0, soft: optimum(problem) });
      expect(result.score).toEqual(scoreByHand(problem, result.solution));
      expect(result.score).toEqual(await engine.score('maxcut', problem, result.solution));
      expect(result.solution.side).toHaveLength(nodes);
      expect(result.solution.side[0]).toBe(0);
    }
  });

  it('reports bests that climb to the result', async () => {
    const rng = createRng('maxcut/bests');
    let longest = 0;
    for (let round = 0; round < 20; round++) {
      const problem = graph(rng, 20, 0.4);
      const heard: BestEvent<MaxCutSolution>[] = [];
      // From nothing, and from everybody on side 1, which cuts no edge.
      const start = round % 2 === 0 ? {} : { start: { side: new Array<number>(20).fill(1) } };
      const options = { timeLimitMs, stepLimit: 5_000, seed: round, ...start };
      const result = await engine.solve('maxcut', problem, options, (best) => heard.push(best)).result;
      expect(heard).toEqual(result.bests);
      expectBestsToClimb(result.bests, problem);
      expect(result.bests.at(-1)).toMatchObject({ score: result.score, solution: result.solution });
      longest = Math.max(longest, result.bests.length);
    }
    expect(longest).toBeGreaterThan(5);
  });

  it('returns a start unchanged when it has no time, turned so that node 0 is on side 0', async () => {
    const rng = createRng('maxcut/start');
    let turned = 0;
    for (let round = 0; round < 50; round++) {
      const problem = graph(rng, rng.int(10, 24), 0.4);
      const start = anySides(rng, problem.nodeCount);
      const result = await engine.solve('maxcut', problem, { timeLimitMs: 0, start }).result;
      if (start.side[0] === 1) turned += 1;
      expect(result.solution).toEqual(start.side[0] === 1 ? mirrored(start) : start);
      expect(result.score).toEqual(scoreByHand(problem, start));
      expect(result).toMatchObject({ steps: 0, reproducible: true, cancelled: false });
      expect(result.bests).toHaveLength(1);
    }
    expect(turned).toBeGreaterThan(10);
    expect(turned).toBeLessThan(40);
  });

  it('searches on from a start, whichever way it is turned', async () => {
    const rng = createRng('maxcut/warm');
    for (let round = 0; round < 5; round++) {
      const problem = graph(rng, 14, 0.4);
      const sides = anySides(rng, 14).side;
      const start = { side: [0, ...sides.slice(1)] };
      const options = { timeLimitMs, stepLimit: 50_000, seed: round };
      const straight = await engine.solve('maxcut', problem, { ...options, start }).result;
      const turned = await engine.solve('maxcut', problem, { ...options, start: mirrored(start) }).result;
      expect(straight.bests[0]).toMatchObject({ step: 0, solution: start });
      expect(straight.score.soft).toBe(optimum(problem));
      expect(answerOf(turned)).toEqual(answerOf(straight));
    }
  });

  // Node 0 is on side 0 in every answer, but the search may move it like any other node: with node 0 pinned
  // (the engine has a way to say so) these three boards end at 17, 11 and 20, however long the solve is.
  it('gets out of splits that only node 0 leads out of', async () => {
    const boards = [
      { best: 18, edges: [0, 2, 3, 0, 5, 2, 0, 7, 1, 1, 2, 3, 2, 3, 3, 2, 4, 2, 2, 5, 3, 2, 6, 1, 2, 7, 2, 3, 6, 1, 3, 7, 1, 4, 7, 1] },
      { best: 13, edges: [0, 2, 2, 1, 2, 1, 1, 7, 1, 2, 3, 3, 2, 7, 1, 3, 4, 3, 3, 6, 1, 4, 5, 2] },
      { best: 21, edges: [0, 2, 1, 0, 3, 2, 0, 4, 1, 0, 5, 3, 1, 4, 3, 1, 6, 3, 2, 5, 1, 3, 4, 1, 3, 5, 2, 3, 7, 3, 4, 7, 2, 5, 6, 1, 6, 7, 2] },
    ]; // prettier-ignore
    for (const { best, edges } of boards) {
      const problem = { nodeCount: 8, edges };
      expect(optimum(problem)).toBe(best);
      const result = await engine.solve('maxcut', problem, { timeLimitMs, stepLimit: 20_000 }).result;
      expect(result.score.soft).toBe(best);
      expect(result.solution.side[0]).toBe(0);
    }
  });

  describe('with nodes that are fixed', () => {
    it('finds the best places for the others', async () => {
      const rng = createRng('maxcut/fixed');
      const ways: (() => number)[] = [() => rng.int(0, 1), () => 0, () => 1];
      for (let round = 0; round < 60; round++) {
        const nodes = rng.int(8, 14);
        const board = graph(rng, nodes, rng.pick([0.25, 0.4, 0.6]));
        // All of them, all but one, and any number; on both sides, or all on the same one.
        const count = round < 12 ? nodes - (round % 2) : rng.int(1, nodes);
        const fixed = new Array<number>(nodes).fill(-1);
        for (const v of rng.shuffle([...fixed.keys()]).slice(0, count)) fixed[v] = ways[round % 3]!();
        const problem = { ...board, fixed };
        const result = await engine.solve('maxcut', problem, { timeLimitMs, stepLimit: 10_000 }).result;
        expect(result.score).toEqual({ hard: 0, medium: 0, soft: optimum(problem) });
        expectBestsToClimb(result.bests, problem);
        for (const { solution } of result.bests) {
          for (const [v, side] of fixed.entries()) if (side !== -1) expect(solution.side[v]).toBe(side);
        }
        expect(await engine.score('maxcut', problem, result.solution)).toEqual(result.score);
      }
    });

    // Three in a row, 0 - 1 - 2, and node 3 with nobody.
    const row: MaxCutProblem = { nodeCount: 4, edges: [0, 1, 5, 1, 2, 4] };

    it('leaves everyone where they were put, also node 0 on side 1', async () => {
      const options = { timeLimitMs, stepLimit: 200 };
      const both = await engine.solve('maxcut', { ...row, fixed: [1, -1, 0, -1] }, options).result;
      expect(both.solution.side.slice(0, 3)).toEqual([1, 0, 0]);
      expect(both.score.soft).toBe(5);
      const one = await engine.solve('maxcut', { ...row, fixed: [-1, -1, 1, -1] }, options).result;
      expect(one.solution.side.slice(0, 3)).toEqual([1, 0, 1]);
      expect(one.score.soft).toBe(9);
    });

    it('takes no step when everything is fixed, and the usual ones when nothing is', async () => {
      const whole = { ...row, fixed: [1, 1, 0, 1] };
      const settled = await engine.solve('maxcut', whole, { timeLimitMs, stepLimit: 200 }).result;
      expect(settled).toMatchObject({ solution: { side: [1, 1, 0, 1] }, steps: 0, reproducible: true });
      expect(settled.score).toEqual({ hard: 0, medium: 0, soft: 4 });
      expect(settled.bests).toHaveLength(1);

      const nothing = new Array<number>(sample.problem.nodeCount).fill(-1);
      const open = await engine.solve('maxcut', { ...sample.problem, fixed: nothing }, sample.options).result;
      const usual = await engine.solve('maxcut', sample.problem, sample.options).result;
      expect(fingerprint(open)).toBe(fingerprint(usual));
    });

    it('takes a start and scores an answer only when they keep what is fixed', async () => {
      const problem = { ...row, fixed: [1, -1, 0, -1] };
      const start = { side: [1, 1, 0, 1] };
      const result = await engine.solve('maxcut', problem, { timeLimitMs: 0, start }).result;
      expect(result.solution).toEqual(start);
      expect(result.score).toEqual({ hard: 0, medium: 0, soft: 4 });
      // Not the mirror image either: it cuts the same, but nobody is where they were put.
      const message = 'side[0] is 0: it must be 1, as problem.fixed[0] says';
      await expect(engine.score('maxcut', problem, mirrored(start))).rejects.toThrow(message);
      const solving = engine.solve('maxcut', problem, { timeLimitMs, start: mirrored(start) }).result;
      await expect(solving).rejects.toThrow(message);
    });
  });

  it('begins with the sides alternating by node number', async () => {
    const problem = graph(createRng('maxcut/alternating'), 9, 0.5);
    const result = await engine.solve('maxcut', problem, { timeLimitMs: 0 }).result;
    expect(result.solution).toEqual({ side: [0, 1, 0, 1, 0, 1, 0, 1, 0] });
  });

  it('copes with the smallest and the oddest graphs', async () => {
    const options = { timeLimitMs, stepLimit: 200 };
    const cut = async (problem: MaxCutProblem) => (await engine.solve('maxcut', problem, options).result).score.soft;
    expect(await cut({ nodeCount: 1, edges: [] })).toBe(0);
    expect(await cut({ nodeCount: 2, edges: [0, 1, 5] })).toBe(5);
    expect(await cut({ nodeCount: 5, edges: [] })).toBe(0);
    // An odd ring cannot be cut everywhere: its lightest edge stays.
    expect(await cut({ nodeCount: 3, edges: [0, 1, 5, 1, 2, 4, 2, 0, 3] })).toBe(9);
    // Two edges between the same nodes add up, typed arrays do as well as arrays, and 2^53 - 1 is still exact.
    const twice = { nodeCount: 2, edges: Int32Array.of(0, 1, 5, 1, 0, 2) };
    expect(await engine.score('maxcut', twice, { side: [0, 1] })).toEqual({ hard: 0, medium: 0, soft: 7 });
    const huge = { nodeCount: 3, edges: [0, 1, Number.MAX_SAFE_INTEGER - 1, 1, 2, 1] };
    expect(await cut(huge)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('refuses what it cannot work with, says why, and works on', async () => {
    const problem: MaxCutProblem = { nodeCount: 3, edges: [0, 1, 5, 1, 2, 4] };
    const options = { timeLimitMs: 1000, stepLimit: 100 };
    const badProblems: [unknown, string][] = [
      [null, 'problem is null'],
      [{ ...problem, nodeCount: 0 }, 'problem.nodeCount is 0'],
      [{ ...problem, nodeCount: 2.5 }, 'problem.nodeCount is 2.5'],
      [{ nodeCount: 3 }, 'problem.edges is missing'],
      [{ ...problem, edges: [0, 1, 5, 1] }, 'problem.edges has 4 entries: it must have three per edge'],
      [{ ...problem, edges: [[0, 1, 5]] }, 'problem.edges[0] is an array'],
      [{ ...problem, edges: [0, 1, 5, 1, 3, 4] }, 'problem.edges[4] is 3: edge 1 must join two of the nodes 0 to 2'],
      [{ ...problem, edges: [0, -1, 5] }, 'problem.edges[1] is -1'],
      [{ ...problem, edges: [0, 1, -5] }, 'problem.edges[2] is -5'],
      [{ ...problem, edges: [0, 1, 0.5] }, 'problem.edges[2] is 0.5'],
      [{ ...problem, edges: [0, 1, 5, 2, 2, 4] }, 'edge 1 must join two different nodes'],
      [{ ...problem, edges: [0, 1, Number.MAX_SAFE_INTEGER, 1, 2, 1] }, 'the weights add up to more than'],
      [{ ...problem, teams: 2 }, 'problem has a field "teams"'],
      [{ ...problem, fixed: [0, 1] }, 'problem.fixed has 2 entries: it must have 3 (one per node)'],
      [{ ...problem, fixed: [0, 1, 2] }, 'problem.fixed[2] is 2: it must be a whole number from -1 to 1'],
      [{ ...problem, fixed: [0, undefined, 1] }, 'problem.fixed[1] is missing'],
      [{ ...problem, fixed: 'none' }, 'problem.fixed is the string "none"'],
    ];
    for (const [bad, message] of badProblems) {
      const solving = engine.solve('maxcut', bad as MaxCutProblem, options).result;
      await expect(solving, message).rejects.toThrow(message);
      await expect(solving, message).rejects.toBeInstanceOf(EngineError);
      await expect(solving, message).rejects.toMatchObject({ reason: 'refused' });
    }
    const badSolutions: [unknown, string][] = [
      [{ side: [0, 1] }, 'side has 2 entries: it must have 3 (one per node)'],
      [{ side: [0, 1, 2] }, 'side[2] is 2'],
      // A node on no side yet: the board counts that itself, the module takes whole answers.
      [{ side: [0, 1, -1] }, 'side[2] is -1'],
      [{ side: [0, 1, null] }, 'side[2] is null'],
      [{}, 'side is missing'],
      [undefined, 'is missing: it must be an object'],
    ];
    for (const [bad, message] of badSolutions) {
      const solution = bad as MaxCutSolution;
      await expect(engine.score('maxcut', problem, solution), message).rejects.toThrow(message);
      if (bad === undefined) continue; // no start is not a bad start
      const solving = engine.solve('maxcut', problem, { ...options, start: solution }).result;
      await expect(solving, message).rejects.toThrow(message);
      await expect(solving, message).rejects.toBeInstanceOf(EngineError);
    }
    expect((await engine.solve('maxcut', problem, options).result).score.soft).toBe(9);
  });

  it('solves its sample', async () => {
    const result = await engine.solve('maxcut', sample.problem, sample.options).result;
    expect(result.reproducible).toBe(true);
    expect(result.score).toEqual({ hard: 0, medium: 0, soft: optimum(sample.problem) });
  });
});
