export function solve(problem, lab) {
  const { n, d, demand, ready, due, service, capacity } = problem;

  // Whether a route keeps the rules. A vehicle that comes early waits.
  function works(route) {
    let time = ready[0];
    let load = 0;
    let at = 0;
    for (const c of route) {
      time = Math.max(time + d[at][c], ready[c]);
      load += demand[c];
      if (time > due[c] || load > capacity) return false;
      time += service[c];
      at = c;
    }
    return time + d[at][0] <= due[0];
  }

  const customers = Array.from({ length: n }, (_, i) => i + 1);
  customers.sort((a, b) => due[a] - due[b]);
  const routes = [];
  for (const c of customers) {
    const route = routes.find((route) => works([...route, c]));
    if (route) route.push(c);
    else routes.push([c]);
  }
  console.log(routes.length, 'routes with', lab.timeLeft(), 'ms to spare');
  return routes;
}
