// The best-known snapshot: for every instance of the catalogue, the best-known result on the day the snapshot
// was taken, as numbers.
//
// CVRPLIB's table changes daily (XTW was improved hundreds of times in its first weeks), and a page cannot
// read it across origins. So the Lab shows these values as "best known in our snapshot of <date>", next to a
// link to the live table, and never calls a better answer a record. `scripts/update-bks.mjs` refreshes
// bks.json; the real-file suite (realfiles.test.ts) replays every best-known solution against it.
//
// bks.json, per instance of each set:
//   routes        routes of the best-known solution. XTW ranks by it first; for the other two sets it is what
//                 the best-known solution happens to use (they rank by distance alone).
//   distance      total distance in the set's unit: XTW 14427 is 14,427; Solomon 8273 is 827.3 (tenths).
//   optimal       whether the table marks the value as proven optimal.
// and in "xtwHistory", per XTW instance:
//   improvements  how many times the best-known value was improved since the set was published.
//   since         when the current value was accepted (UTC).
// Nobody who holds a best-known solution is named, here or anywhere in this repository.
import type { Instance } from '../instance.ts';
import { rulesForSet } from '../rules.ts';
import type { Rules } from '../rules.ts';
import raw from './bks.json' with { type: 'json' };
import { catalog, findInstance } from './catalog.ts';
import type { CatalogEntry, SetId } from './catalog.ts';
import { readSnapshot } from './snapshot.ts';

export interface BestKnown {
  routes: number;
  /** In the unit of the set's rules. */
  distance: number;
  /** Always true: a best-known value belongs to a checked solution. Lets it stand where a result is expected. */
  feasible: true;
  optimal: boolean;
  /** XTW: times improved since publication. Null for the other sets. */
  improvements: number | null;
  /** XTW: when the current value was accepted, ISO 8601 in UTC. Null for the other sets. */
  since: string | null;
}

const rows = readSnapshot(raw);

/** When and where the snapshot was taken. Show the date wherever a best-known value is shown. */
export const bksSnapshot: { fetched: string; source: string; xtwReleased: string } = {
  /** ISO 8601, UTC. */
  fetched: rows.fetched,
  /** The live table the values were read from. */
  source: rows.source,
  /** When the XTW set, with its first solutions, was published. */
  xtwReleased: rows.xtwReleased,
};

/**
 * The best-known result of a published instance in the snapshot (by catalogue entry or by name), or null for an
 * unknown one. For lists; to compare a visitor's result, use bestKnownFor.
 */
export function bestKnown(instance: CatalogEntry | string): BestKnown | null {
  const entry = typeof instance === 'string' ? findInstance(instance) : instance;
  if (entry === null) return null;
  const row = rows[entry.set][entry.name];
  if (row === undefined) return null;
  return {
    routes: row.routes,
    distance: row.distance,
    feasible: true,
    optimal: row.optimal,
    improvements: row.improvements ?? null,
    since: row.since ?? null,
  };
}

/**
 * The best-known result that an answer on this instance, scored by these rules, may be compared with. Null when
 * there is none: for a file whose data are no published instance's (also when it carries a published name), and
 * for a published instance scored by rules other than its set's, whose numbers mean something else.
 */
export function bestKnownFor(instance: Pick<Instance, 'set' | 'name'>, rules: Rules): BestKnown | null {
  if (instance.set === null || rulesForSet(instance.set).id !== rules.id) return null;
  return bestKnown(instance.name);
}

export interface SetActivity {
  instances: number;
  /** Instances whose best-known value is marked proven optimal. */
  provenOptimal: number;
  /** XTW only (0 for the other sets): instances improved at least once, and improvements in all. */
  improved: number;
  improvements: number;
  /** XTW only: the most recent improvement in the snapshot (ISO 8601, UTC), or null. */
  latest: string | null;
}

/** The numbers behind "the records of this set are being broken": counted from the snapshot, per set. */
export function setActivity(set: SetId): SetActivity {
  const activity: SetActivity = { instances: 0, provenOptimal: 0, improved: 0, improvements: 0, latest: null };
  for (const entry of catalog) {
    if (entry.set !== set) continue;
    const row = rows[set][entry.name];
    if (row === undefined) continue;
    activity.instances += 1;
    if (row.optimal) activity.provenOptimal += 1;
    if (row.improvements !== undefined && row.improvements > 0) {
      activity.improved += 1;
      activity.improvements += row.improvements;
      if (row.since !== undefined && (activity.latest === null || row.since > activity.latest)) {
        activity.latest = row.since;
      }
    }
  }
  return activity;
}
