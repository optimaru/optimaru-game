# A nearest feasible neighbour. Every number of `problem` is an integer, in one unit:
#   problem.n           customers are 1..n; node 0 is the depot
#   problem.d[i][j]     distance = travel time from i to j
#   problem.demand[i]   and problem.capacity
#   problem.ready[i], problem.due[i]   service must start within this window; early vehicles wait
#   problem.service[i]  how long the service takes
#   problem.due[0]      every route must be back at the depot by then
#   problem.vehicles    the most routes allowed, or None for no limit
# Return the routes: lists of customers in visit order, without the depot.
def solve(problem, lab):
    d, demand, ready, due, service = problem.d, problem.demand, problem.ready, problem.due, problem.service
    left = list(range(1, problem.n + 1))
    routes = []

    while left:
        route, at, time, load = [], 0, ready[0], 0
        while True:
            # The unserved customer that can still be added and costs the least:
            # the distance there plus the time until its service starts.
            following, least, begin = None, float("inf"), 0
            for c in left:
                start = max(time + d[at][c], ready[c])
                if load + demand[c] > problem.capacity or start > due[c]:
                    continue
                if start + service[c] + d[c][0] > due[0]:
                    continue
                cost = d[at][c] + start - time
                if cost < least:
                    following, least, begin = c, cost, start
            if following is None:
                break
            route.append(following)
            left.remove(following)
            load += demand[following]
            time = begin + service[following]
            at = following
        if not route:
            # Nobody left can be served even alone: one route each, and the checker says why.
            return routes + [[c] for c in left]
        routes.append(route)
    return routes
