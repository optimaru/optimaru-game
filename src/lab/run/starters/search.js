// Local search with simulated annealing.
//
// It starts from the nearest neighbour's routes, or from the answer you chose to improve (lab.start),
// and makes small changes until the time is up. A change for the better stays. One for the worse stays
// now and then: often at the beginning, hardly ever at the end, so that the search does not get stuck
// early. A change that breaks a rule is never made: every plan is a valid answer.
//
// Ideas to go on: other changes (two customers swap places, a piece of a route turns around); take a
// whole neighbourhood out and put it back customer by customer; allow lateness for a while, at a price.
export function solve(problem, lab) {
  const { n, d, demand, ready, due, service, capacity } = problem;
  const maxRoutes = problem.vehicles ?? n;
  const customers = Array.from({ length: n }, (_, i) => i + 1);
  const random = (count) => Math.floor(lab.random() * count); // 0 to count - 1

  // The distance of a route, or Infinity when it breaks a rule.
  function distance(route) {
    let [load, time, at, length] = [0, ready[0], 0, 0];
    for (const c of route) {
      load += demand[c];
      time = Math.max(time + d[at][c], ready[c]); // whoever is early waits
      if (load > capacity || time > due[c]) return Infinity;
      time += service[c];
      length += d[at][c];
      at = c;
    }
    return time + d[at][0] > due[0] ? Infinity : length + d[at][0];
  }

  // A first plan: every route goes on to the customer that costs the least distance and time.
  function nearestNeighbour() {
    const left = new Set(customers);
    const plan = [];
    while (left.size > 0) {
      const route = [];
      for (let at = 0, time = ready[0]; ; at = route.at(-1)) {
        const price = (c) => d[at][c] + Math.max(d[at][c], ready[c] - time);
        let next = 0;
        for (const c of left) {
          const cheaper = next === 0 || price(c) < price(next);
          // Somebody who cannot be served even alone still gets a route: the checker says why.
          if (cheaper && (at === 0 || distance([...route, c]) < Infinity)) next = c;
        }
        if (next === 0) break;
        time = Math.max(time + d[at][next], ready[next]) + service[next];
        route.push(next);
        left.delete(next);
      }
      plan.push(route);
    }
    return plan;
  }

  const given = lab.start ?? [];
  const complete = String(given.flat().sort((a, b) => a - b)) === String(customers);
  const usable = complete && given.length <= maxRoutes && given.every((route) => distance(route) < Infinity);
  let answer = usable ? given : nearestNeighbour();
  lab.report(answer);
  // Where fewer routes come first, a route has a price besides its distance (toll, below).
  const routesFirst = problem.objective === 'routes-then-distance' || answer.length > maxRoutes;
  // A few empty routes, for changes that need a new one.
  const routes = [...answer, ...Array.from({ length: Math.min(5, maxRoutes - answer.length) }, () => [])];
  const lengths = routes.map(distance);
  const total = () => lengths.reduce((sum, length) => sum + length, 0);
  const leg = total() / n; // the distance per customer: the measure of all prices below
  if (leg === Infinity) return answer;

  // For every customer the route it is on, and the 25 customers that could best come after it: in
  // time, close, and without a long wait. 0 is the depot.
  const [where, after] = [[], []];
  routes.forEach((route, r) => route.forEach((c) => (where[c] = r)));
  for (const c of customers) {
    const price = (v) => d[c][v] + 0.2 * Math.max(0, ready[v] - due[c] - service[c] - d[c][v]);
    const inTime = customers.filter((v) => v !== c && ready[c] + service[c] + d[c][v] <= due[v]);
    after[c] = [...inTime.sort((v, w) => price(v) - price(w)).slice(0, 25), 0];
  }

  // The price of a route falls with its number of customers: taking one more out of a short route
  // pays, until nobody is left.
  const toll = (route) => (routesFirst ? 8 * leg * (1 - 0.8 ** route.length) : 0);
  // What counts in the end: the distance, or the number of routes before it.
  const used = () => routes.filter((route) => route.length > 0);
  const value = () => total() + (routesFirst ? used().length * 1e9 : 0);

  let best = value();
  let heat = 0;
  let steps = 0;
  for (const time = lab.timeLeft() || 1; ; steps++) {
    if (steps % 100 === 0) {
      const left = lab.timeLeft() / time; // from 1 to 0
      if (left <= 0) break;
      heat = 0.3 * leg * 0.1 ** (1 - left);
    }

    // The change: after customer c comes v.
    const c = 1 + random(n);
    const v = after[c][random(after[c].length)];
    const a = where[c];
    const b = v === 0 ? random(routes.length) : where[v];
    const A = routes[a];
    const end = A.indexOf(c) + 1;
    const changes = new Map();
    if (a !== b && random(2) === 0) {
      // The two routes swap their ends: what comes after c, and v with what comes after it.
      const B = routes[b];
      const j = v === 0 ? B.length : B.indexOf(v);
      changes.set(a, [...A.slice(0, end), ...B.slice(j)]);
      changes.set(b, [...B.slice(0, j), ...A.slice(end)]);
    } else {
      // c, with up to two customers that come before it, moves to the place before v.
      const from = Math.max(0, end - 1 - random(3));
      changes.set(a, [...A.slice(0, from), ...A.slice(end)]);
      const B = changes.get(b) ?? routes[b];
      const j = v === 0 ? B.length : B.indexOf(v);
      if (j < 0) continue;
      changes.set(b, [...B.slice(0, j), ...A.slice(from, end), ...B.slice(j)]);
    }

    // What it costs, and whether it stays.
    let cost = 0;
    for (const [r, route] of changes) cost += distance(route) - lengths[r] + toll(route) - toll(routes[r]);
    if (cost >= -heat * Math.log(1 - lab.random())) continue;
    for (const [r, route] of changes) {
      routes[r] = route;
      lengths[r] = distance(route);
      for (const x of route) where[x] = r;
    }
    if (cost < 0 && value() < best) {
      best = value();
      answer = used();
      lab.report(answer);
    }
  }
  console.log(`${steps} changes tried`);
  return answer;
}
