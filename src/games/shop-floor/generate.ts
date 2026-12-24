// How a board of Shop Floor is made: a shop is drawn at random, and then judged. It is taken when the plans that come
// to mind first all end clearly later than they have to, and when swapping neighbours leads from most of them to a plan
// that cannot be beaten, but not at once from all of them.
//
// To judge that, the generator has to know the best plan of a shop. It works it out itself, by a method that proves it
// (`shortestEnd`); the tests hold the engine's answers against it too.
//
// Everything is drawn from the seed and worked out in integers, so a seed is one board in every browser.
import type { Rng } from '@/lib/rng';
import { createRng } from '@/lib/rng';
import type { ShopFloorInstance } from './plan';

export interface Shape {
  jobs: number;
  machines: number;
  /** Of the five obvious plans, how many must lead to a best plan by looking two swaps ahead, at least. */
  within: number;
  /** By how many percent the plans of the two textbook rules may end late, at most. */
  late: number;
}

/** The shortest and the longest step, in units of ten minutes. */
const LENGTH = [2, 8] as const;
/** Every obvious plan ends at least this many percent later than a best one. */
const BEHIND = 5;
/** Of the five obvious plans, how many may lead to a best plan by swaps that each help on their own, at most. */
const EASY = 3;
/** How many shops a seed may draw. If none passes, the first one is taken whose obvious plans are late enough. */
const TRIES = 200;

/** Every job goes to every machine once, in an order of its own. */
function drawShop(rng: Rng, { jobs, machines }: Shape): ShopFloorInstance {
  return {
    machines,
    jobs: Array.from({ length: jobs }, () =>
      rng
        .shuffle(Array.from({ length: machines }, (_, machine) => machine))
        .map((machine) => ({ machine, length: rng.int(LENGTH[0], LENGTH[1]) }))
    ),
  };
}

/** The steps of all jobs in flat lists, by their number. */
interface Steps {
  count: number;
  machines: number;
  job: number[];
  machine: number[];
  length: number[];
  /** The step before and the step after in the same job, or -1. */
  before: number[];
  after: number[];
  /** How long the rest of the job takes when the step has ended. */
  rest: number[];
}

function stepsOf({ machines, jobs }: ShopFloorInstance): Steps {
  const steps: Steps = { count: 0, machines, job: [], machine: [], length: [], before: [], after: [], rest: [] };
  jobs.forEach((list, job) => {
    let rest = list.reduce((sum, { length }) => sum + length, 0);
    list.forEach(({ machine, length }, k) => {
      const id = steps.count++;
      steps.job.push(job);
      steps.machine.push(machine);
      steps.length.push(length);
      steps.before.push(k > 0 ? id - 1 : -1);
      steps.after.push(k + 1 < list.length ? id + 1 : -1);
      steps.rest.push((rest -= length));
    });
  });
  return steps;
}

// ---------------------------------------------------------------------------------------------------------
// The obvious ways to play

/** A step that could be placed next. */
interface Option {
  id: number;
  job: number;
  /** Which step of its job it is. */
  step: number;
  machine: number;
  length: number;
  start: number;
  /** The work left in its job, this step included. */
  left: number;
}

type Rule = (options: readonly Option[]) => Option;

const least = (options: readonly Option[], key: (option: Option) => number): Option =>
  options.reduce((a, b) => (key(b) < key(a) ? b : a));

/** Whatever can begin first; when several steps wait for the same machine then, the key decides. */
const busy =
  (key: (option: Option) => number): Rule =>
  (options) => {
    const { start, machine } = least(options, (option) => option.start);
    return least(
      options.filter((option) => option.start === start && option.machine === machine),
      key
    );
  };

const rules: readonly Rule[] = [
  // The two textbook rules: keep the machines busy, and give way to the job with the most work left, or to the
  // shortest step.
  busy((option) => -option.left),
  busy((option) => option.length),
  // The same without a thought for who goes first.
  busy((option) => option.job),
  // Always the job with the most work left, whatever has to wait for it.
  (options) => least(options, (option) => -option.left),
  // A, B, C, D and round again.
  (options) => least(options, (option) => option.step * 100 + option.job),
];

/** The steps of every machine from left to right, by their numbers. */
type Rows = readonly (readonly number[])[];

interface Played {
  /** The jobs in the order they were tapped. */
  order: number[];
  rows: Rows;
  end: number;
}

function play(steps: Steps, jobs: number, rule: Rule): Played {
  const next = Array.from({ length: jobs }, (_, job) => steps.job.indexOf(job));
  const jobFree = new Array<number>(jobs).fill(0);
  const machineFree = new Array<number>(steps.machines).fill(0);
  const rows = machineFree.map((): number[] => []);
  const order: number[] = [];
  while (order.length < steps.count) {
    const options: Option[] = [];
    next.forEach((id, job) => {
      if (id < 0) return;
      const machine = steps.machine[id] as number;
      const length = steps.length[id] as number;
      const start = Math.max(jobFree[job] as number, machineFree[machine] as number);
      const step = id - steps.job.indexOf(job);
      options.push({ id, job, step, machine, length, start, left: length + (steps.rest[id] as number) });
    });
    const { id, job, machine, start, length } = rule(options);
    order.push(job);
    (rows[machine] as number[]).push(id);
    jobFree[job] = machineFree[machine] = start + length;
    next[job] = steps.after[id] as number;
  }
  return { order, rows, end: Math.max(...jobFree) };
}

