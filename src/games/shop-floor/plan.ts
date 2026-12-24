// Plans of a shop floor: where every step stands, which steps decide the end, and how two steps on a machine
// change places. The model, the generator and the board all work with these.
//
// The one decision is whose step comes next. A plan is therefore written as a list of jobs: the k-th time a job
// appears stands for its k-th step, and each step goes behind whatever is on its machine already, as soon as the
// step before it in its job has ended too. It never slips into an earlier gap, so the order of the list is the
// order on every machine, and no list is ever wrong. Nothing is lost by it: put the steps of any plan into the list
// by their starts, and they begin no later than they did there.

export interface Step {
  machine: number;
  /** How long it takes, in units of ten minutes. */
  length: number;
}

export interface ShopFloorInstance {
  machines: number;
  /** Per job: its steps, in the order they must run. */
  jobs: readonly (readonly Step[])[];
}

export interface ShopFloorAnswer {
  /** Whose step comes next, again and again: job indices, each at most as often as the job has steps. */
  order: readonly number[];
  /**
   * Per entry of `order`: how much later than it could the step begins. Only an answer of the engine has this, and
   * only when it ends later than it would without waiting: it then stands on the board as the engine gave it.
   */
  waits?: readonly number[];
}

/** A step in its place. */
export interface Block {
  /** The step's number among all steps, job by job. It names the block on the board and in the engine's answer. */
  id: number;
  job: number;
  /** Which step of its job it is, from 0. */
  step: number;
  machine: number;
  start: number;
  end: number;
}

export interface Plan {
  /** In the order of the list. */
  blocks: readonly Block[];
  /** Per machine: its blocks from left to right. */
  lanes: readonly (readonly Block[])[];
  /** When the last step ends; 0 while there is none. */
  end: number;
}

/** The number of steps of all jobs. */
export function stepCount(instance: ShopFloorInstance): number {
  return instance.jobs.reduce((sum, steps) => sum + steps.length, 0);
}

/** The id of every job's first step. */
export function firstIds(instance: ShopFloorInstance): number[] {
  const first: number[] = [];
  let id = 0;
  for (const steps of instance.jobs) {
    first.push(id);
    id += steps.length;
  }
  return first;
}

/** The plan of a list. A job that has no step left is passed over. */
export function planOf(instance: ShopFloorInstance, { order, waits }: ShopFloorAnswer): Plan {
  const first = firstIds(instance);
  const placed = instance.jobs.map(() => 0);
  const jobFree = instance.jobs.map(() => 0);
  const machineFree = new Array<number>(instance.machines).fill(0);
  const blocks: Block[] = [];
  const lanes = Array.from({ length: instance.machines }, (): Block[] => []);
  let latest = 0;
  order.forEach((job, i) => {
    const step = placed[job] as number;
    const work = instance.jobs[job]?.[step];
    if (!work) return;
    const { machine, length } = work;
    const start = Math.max(jobFree[job] as number, machineFree[machine] as number) + (waits?.[i] ?? 0);
    const end = start + length;
    const block = { id: (first[job] as number) + step, job, step, machine, start, end };
    blocks.push(block);
    (lanes[machine] as Block[]).push(block);
    placed[job] = step + 1;
    jobFree[job] = machineFree[machine] = end;
    latest = Math.max(latest, end);
  });
  return { blocks, lanes, end: latest };
}

/** The same plan as a list in the order of the starts: one way to write it, however it came about. */
export function sortedOrder(plan: Plan): number[] {
  return [...plan.blocks].sort((a, b) => a.start - b.start || a.id - b.id).map((block) => block.job);
}

/**
 * Per step id: how much later it could begin without the plan ending later. The steps with 0 decide when the plan
 * ends: each of them begins the moment another one ends, or at the very start.
 */
export function slackOf(plan: Plan): Map<number, number> {
  const slack = new Map<number, number>();
  /** The latest that whatever comes next in the job, and next on the machine, may begin. */
  const jobLimit = new Map<number, number>();
  const machineLimit = new Map<number, number>();
  for (const block of [...plan.blocks].sort((a, b) => b.start - a.start || b.id - a.id)) {
    const limit = Math.min(jobLimit.get(block.job) ?? plan.end, machineLimit.get(block.machine) ?? plan.end);
    const latestStart = limit - (block.end - block.start);
    slack.set(block.id, latestStart - block.start);
    jobLimit.set(block.job, latestStart);
    machineLimit.set(block.machine, latestStart);
  }
  return slack;
}

/** Two neighbours on a machine, `before` to the left of `after`. */
export interface Pair {
  before: Block;
  after: Block;
}

