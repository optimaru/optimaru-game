// Solution files, as CVRPLIB publishes and checks them:
//
//   Route #1: 17 56 47 26
//   Route #2: 18 4 13
//   Cost 14427
//
// A route lists customers in visit order, numbered 1..n, without the depot. The number of route lines is the
// number of vehicles, and Cost is the total distance ("827.3" for the sets counted in tenths).
import { LabError, clip } from './errors.ts';
import type { Rules } from './rules.ts';

export interface ParsedSolution {
  /** One entry per "Route #k:" line, in the order of the file; a line without customers is an empty route. */
  routes: number[][];
  /** The k of each route line. A label only: the numbers need not be consecutive or in order. */
  labels: number[];
  /** The value of the Cost line as written, or null when the file has none. */
  cost: string | null;
  /** The 1-based line of the Cost line, or null. */
  costLine: number | null;
}

// A line of a megabyte must not take a minute to refuse: no two neighbouring parts may match the same characters,
// and the rest of a line is [\s\S]*, which always matches (a dot stops at U+2028, and the search would start over).
const ROUTE_LINE = /^route\s*(?:#\s*)?(\d+)\s*:([\s\S]*)$/i;
const COST_LINE = /^cost\b\s*:?([\s\S]*)$/i;
const COST_VALUE = /^\d+(?:\.\d*)?$/;
const CUSTOMER = /^\d{1,15}$/;

/**
 * Reads a solution file.
 *
 * Accepted: "Cost 827.3" and "Cost: 827.3"; "Route #3:", "Route 3:" and "route#3 :"; any letter case; blank
 * lines; comment lines (starting with # or //); routes in any order; a route line without customers; CRLF, tabs,
 * trailing spaces, a byte-order mark; a file without a Cost line.
 * Refused, with a LabError that names the line: any other line, a route entry that is not a non-negative
 * integer, two lines with the same route number, two Cost lines, a file without a route line.
 * Whether the customers exist and are visited once is the checker's question, not the parser's.
 */
export function parseSolution(text: string): ParsedSolution {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = clean.split(/\r\n|\n|\r/);
  const routes: number[][] = [];
  const labels: number[] = [];
  const seen = new Set<number>();
  let cost: string | null = null;
  let costLine: number | null = null;

  for (let index = 0; index < lines.length; index++) {
    const line = index + 1;
    const content = lines[index].trim();
    if (content === '' || content.startsWith('#') || content.startsWith('//')) continue;

    const route = ROUTE_LINE.exec(content);
    if (route !== null) {
      const label = Number(route[1]);
      if (seen.has(label)) {
        throw new LabError('route-duplicate', `route number ${label} appears twice`, { number: label }, line);
      }
      seen.add(label);
      const customers: number[] = [];
      const rest = route[2].trim();
      if (rest !== '') {
        for (const token of rest.split(/\s+/)) {
          if (!CUSTOMER.test(token)) {
            throw new LabError(
              'customer-bad',
              `expected customer numbers separated by spaces, found "${clip(token)}"`,
              { token: clip(token) },
              line
            );
          }
          customers.push(Number(token));
        }
      }
      routes.push(customers);
      labels.push(label);
      continue;
    }

    const costMatch = COST_LINE.exec(content);
    if (costMatch !== null) {
      if (cost !== null) {
        throw new LabError('cost-duplicate', 'a second Cost line', {}, line);
      }
      const value = costMatch[1].trim();
      if (!COST_VALUE.test(value)) {
        throw new LabError(
          'cost-bad',
          `expected a number after Cost, found "${clip(value)}"`,
          { token: clip(value) },
          line
        );
      }
      cost = value;
      costLine = line;
      continue;
    }

    throw new LabError(
      'line-unexpected',
      `expected "Route #k: ..." or "Cost ...", found "${clip(content)}"`,
      { text: clip(content) },
      line
    );
  }

  if (routes.length === 0) {
    throw new LabError('solution-empty', 'the file has no "Route #k:" line', {});
  }
  return { routes, labels, cost, costLine };
}

/**
 * Writes a solution file in the layout of CVRPLIB's own best-known files: the routes that visit someone,
 * numbered from 1 in the order given, each as "Route #k: c1 c2 ..." with single spaces and no trailing space,
 * then "Cost <distance>", every line ending in a line feed.
 *
 * `distance` is the total distance in the rules' unit, as the checker returned it: the file never states a
 * cost other than the recomputed one.
 */
export function formatSolution(routes: readonly (readonly number[])[], rules: Rules, distance: number): string {
  let text = '';
  let number = 0;
  for (const route of routes) {
    if (route.length === 0) continue;
    number += 1;
    text += `Route #${number}: ${route.join(' ')}\n`;
  }
  return `${text}Cost ${rules.formatDistance(distance)}\n`;
}
