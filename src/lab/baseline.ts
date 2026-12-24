// The baseline solver: the first rung of the Lab's ladder (baseline, the engine at a few time limits, best
// known), and the kernel of the starter code a visitor edits.
//
// It is a nearest feasible neighbour: a route leaves the depot and keeps going to the unserved customer that
// costs the least distance and time, as long as some customer can still be added without breaking the
// capacity, a window or the depot's closing time; then the next route starts. The cost of going to a customer
// is the distance there plus the time until its service starts (travel and waiting), so a customer who is
// near but opens late is not preferred over one who can be served now.
//
// It is quick (quadratic in the customers: about 10 ms at 1,000) and far from good, which is its job: on the
// three sets it is 50 to 80 % longer than the best known (docs/lab-data.md has the numbers). On every
// instance of the three sets its answer is feasible, the fleet limit of Solomon and Gehring & Homberger
// included; the real-file suite checks all 456.
import type { Problem } from './problem.ts';

/** Routes for a problem: arrays of customers (1..n) in visit order, without the depot. Deterministic. */
export function baseline(problem: Problem): number[][] {
  const { n, matrix, demand, ready, due, service, capacity } = problem;
  const nodes = n + 1;
  const served = new Uint8Array(nodes);
  const routes: number[][] = [];
  let left = n;

  while (left > 0) {
    const route: number[] = [];
    let at = 0;
    let time = ready[0];
    let load = 0;
    for (;;) {
      let next = -1;
      let nextCost = Infinity;
      let nextStart = 0;
      for (let c = 1; c <= n; c++) {
        if (served[c] === 1 || load + demand[c] > capacity) continue;
        const arrival = time + matrix[at * nodes + c];
        if (arrival > due[c]) continue;
        const start = Math.max(arrival, ready[c]);
        if (start + service[c] + matrix[c * nodes] > due[0]) continue;
        const cost = matrix[at * nodes + c] + (start - time);
        if (cost < nextCost) {
          next = c;
          nextCost = cost;
          nextStart = start;
        }
      }
      if (next === -1) break;
      route.push(next);
      served[next] = 1;
      left -= 1;
      load += demand[next];
      time = nextStart + service[next];
      at = next;
    }
    if (route.length === 0) {
      // Nobody left can be served even by a route of their own. Give each one, so the answer is complete,
      // and let the checker say what is wrong with it.
      for (let c = 1; c <= n; c++) if (served[c] === 0) routes.push([c]);
      break;
    }
    routes.push(route);
  }
  return routes;
}

/**
 * The same solver as plain JavaScript text, for the editor a visitor starts from: a function
 * `solve(problem)` that returns routes. baseline.test.ts runs this text and holds it to `baseline` above, so
 * what the visitor reads is what the baseline rung ran.
 */
export const baselineSource = `// A nearest feasible neighbour. Every number of \`problem\` is an integer, in one unit:
//   problem.n          customers are 1..n; node 0 is the depot
//   problem.matrix     distance = travel time from i to j at matrix[i * (n + 1) + j]
//   problem.demand[i]  and problem.capacity
//   problem.ready[i], problem.due[i]   service must start within this window; early vehicles wait
//   problem.service[i] how long the service takes
//   problem.due[0]     every route must be back at the depot by then
//   problem.vehicles   the most routes allowed, or null for no limit
// Return the routes: arrays of customers in visit order, without the depot.
function solve(problem) {
  const { n, matrix, demand, ready, due, service, capacity } = problem;
  const nodes = n + 1;
  const served = new Uint8Array(nodes);
  const routes = [];
  let left = n;

  while (left > 0) {
    const route = [];
    let at = 0;
    let time = ready[0];
    let load = 0;
    for (;;) {
      // The unserved customer that can still be added and costs the least:
      // the distance there plus the time until its service starts.
      let next = -1;
      let nextCost = Infinity;
      let nextStart = 0;
      for (let c = 1; c <= n; c++) {
        if (served[c] === 1 || load + demand[c] > capacity) continue;
        const arrival = time + matrix[at * nodes + c];
        if (arrival > due[c]) continue;
        const start = Math.max(arrival, ready[c]);
        if (start + service[c] + matrix[c * nodes] > due[0]) continue;
        const cost = matrix[at * nodes + c] + (start - time);
        if (cost < nextCost) {
          next = c;
          nextCost = cost;
          nextStart = start;
        }
      }
      if (next === -1) break;
      route.push(next);
      served[next] = 1;
      left -= 1;
      load += demand[next];
      time = nextStart + service[next];
      at = next;
    }
    if (route.length === 0) {
      // Nobody left can be served even alone: one route each, and the checker says why.
      for (let c = 1; c <= n; c++) if (served[c] === 0) routes.push([c]);
      break;
    }
    routes.push(route);
  }
  return routes;
}
`;
