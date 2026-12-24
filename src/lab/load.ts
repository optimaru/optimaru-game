// Loads a published instance by its catalogue entry: Solomon and Gehring & Homberger from the public mirror, XTW
// from the site's own folder where scripts/fetch-xtw.mjs has filled it (local use only: its files may not be
// deployed, see docs/lab-data.md, so on the public site this fails and the visitor provides the file).
//
// Whatever arrives is parsed and held against the catalogue's fingerprint, so an answer of the wrong kind (a
// host's "not found" page, a changed file) is never taken for the instance.
import { instanceLinks } from './data/catalog.ts';
import type { CatalogEntry } from './data/catalog.ts';
import { LabError } from './errors.ts';
import { parseInstance } from './instance.ts';
import type { Instance } from './instance.ts';

export interface LoadInstanceOptions {
  /** Turns a path under public/ into an address: the site's `asset` (src/lib/paths.ts). Default: "/" + path. */
  asset?: (path: string) => string;
  /** Stops the download; the promise then rejects with the signal's reason. */
  signal?: AbortSignal;
  /** Used instead of the global fetch (tests). */
  fetch?: (url: string, init: { signal?: AbortSignal }) => Promise<Pick<Response, 'ok' | 'status' | 'text'>>;
}

/** The addresses an instance is read from, in the order they are tried. */
export function instanceAddresses(
  entry: CatalogEntry,
  asset: (path: string) => string = (path) => `/${path}`
): string[] {
  const { mirror, local } = instanceLinks(entry);
  if (mirror !== null) return [mirror.cdn, mirror.raw];
  return local === null ? [] : [asset(local)];
}

/**
 * Downloads and parses a published instance. Rejects with LabError 'instance-unavailable' when no address
 * delivered it: offer the visitor `instanceLinks(entry).download` and a file picker then.
 */
export async function loadInstance(entry: CatalogEntry, options: LoadInstanceOptions = {}): Promise<Instance> {
  const { asset, signal } = options;
  const get = options.fetch ?? ((url, init) => fetch(url, init));
  const reasons: string[] = [];
  for (const url of instanceAddresses(entry, asset)) {
    try {
      const response = await get(url, { signal });
      if (!response.ok) {
        reasons.push(`HTTP ${response.status}`);
        continue;
      }
      const instance = parseInstance(await response.text(), { fileName: `${entry.name}.vrp` });
      if (instance.fingerprint === entry.fingerprint) return instance;
      reasons.push('the file holds other data than the published instance');
    } catch (error) {
      signal?.throwIfAborted();
      reasons.push(error instanceof Error ? error.message : String(error));
    }
  }
  const reason = reasons.join('; ');
  throw new LabError('instance-unavailable', `${entry.name} could not be loaded (${reason})`, {
    name: entry.name,
    set: entry.set,
    reason,
  });
}
