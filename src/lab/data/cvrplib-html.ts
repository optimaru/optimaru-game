// Reads the two CVRPLIB pages the best-known snapshot is made from: the table of all VRPTW instances, and an
// instance's history of best-known values. Used by scripts/update-bks.mjs; nothing here runs on the site.
//
// A history page also says who reported each value. That column is never read: this repository names nobody
// who holds a best-known solution.

export interface TableRow {
  /** The set's name as the table writes it: "Solomon", "Homberger", "XTW". */
  set: string;
  /** CVRPLIB's number of the instance. */
  id: number;
  name: string;
  customers: number;
  /** The fleet size, or null where the table shows none. */
  vehicles: number | null;
  capacity: number;
  /** Routes of the best-known solution, where the table states them ("9 / 14,427"), else null. */
  routes: number | null;
  /** The best-known cost as written, without thousands separators: "14427", "827.3". */
  cost: string;
  optimal: boolean;
}

export interface TablePage {
  sets: { name: string; id: number }[];
  rows: TableRow[];
}

export interface HistoryRow {
  /** Routes, where the value is written "routes / cost", else null. */
  routes: number | null;
  cost: string;
  /** When the value was accepted, as ISO 8601 in UTC ("2026-12-22T14:36:08Z"). */
  time: string;
  /** True for the row marked as the current best-known value. */
  current: boolean;
}

export interface HistoryPage {
  name: string;
  /** The newest first, as on the page; the last row is the value the set was published with. */
  rows: HistoryRow[];
}

function plain(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&mdash;|&#8212;|&#x2014;/gi, '\u2014')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "$14{,}427$" (the pages typeset numbers as TeX) -> "14427". */
function mathText(html: string): string {
  return plain(html).replace(/\$/g, '').replace(/\{,\}/g, '').replace(/,/g, '').trim();
}

function cells(row: string): string[] {
  return Array.from(row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g), (match) => match[1]);
}

function wholeNumber(text: string, what: string): number {
  if (!/^\d+$/.test(text)) throw new Error(`CVRPLIB page: ${what} is "${text}", expected a whole number`);
  return Number(text);
}

/** "9 / 14427" -> routes 9, cost "14427"; "827.3" -> routes null, cost "827.3". */
function bestKnownValue(text: string, what: string): { routes: number | null; cost: string } {
  const match = /^(?:(\d+)\s*\/\s*)?(\d+(?:\.\d+)?)$/.exec(text);
  if (match === null) throw new Error(`CVRPLIB page: ${what} is "${text}", expected "cost" or "routes / cost"`);
  return { routes: match[1] === undefined ? null : Number(match[1]), cost: match[2] };
}

/** Reads the table of all VRPTW instances (BEST_KNOWN_TABLE_URL). Throws when the page is not laid out as expected. */
export function parseInstanceTable(html: string): TablePage {
  const sets: { name: string; id: number }[] = [];
  const rows: TableRow[] = [];
  let set: string | null = null;
  for (const row of html.split(/<tr\b/).slice(1)) {
    const heading = /Set\s*<strong>([^<]+)<\/strong>/.exec(row);
    if (heading !== null) {
      const archive = /\/download\/instance-set\/(\d+)/.exec(row);
      if (archive === null) throw new Error(`CVRPLIB table: set ${heading[1]} has no archive link`);
      set = heading[1].trim();
      sets.push({ name: set, id: Number(archive[1]) });
      continue;
    }
    const link = /href="[^"]*\/download\/instance\/(\d+)"[^>]*>\s*([^<\s]+)\s*<\/a>/.exec(row);
    if (link === null) continue;
    const name = link[2];
    if (set === null) throw new Error(`CVRPLIB table: instance ${name} comes before any set`);
    const columns = cells(row);
    if (columns.length < 6) throw new Error(`CVRPLIB table: the row of ${name} has ${columns.length} cells`);
    const vehicles = mathText(columns[2]);
    const flag = plain(columns[5]).toLowerCase();
    if (flag !== 'yes' && flag !== 'no') throw new Error(`CVRPLIB table: Opt of ${name} is "${flag}"`);
    rows.push({
      set,
      id: Number(link[1]),
      name,
      customers: wholeNumber(mathText(columns[1]), `|C| of ${name}`),
      vehicles: /^\d+$/.test(vehicles) ? Number(vehicles) : null,
      capacity: wholeNumber(mathText(columns[3]), `Q of ${name}`),
      ...bestKnownValue(mathText(columns[4]), `UB of ${name}`),
      optimal: flag === 'yes',
    });
  }
  if (rows.length === 0) throw new Error('CVRPLIB table: no instance row found');
  return { sets, rows };
}

/** Reads an instance's history page (InstanceLinks.history). The reporter column is skipped. */
export function parseHistoryPage(html: string): HistoryPage {
  const title = /Bound History:\s*(?:Instance\s+)?(?:<[^>]*>\s*)*([A-Za-z0-9_-]+)/.exec(html);
  if (title === null) throw new Error('CVRPLIB history page: no "Bound History" title');
  const body = /<tbody>([\s\S]*?)<\/tbody>/.exec(html);
  if (body === null) throw new Error(`CVRPLIB history page of ${title[1]}: no table body`);
  const rows: HistoryRow[] = [];
  for (const row of body[1].split(/<tr\b/).slice(1)) {
    const columns = cells(row);
    if (columns.length < 4) throw new Error(`CVRPLIB history page of ${title[1]}: a row has ${columns.length} cells`);
    const stamp = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(plain(columns[3]));
    if (stamp === null) {
      throw new Error(`CVRPLIB history page of ${title[1]}: time is "${plain(columns[3])}"`);
    }
    rows.push({
      ...bestKnownValue(mathText(columns[0]), `a value of ${title[1]}`),
      // The site's times are UTC: they equal the Last-Modified headers of the files uploaded with them.
      time: `${stamp[1]}-${stamp[2]}-${stamp[3]}T${stamp[4]}:${stamp[5]}:${stamp[6]}Z`,
      current: /\bBKS\b/.test(plain(columns[1])),
    });
  }
  if (rows.length === 0) throw new Error(`CVRPLIB history page of ${title[1]}: no row`);
  return { name: title[1], rows };
}
