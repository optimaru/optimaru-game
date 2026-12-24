# Local search with simulated annealing.
#
# It starts from the nearest neighbour's routes, or from the answer you chose to improve (lab.start),
# and makes small changes until the time is up. A change for the better stays. One for the worse stays
# now and then: often at the beginning, hardly ever at the end, so that the search does not get stuck
# early. A change that breaks a rule is never made: every plan is a valid answer.
#
# Ideas to go on: other changes (two customers swap places, a piece of a route turns around); take a
# whole neighbourhood out and put it back customer by customer; allow lateness for a while, at a price.
from math import inf, log


def solve(problem, lab):
    n, d, capacity = problem.n, problem.d, problem.capacity
    demand, ready, due, service = problem.demand, problem.ready, problem.due, problem.service
    max_routes = n if problem.vehicles is None else problem.vehicles
    customers = range(1, n + 1)

    def random(count):  # 0 to count - 1
        return int(lab.random() * count)

    def distance(route):
        """The distance of a route, or infinity when it breaks a rule."""
        load, time, at, length = 0, ready[0], 0, 0
        for c in route:
            load += demand[c]
            time += d[at][c]
            if time < ready[c]:
                time = ready[c]  # whoever is early waits
            if load > capacity or time > due[c]:
                return inf
            time += service[c]
            length += d[at][c]
            at = c
        return inf if time + d[at][0] > due[0] else length + d[at][0]

    def nearest_neighbour():
        """A first plan: every route goes on to the customer that costs the least distance and time."""
        left, plan = set(customers), []
        while left:
            route, at, time = [], 0, ready[0]
            while True:
                following, least = 0, inf
                for c in left:
                    price = d[at][c] + max(d[at][c], ready[c] - time)
                    # Somebody who cannot be served even alone still gets a route: the checker says why.
                    if price < least and (at == 0 or distance([*route, c]) < inf):
                        following, least = c, price
                if following == 0:
                    break
                time = max(time + d[at][following], ready[following]) + service[following]
                at = following
                route.append(at)
                left.remove(at)
            plan.append(route)
        return plan

    given = lab.start or []
    complete = sorted(c for route in given for c in route) == list(customers)
    usable = complete and len(given) <= max_routes and all(distance(route) < inf for route in given)
    answer = given if usable else nearest_neighbour()
    lab.report(answer)
    # Where fewer routes come first, a route has a price besides its distance (toll, below).
    routes_first = problem.objective == "routes-then-distance" or len(answer) > max_routes
    # A few empty routes, for changes that need a new one.
    routes = answer + [[] for _ in range(min(5, max_routes - len(answer)))]
    lengths = [distance(route) for route in routes]
    leg = sum(lengths) / n  # the distance per customer: the measure of all prices below
    if leg == inf:
        return answer

    # For every customer the route it is on, and the 25 customers that could best come after it: in
    # time, close, and without a long wait. 0 is the depot.
    where = {c: r for r, route in enumerate(routes) for c in route}
    after = {}
    for c in customers:
        to, first, last = d[c], ready[c] + service[c], due[c] + service[c]
        in_time = [v for v in customers if v != c and first + to[v] <= due[v]]
        in_time.sort(key=lambda v: to[v] + 0.2 * max(0, ready[v] - last - to[v]))
        after[c] = [*in_time[:25], 0]

    # The price of a route falls with its number of customers: taking one more out of a short route
    # pays, until nobody is left.
    toll = [8 * leg * (1 - 0.8**count) if routes_first else 0 for count in range(n + 1)]

    def used():
        return [route for route in routes if route]

    def value():
        """What counts in the end: the distance, or the number of routes before it."""
        return sum(lengths) + (len(used()) * 1e9 if routes_first else 0)

    best = value()
    time_limit = lab.time_left() or 1
    steps = 0
    while True:
        if steps % 100 == 0:
            left = lab.time_left() / time_limit  # from 1 to 0
            if left <= 0:
                break
            heat = 0.3 * leg * 0.1 ** (1 - left)
        steps += 1

        # The change: after customer c comes v.
        c = 1 + random(n)
        v = after[c][random(len(after[c]))]
        a = where[c]
        b = where[v] if v else random(len(routes))
        A = routes[a]
        end = A.index(c) + 1
        if a != b and random(2) == 0:
            # The two routes swap their ends: what comes after c, and v with what comes after it.
            B = routes[b]
            j = B.index(v) if v else len(B)
            changes = {a: A[:end] + B[j:], b: B[:j] + A[end:]}
        else:
            # c, with up to two customers that come before it, moves to the place before v.
            begin = max(0, end - 1 - random(3))
            piece = A[begin:end]
            if v in piece:
                continue
            changes = {a: A[:begin] + A[end:]}
            B = changes.get(b, routes[b])
            j = B.index(v) if v else len(B)
            changes[b] = B[:j] + piece + B[j:]

        # What it costs, and whether it stays.
        cost = 0
        for r, route in changes.items():
            cost += distance(route) - lengths[r] + toll[len(route)] - toll[len(routes[r])]
        if cost >= -heat * log(1 - lab.random()):
            continue
        for r, route in changes.items():
            routes[r] = route
            lengths[r] = distance(route)
            for x in route:
                where[x] = r
        if cost < 0 and value() < best:
            best = value()
            answer = used()
            lab.report(answer)
    print(steps, "changes tried")
    return answer
