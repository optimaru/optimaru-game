// The catalogue: the three public VRPTW benchmark sets the Lab knows, every instance by name and size, and
// where each can be read or looked up.
//
//   XTW                    100 instances, 100 to 1,000 customers, published on CVRPLIB on 2026-11-02.
//   Solomon                56 instances, 100 customers.
//   Gehring & Homberger    300 instances, 200 to 1,000 customers (CVRPLIB lists the set as "Homberger").
//
// No instance file is part of this repository. Solomon and Gehring & Homberger are read at run time from a
// public mirror pinned to one commit, which allows cross-origin requests. CVRPLIB does not, and the XTW files
// are on no mirror: the visitor provides them, or `scripts/fetch-xtw.mjs` puts them under public/instances/xtw/
// for local use.
//
// catalog.json holds one row per instance: [name, CVRPLIB's number of the instance, customers, fingerprint].
// The fingerprint (instance.ts) is taken from the published file, so the Lab can tell that a file it was given
// is that instance number for number, whatever the file is called and in whichever layout it came.
import rows from './catalog.json' with { type: 'json' };

export type SetId = 'xtw' | 'solomon' | 'homberger';

export interface CatalogEntry {
  set: SetId;
  name: string;
  /** The number of customers (the file has one node more: the depot). */
  customers: number;
  /** CVRPLIB's number of the instance: its download, history and plot pages are addressed by it. */
  cvrplibId: number;
  /** Fingerprint of the published data. */
  fingerprint: string;
}

export interface CatalogSet {
  id: SetId;
  /** The set's name. */
  title: string;
  /** The name CVRPLIB's table lists it under, and its number there. */
  cvrplibName: string;
  cvrplibSetId: number;
  instances: readonly CatalogEntry[];
}

type Row = [name: string, cvrplibId: number, customers: number, fingerprint: string];

function entries(set: SetId, list: unknown): CatalogEntry[] {
  return (list as Row[]).map(([name, cvrplibId, customers, fingerprint]) => ({
    set,
    name,
    customers,
    cvrplibId,
    fingerprint,
  }));
}

/** The sets, the newest first. */
export const catalogSets: readonly CatalogSet[] = [
  { id: 'xtw', title: 'XTW', cvrplibName: 'XTW', cvrplibSetId: 24, instances: entries('xtw', rows.xtw) },
  {
    id: 'solomon',
    title: 'Solomon',
    cvrplibName: 'Solomon',
    cvrplibSetId: 22,
    instances: entries('solomon', rows.solomon),
  },
  {
    id: 'homberger',
    title: 'Gehring & Homberger',
    cvrplibName: 'Homberger',
    cvrplibSetId: 23,
    instances: entries('homberger', rows.homberger),
  },
];

/** Every instance of the three sets. */
export const catalog: readonly CatalogEntry[] = catalogSets.flatMap((set) => set.instances);

const byName = new Map(catalog.map((entry) => [entry.name.toUpperCase(), entry]));
const byFingerprint = new Map(catalog.map((entry) => [entry.fingerprint, entry]));

export function catalogSet(id: SetId): CatalogSet {
  return catalogSets.find((set) => set.id === id) as CatalogSet;
}

/** The catalogue entry of a name ("XTW-n101", "c101", "RC2_10_10"); letter case does not matter. */
export function findInstance(name: string): CatalogEntry | null {
  return byName.get(name.trim().toUpperCase()) ?? null;
}

/**
 * Whose data a parsed file holds. `entry` is the published instance with exactly these data, if any;
 * `nameOnly` is set when there is none but the file carries a published instance's name.
 */
export function identify(
  fingerprint: string,
  name: string
): { entry: CatalogEntry | null; nameOnly: CatalogEntry | null } {
  const entry = byFingerprint.get(fingerprint) ?? null;
  return { entry, nameOnly: entry === null ? findInstance(name) : null };
}

// ---------------------------------------------------------------------------------------------------------
// Where things are