/**
 * The neighbours on a machine that both decide the end, the second beginning the moment the first ends. These are the
 * places where a swap may help: whatever two other neighbours change places, the chain that decides the end is still
 * there. From any plan, a series of such swaps leads to one that ends as early as any can.
 */
export function decidingPairs(plan: Plan, slack: ReadonlyMap<number, number>): Pair[] {
  const pairs: Pair[] = [];
  for (const lane of plan.lanes) {
    lane.forEach((after, i) => {
      const before = lane[i - 1];
      if (before && before.end === after.start && slack.get(before.id) === 0 && slack.get(after.id) === 0) {
        pairs.push({ before, after });
      }
    });
  }
  return pairs;
}

// ---------------------------------------------------------------------------------------------------------
// Swaps

/** The steps that cannot begin before `id` has ended, itself included: in its job, on its machine, and what follows those. */
function waitingFor(blocks: readonly Block[], id: number): Set<number> {
  const waiting = new Set<number>();
  const jobs = new Set<number>();
  const machines = new Set<number>();
  for (const block of blocks) {
    if (block.id !== id && !jobs.has(block.job) && !machines.has(block.machine)) continue;
    waiting.add(block.id);
    jobs.add(block.job);
    machines.add(block.machine);
  }
  return waiting;
}

/** The steps that must have ended before `id` begins, itself included. */
function neededBy(blocks: readonly Block[], id: number): Set<number> {
  return waitingFor([...blocks].reverse(), id);
}

/** What a swap makes of a plan: its new list, and the other steps of the job that had to move along. */
export interface Move {
  order: number[];
  along: readonly Block[];
}

/** The list of these steps, written by starts. */
function listed(instance: ShopFloorInstance, blocks: readonly Block[]): number[] {
  return sortedOrder(planOf(instance, { order: blocks.map((block) => block.job) }));
}

/**
 * Puts a step right before the neighbour on its left. Everything else keeps its order on its machine, with one
 * exception: an earlier step of the same job that waits for that neighbour, by way of other machines, has to go ahead
 * of it as well.
 */
export function moveAhead(instance: ShopFloorInstance, order: readonly number[], id: number): Move | null {
  const plan = planOf(instance, { order });
  const moved = plan.blocks.find((block) => block.id === id);
  if (!moved) return null;
  const lane = plan.lanes[moved.machine] as readonly Block[];
  const other = lane[lane.indexOf(moved) - 1];
  if (!other) return null;
  let blocks = plan.blocks;
  const along: Block[] = [];
  for (const step of plan.blocks.filter((block) => block.job === moved.job && block.step <= moved.step)) {
    const waiting = waitingFor(blocks, other.id);
    if (!waiting.has(step.id)) continue;
    if (step !== moved) along.push(step);
    blocks = [
      ...blocks.filter((block) => !waiting.has(block.id)),
      step,
      other,
      ...blocks.filter((block) => waiting.has(block.id) && block !== step && block !== other),
    ];
  }
  return { order: listed(instance, blocks), along };
}

/** Puts a step right behind the neighbour on its right: moveAhead seen in a mirror. */
export function moveBehind(instance: ShopFloorInstance, order: readonly number[], id: number): Move | null {
  const plan = planOf(instance, { order });
  const moved = plan.blocks.find((block) => block.id === id);
  if (!moved) return null;
  const lane = plan.lanes[moved.machine] as readonly Block[];
  const other = lane[lane.indexOf(moved) + 1];
  if (!other) return null;
  let blocks = plan.blocks;
  const along: Block[] = [];
  for (const step of plan.blocks.filter((block) => block.job === moved.job && block.step >= moved.step).reverse()) {
    const needed = neededBy(blocks, other.id);
    if (!needed.has(step.id)) continue;
    if (step !== moved) along.push(step);
    blocks = [
      ...blocks.filter((block) => needed.has(block.id) && block !== step && block !== other),
      other,
      step,
      ...blocks.filter((block) => !needed.has(block.id)),
    ];
  }
  return { order: listed(instance, blocks), along };
}

/** Takes a step to another place in the row of its machine (0 is the first), one neighbour at a time. */
export function moveTo(instance: ShopFloorInstance, order: readonly number[], id: number, place: number): Move {
  let now: Move = { order: [...order], along: [] };
  for (;;) {
    const { blocks, lanes } = planOf(instance, now);
    const moved = blocks.find((block) => block.id === id);
    if (!moved) return now;
    const at = (lanes[moved.machine] as readonly Block[]).indexOf(moved);
    const next =
      at > place ? moveAhead(instance, now.order, id) : at < place ? moveBehind(instance, now.order, id) : null;
    if (!next) return now;
    now = { order: next.order, along: [...now.along, ...next.along] };
  }
}