/** The five plans that come to mind first, as answers of the game. The first two follow the textbook rules. */
export function obviousPlans(instance: ShopFloorInstance): { order: number[]; end: number }[] {
  const steps = stepsOf(instance);
  return rules.map((rule) => {
    const { order, end } = play(steps, instance.jobs.length, rule);
    return { order, end };
  });
}

// ---------------------------------------------------------------------------------------------------------
// Polishing, as a player would

/** When everything ends if every machine takes its steps in this order, and the neighbours that both decide it. */
function timed(steps: Steps, rows: Rows): { end: number; pairs: [machine: number, place: number][] } {
  const { count, length, before, after } = steps;
  const ends = new Array<number>(count).fill(0);
  const at = rows.map(() => 0);
  const free = rows.map(() => 0);
  const sequence: number[] = [];
  // Round and round the machines: each does its next step as soon as the one before it in the job is done.
  while (sequence.length < count) {
    for (let m = 0; m < rows.length; m++) {
      const id = rows[m]?.[at[m] as number];
      if (id === undefined) continue;
      const waitsFor = before[id] as number;
      const ready = waitsFor < 0 ? 0 : (ends[waitsFor] as number);
      if (waitsFor >= 0 && ready === 0) continue;
      ends[id] = free[m] = Math.max(free[m] as number, ready) + (length[id] as number);
      at[m] = (at[m] as number) + 1;
      sequence.push(id);
    }
  }
  const end = Math.max(...free);
  // And back: the latest each step may end.
  const limits = new Array<number>(count).fill(end);
  const machineLimit = rows.map(() => end);
  for (let i = count - 1; i >= 0; i--) {
    const id = sequence[i] as number;
    const m = steps.machine[id] as number;
    const follows = after[id] as number;
    const limit = follows < 0 ? end : (limits[follows] as number) - (length[follows] as number);
    limits[id] = Math.min(limit, machineLimit[m] as number);
    machineLimit[m] = limits[id] - (length[id] as number);
  }
  const pairs: [number, number][] = [];
  rows.forEach((row, m) => {
    for (let k = 1; k < row.length; k++) {
      const [a, b] = [row[k - 1] as number, row[k] as number];
      const decide = ends[a] === limits[a] && ends[b] === limits[b];
      if (decide && (ends[a] as number) + (length[b] as number) === ends[b]) pairs.push([m, k]);
    }
  });
  return { end, pairs };
}

function swapped(rows: Rows, machine: number, place: number): Rows {
  return rows.map((row, m) => {
    if (m !== machine) return row;
    const next = [...row];
    [next[place - 1], next[place]] = [next[place] as number, next[place - 1] as number];
    return next;
  });
}

/**
 * Whether a player who looks this many swaps ahead gets from a plan to one that ends at `goal`: takes what helps most,
 * a single swap if one helps at all, and stops when nothing in sight does.
 */