/** CVRPLIB, the publisher of the three sets' best-known table. It sends no cross-origin headers: link, do not fetch. */
export const CVRPLIB_URL = 'https://galgos.inf.puc-rio.br/cvrplib/en';
/** The live table of best-known values of all three sets. */
export const BEST_KNOWN_TABLE_URL = `${CVRPLIB_URL}/vrptw/instances`;
/** CVRPLIB's page on the VRPTW sets and their conventions. */
export const CONVENTIONS_URL = `${CVRPLIB_URL}/vrptw`;
/** CVRPLIB's checker for one solution file; with an account, a better solution can be published from there. */
export const CHECKER_URL = `${CVRPLIB_URL}/check/single`;
/** How the XTW instances were generated (the publisher's document). */
export const XTW_DOCUMENT_URL = 'https://galgos.inf.puc-rio.br/cvrplib/uploads/files/vrptw_challenge/instances.pdf';

/** The commit of the mirror every Solomon and Gehring & Homberger file is read from. */
export const MIRROR_COMMIT = '7474b068a8effa7f39448b241314b615c9271525';
const MIRROR_REPOSITORY = 'PyVRP/Instances';

/** Where public/instances/xtw/ is, below the site's base path. */
export const XTW_LOCAL_DIRECTORY = 'instances/xtw';

export interface InstanceLinks {
  /**
   * The instance file on the mirror, pinned to MIRROR_COMMIT, in the mirror's VRPLIB layout. Both addresses
   * allow cross-origin reads; `cdn` is cached for good, `raw` is the repository itself. Null for XTW.
   */
  mirror: { raw: string; cdn: string } | null;
  /**
   * For XTW: the file's path under public/ ("instances/xtw/XTW-n101.vrp"), to be passed through the site's
   * asset() helper. It is there only where scripts/fetch-xtw.mjs was run. Null for the other sets.
   */
  local: string | null;
  /** CVRPLIB's download of the instance file (the visitor's browser saves it; a page cannot read it). */
  download: string;
  /** CVRPLIB's download of the current best-known solution file. */
  bestKnownFile: string;
  /** CVRPLIB's page of the instance's best-known values over time. */
  history: string;
  /** CVRPLIB's plot of the instance. */
  plot: string;
}

function mirrorPath(entry: CatalogEntry): string {
  if (entry.set === 'solomon') return `VRPTW/Solomon/${entry.name}.vrp`;
  // The mirror keeps the 1,000-customer files at the top and the smaller ones by size.
  return entry.customers === 1000 ? `VRPTW/${entry.name}.vrp` : `VRPTW/GH${entry.customers}/${entry.name}.vrp`;
}

export function instanceLinks(entry: CatalogEntry): InstanceLinks {
  const path = entry.set === 'xtw' ? null : mirrorPath(entry);
  return {
    mirror:
      path === null
        ? null
        : {
            raw: `https://raw.githubusercontent.com/${MIRROR_REPOSITORY}/${MIRROR_COMMIT}/${path}`,
            cdn: `https://cdn.jsdelivr.net/gh/${MIRROR_REPOSITORY}@${MIRROR_COMMIT}/${path}`,
          },
    local: entry.set === 'xtw' ? `${XTW_LOCAL_DIRECTORY}/${entry.name}.vrp` : null,
    download: `${CVRPLIB_URL}/download/instance/${entry.cvrplibId}`,
    bestKnownFile: `${CVRPLIB_URL}/download/bks/${entry.cvrplibId}`,
    history: `${CVRPLIB_URL}/bounds/${entry.cvrplibId}`,
    plot: `${CVRPLIB_URL}/plot/${entry.cvrplibId}`,
  };
}

/** CVRPLIB's archive of a whole set's instance files (.7z). */
export function setArchiveUrl(set: SetId): string {
  return `${CVRPLIB_URL}/download/instance-set/${catalogSet(set).cvrplibSetId}`;
}
