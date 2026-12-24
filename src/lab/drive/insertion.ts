// The plan a run of the engine starts from: Solomon's insertion heuristic (I1, Operations Research 35, 1987) with
// distance as its only cost. A route is opened for the customer farthest from the depot and takes in one customer after
// another, each at the place where the detour is shortest, always the one for whom that pays most against a trip of
// their own; when nobody fits in any more, the next route is opened.
//
// It takes some five times as long as the baseline (a twentieth of a second for a thousand customers) and is worth it: on
// the XTW set its plans have 3.4 routes more than the best known on average, the baseline's 8.3 (docs/lab-engine.md).
// Every one of them saves the engine a solve or more.
import type { Problem } from '../problem.ts';

/**
 * Routes for a problem in which every customer can be served by a vehicle of their own: arrays of customers in visit
 * order, without the depot. Deterministic. It keeps every rule but the number of vehicles, which it does not look at.
 *
 * `pull` says how much a long way from the depot speaks for taking a customer along: 2 gives fewer routes, 1 shorter
 * ones.
 *
 * It stops after every customer, for a caller that has other things to do in between.
 */
export function* insertion(problem: Problem, pull: number): Generator<undefined, number[][]> {
  const { n, matrix, demand, ready, due, service, capacity } = problem;
  const nodes = n + 1;
  const routes: number[][] = [];
  // Farthest first; `left` stays in this order.
  const left = Array.from({ length: n }, (_, i) => i + 1).sort((a, b) => matrix[b] - matrix[a] || a - b);

  while (left.length > 0) {
    // The depot is at both ends: `leaves[k]` is when the vehicle is free to leave stop k, `begins[k]` when the service
    // there begins, and `spare[k]` how much later than that it may begin without anybody after it being late.
    const stops = [0, left.shift()!, 0];
    let load = demand[stops[1]];
    const begins: number[] = [];
    const leaves: number[] = [];
    const spare: number[] = [];
    const time = (): void => {
      const last = stops.length - 1;
      begins[0] = leaves[0] = ready[0];
      for (let k = 1; k <= last; k++) {
        const arrival = leaves[k - 1] + matrix[stops[k - 1] * nodes + stops[k]];
        begins[k] = Math.max(arrival, ready[stops[k]]);
        leaves[k] = begins[k] + service[stops[k]];
      }
      spare[last] = due[0] - begins[last];
      for (let k = last - 1; k > 0; k--) {
        const wait = begins[k + 1] - (leaves[k] + matrix[stops[k] * nodes + stops[k + 1]]);
        spare[k] = Math.min(due[stops[k]] - begins[k], spare[k + 1] + wait);
      }
    };
    time();

    for (;;) {
      let next = -1;
      let nextPlace = 0;
      let nextGain = -Infinity;
      for (let at = 0; at < left.length; at++) {
        const customer = left[at];
        if (load + demand[customer] > capacity) continue;
        const row = customer * nodes;
        let place = 0;
        let detour = Infinity;
        for (let k = 1; k < stops.length; k++) {
          const before = stops[k - 1];
          const after = stops[k];
          const arrival = leaves[k - 1] + matrix[before * nodes + customer];
          if (arrival > due[customer]) break; // and, up to rounding, later still at every place after this one
          const way = matrix[before * nodes + customer] + matrix[row + after] - matrix[before * nodes + after];
          if (way >= detour) continue;
          const then = Math.max(arrival, ready[customer]) + service[customer] + matrix[row + after];
          if (then > begins[k] + spare[k]) continue;
          place = k;
          detour = way;
        }
        const gain = pull * matrix[customer] - detour;
        if (gain > nextGain) {
          next = at;
          nextPlace = place;
          nextGain = gain;
        }
      }
      if (next === -1) break;
      const [customer] = left.splice(next, 1);
      stops.splice(nextPlace, 0, customer);
      load += demand[customer];
      time();
      yield;
    }
    routes.push(stops.slice(1, -1));
  }
  return routes;
}
