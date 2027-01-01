// A nearest feasible neighbour. Every number of `problem` is an integer, in one unit:
//   problem.n          customers are 1..n; node 0 is the depot
//   problem.matrix     distance = travel time from i to j at matrix[i * (n + 1) + j]
//   problem.demand[i]  and problem.capacity
//   problem.ready[i], problem.due[i]   service must start within this window; early vehicles wait
//   problem.service[i] how long the service takes
//   problem.due[0]     every route must be back at the depot by then
//   problem.vehicles   the most routes allowed, or null for no limit
// Return the routes: arrays of customers in visit order, without the depot.
export function solve(problem) {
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
