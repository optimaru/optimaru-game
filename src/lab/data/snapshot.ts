// How the committed data files are put together and written: bks.json (the best-known snapshot) and
// catalog.json. Used by scripts/update-bks.mjs and scripts/build-catalog.mjs; nothing here runs on the site.
import type { SetId } from './catalog.ts';

export interface SnapshotRow {
  routes: number;
  /** In the unit of the set's rules. */
  distance: number;
  optimal: boolean;
  /** XTW only; bks.json keeps these two in its own block, "xtwHistory". */
  improvements?: number;
  since?: string;
}

export interface Snapshot {
  fetched: string;
  source: string;
  xtwReleased: string;
  xtw: Record<string, SnapshotRow>;
  solomon: Record<string, SnapshotRow>;
  homberger: Record<string, SnapshotRow>;
}

export const SET_IDS: readonly SetId[] = ['xtw', 'solomon', 'homberger'];

/** The set a name of CVRPLIB's table stands for, or null for a set the Lab does not know. */
export function setOfTableName(name: string): SetId | null {
  const key = name.trim().toLowerCase();
  return key === 'xtw' ? 'xtw' : key === 'solomon' ? 'solomon' : key === 'homberger' ? 'homberger' : null;
}

function valueText(row: SnapshotRow): string {
  return `{ "routes": ${row.routes}, "distance": ${row.distance}, "optimal": ${row.optimal} }`;
}

function historyText(row: SnapshotRow): string {
  return `{ "improvements": ${row.improvements ?? 0}, "since": ${JSON.stringify(row.since ?? '')} }`;
}

function rowText(row: SnapshotRow): string {
  return row.improvements === undefined ? valueText(row) : `${valueText(row)} ${historyText(row)}`;
}

function block(name: string, rows: Record<string, SnapshotRow>, text: (row: SnapshotRow) => string): string[] {
  const names = Object.keys(rows);
  return [
    `  ${JSON.stringify(name)}: {`,
    ...names.map(
      (key, index) => `    ${JSON.stringify(key)}: ${text(rows[key])}${index === names.length - 1 ? '' : ','}`
    ),
    '  }',
  ];
}

/**
 * bks.json as it is committed: one instance per line, in the order given, laid out as the formatter leaves it.
 * The values of the three sets come first; what only XTW has (how often and when it was improved) follows in
 * "xtwHistory".
 */
export function serializeSnapshot(snapshot: Snapshot): string {
  const lines = [
    '{',
    `  "fetched": ${JSON.stringify(snapshot.fetched)},`,
    `  "source": ${JSON.stringify(snapshot.source)},`,
    `  "xtwReleased": ${JSON.stringify(snapshot.xtwReleased)},`,
  ];
  for (const set of SET_IDS) {
    const part = block(set, snapshot[set], valueText);
    part[part.length - 1] += ',';
    lines.push(...part);
  }
  lines.push(...block('xtwHistory', snapshot.xtw, historyText), '}');
  return `${lines.join('\n')}\n`;
}

/** The snapshot held in the parsed text of bks.json (the inverse of serializeSnapshot). */
export function readSnapshot(json: unknown): Snapshot {
  const raw = (json ?? {}) as Partial<Snapshot> & {
    xtwHistory?: Record<string, { improvements: number; since: string }>;
  };
  const xtw: Record<string, SnapshotRow> = {};
  for (const [name, row] of Object.entries(raw.xtw ?? {})) {
    const history = raw.xtwHistory?.[name];
    xtw[name] =
      history === undefined ? { ...row } : { ...row, improvements: history.improvements, since: history.since };
  }
  return {
    fetched: raw.fetched ?? '',
    source: raw.source ?? '',
    xtwReleased: raw.xtwReleased ?? '',
    xtw,
    solomon: { ...(raw.solomon ?? {}) },
    homberger: { ...(raw.homberger ?? {}) },
  };
}

export interface SnapshotChange {
  set: SetId;
  name: string;
  /** Null for an instance one of the two snapshots does not have. */
  before: SnapshotRow | null;
  after: SnapshotRow | null;
}

/** What differs between two snapshots, instance by instance, in the order of `after`. */
export function diffSnapshots(before: Snapshot, after: Snapshot): SnapshotChange[] {
  const changes: SnapshotChange[] = [];
  for (const set of SET_IDS) {
    for (const [name, row] of Object.entries(after[set])) {
      const old = before[set][name] ?? null;
      if (old === null || rowText(old) !== rowText(row)) changes.push({ set, name, before: old, after: row });
    }
    for (const [name, row] of Object.entries(before[set])) {
      if (after[set][name] === undefined) changes.push({ set, name, before: row, after: null });
    }
  }
  return changes;
}

export type CatalogRow = [name: string, cvrplibId: number, customers: number, fingerprint: string];

/** catalog.json as it is committed: one instance per line. */
export function serializeCatalog(rows: Record<SetId, CatalogRow[]>): string {
  const lines = ['{'];
  SET_IDS.forEach((set, at) => {
    lines.push(`  ${JSON.stringify(set)}: [`);
    rows[set].forEach((row, index) => {
      const comma = index === rows[set].length - 1 ? '' : ',';
      lines.push(`    [${row.map((value) => JSON.stringify(value)).join(', ')}]${comma}`);
    });
    lines.push(at === SET_IDS.length - 1 ? '  ]' : '  ],');
  });
  lines.push('}');
  return `${lines.join('\n')}\n`;
}