function reaches(steps: Steps, start: Rows, ahead: number, goal: number): boolean {
  let now = { rows: start, ...timed(steps, start) };
  while (now.end > goal) {
    let better: typeof now | null = null;
    let layer = [now];
    const seen = new Set<string>();
    for (let depth = 0; depth < ahead && !better; depth++) {
      const next: (typeof now)[] = [];
      for (const { rows, pairs } of layer) {
        for (const [machine, place] of pairs) {
          const changed = swapped(rows, machine, place);
          const name = changed.join('|');
          if (seen.has(name)) continue;
          seen.add(name);
          const plan = { rows: changed, ...timed(steps, changed) };
          if (plan.end < (better ?? now).end) better = plan;
          next.push(plan);
        }
      }
      layer = next;
    }
    if (!better) return false;
    now = better;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------------------
// The best plan, proven

/** Far more than any shop of this game takes; a shop that takes more is not used. */
const MOST_NODES = 50_000;

/**
 * When everything ends in the best plan there is, or `limit` if no plan ends before it. Branch and bound: at every
 * point some step can end first, on some machine; the next step of that machine is one of those that could begin
 * before then (Giffler and Thompson), and each choice is followed for as long as it may still lead to something earlier
 * than the best plan so far. Whether it may is told by the work left in each job and by each machine on its own.
 * Null when that would take too long.
 */
export function shortestEnd(instance: ShopFloorInstance, limit = Infinity): number | null {
  const steps = stepsOf(instance);
  const { count, length, before, after, rest } = steps;
  const byMachine = Array.from({ length: steps.machines }, (): number[] => []);
  steps.machine.forEach((machine, id) => (byMachine[machine] as number[]).push(id));
  let best = limit;
  let nodes = 0;
  const left = new Array<number>(count).fill(0);

  /** No plan that begins with what is placed ends earlier than this. `from` is when each step can begin at best. */
  const bound = (from: readonly number[], placed: readonly boolean[]): number => {
    let end = 0;
    for (let id = 0; id < count; id++) {
      end = Math.max(end, (from[id] as number) + (length[id] as number) + (rest[id] as number));
    }
    for (const row of byMachine) {
      if (end >= best) break;
      // One machine by itself, allowed to interrupt a step: always the one with the most to do after it.
      let open = 0;
      let time = Infinity;
      for (const id of row) {
        if (placed[id]) continue;
        left[id] = length[id] as number;
        time = Math.min(time, from[id] as number);
        open += 1;
      }
      while (open > 0) {
        let now = -1;
        let soon = Infinity;
        for (const id of row) {
          if (placed[id] || left[id] === 0) continue;
          if ((from[id] as number) > time) soon = Math.min(soon, from[id] as number);
          else if (now < 0 || (rest[id] as number) > (rest[now] as number)) now = id;
        }
        if (now < 0) {
          time = soon;
          continue;
        }
        const run = Math.min(left[now] as number, soon - time);
        time += run;
        left[now] = (left[now] as number) - run;
        if (left[now] === 0) {
          open -= 1;
          end = Math.max(end, time + (rest[now] as number));
        }
      }
    }
    return end;
  };

  const goOn = (from: readonly number[], placed: readonly boolean[], open: number): void => {
    nodes += 1;
    if (nodes > MOST_NODES) return;
    const canBegin = (id: number): boolean =>
      !placed[id] && ((before[id] as number) < 0 || placed[before[id] as number]!);
    let firstEnd = Infinity;
    let machine = 0;
    for (let id = 0; id < count; id++) {
      const end = (from[id] as number) + (length[id] as number);
      if (end < firstEnd && canBegin(id)) {
        firstEnd = end;
        machine = steps.machine[id] as number;
      }
    }
    const row = byMachine[machine] as number[];
    const choices: { from: number[]; placed: boolean[]; end: number }[] = [];
    for (const id of row) {
      if (!canBegin(id) || (from[id] as number) >= firstEnd) continue;
      const nextFrom = [...from];
      const nextPlaced = [...placed];
      nextPlaced[id] = true;
      // Everything else on the machine comes after it, and what follows in those jobs after that.
      const free = (from[id] as number) + (length[id] as number);
      for (const other of row) {
        let ready = free;
        if (nextPlaced[other]) continue;
        for (let step = other; step >= 0 && (nextFrom[step] as number) < ready; step = after[step] as number) {
          nextFrom[step] = ready;
          ready += length[step] as number;
        }
      }
      const end = bound(nextFrom, nextPlaced);
      if (end >= best) continue;
      if (open === 1) best = end;
      else choices.push({ from: nextFrom, placed: nextPlaced, end });
    }
    choices.sort((a, b) => a.end - b.end);
    for (const choice of choices) if (choice.end < best) goOn(choice.from, choice.placed, open - 1);
  };

  const from: number[] = [];
  for (let id = 0; id < count; id++) {
    const previous = before[id] as number;
    from.push(previous < 0 ? 0 : (from[previous] as number) + (length[previous] as number));
  }
  goOn(from, new Array<boolean>(count).fill(false), count);
  return nodes > MOST_NODES ? null : best;
}

/** No plan ends before the longest job and the busiest machine are done. */
export function plainBound({ machines, jobs }: ShopFloorInstance): number {
  const byJob = jobs.map((list) => list.reduce((sum, { length }) => sum + length, 0));
  const byMachine = new Array<number>(machines).fill(0);
  for (const { machine, length } of jobs.flat()) byMachine[machine] = (byMachine[machine] as number) + length;
  return Math.max(...byJob, ...byMachine);
}

// ---------------------------------------------------------------------------------------------------------
// The judgement

/** 'late': the obvious plans end late enough but not too late. 'good': and polishing them is neither hopeless nor easy. */
function judge(shop: ShopFloorInstance, { within, late }: Shape): 'no' | 'late' | 'good' {
  const steps = stepsOf(shop);
  const plans = rules.map((rule) => play(steps, shop.jobs.length, rule));
  const earliest = Math.min(...plans.map((plan) => plan.end));
  const lateEnough = (best: number): boolean => earliest * 100 >= best * (100 + BEHIND);
  // Most shops go here, before the best plan is worked out.
  if (!lateEnough(plainBound(shop))) return 'no';
  const best = shortestEnd(shop, earliest);
  if (best === null || !lateEnough(best)) return 'no';
  if (plans.slice(0, 2).some((plan) => plan.end * 100 > best * (100 + late))) return 'no';
  const count = (ahead: number): number => plans.filter((plan) => reaches(steps, plan.rows, ahead, best)).length;
  return count(1) <= EASY && count(2) >= within ? 'good' : 'late';
}

export function makeShop(seed: string, shape: Shape): ShopFloorInstance {
  let second: ShopFloorInstance | null = null;
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const shop = drawShop(createRng(`${seed}#${attempt}`), shape);
    const verdict = judge(shop, shape);
    if (verdict === 'good') return shop;
    if (verdict === 'late') second ??= shop;
  }
  return second ?? drawShop(createRng(seed), shape);
}
