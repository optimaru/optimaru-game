import sys
from math import isqrt
from optimaru import vehicle_routing as vrp

path, seconds = sys.argv[1], float(sys.argv[2])

# The file: "KEY : value" lines, then sections with one row of numbers per node. Node 1 is the depot.
head, table = {}, {}
for line in open(path):
    words = line.split()
    if ":" in line:
        key, value = line.split(":", 1)
        head[key.strip()] = value.strip()
    elif words and words[0].endswith("_SECTION"):
        rows = table[words[0]] = []
    elif words and words[0] != "EOF":
        rows.append([int(float(word)) for word in words[1:]])

# A file with a fleet size counts as Solomon does: tenths, cut off, and the distance alone.
# One without counts as XTW does: whole numbers, rounded, and the fewest routes first.
tenths = "VEHICLES" in head
unit = 10 if tenths else 1
places = table["NODE_COORD_SECTION"]
n = len(places) - 1
demand = [row[0] for row in table["DEMAND_SECTION"]]
windows = [(ready * unit, due * unit) for ready, due in table["TIME_WINDOW_SECTION"]]
if "SERVICE_TIME_SECTION" in table:
    service = [row[0] * unit for row in table["SERVICE_TIME_SECTION"]]
else:
    service = [0] + n * [int(float(head.get("SERVICE_TIME", 0))) * unit]


def distance(a, b):
    square = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2
    return isqrt(100 * square) if tenths else (isqrt(4 * square) + 1) // 2


d = [[distance(a, b) for b in places] for a in places]
route_cost = 0 if tenths else sum(max(row) for row in d)  # one route less outweighs any distance

plan = vrp.VehicleRoutePlan(
    head.get("NAME", path),
    [vrp.Location(0.0, 0.0)] * (n + 1),  # the matrix says how far it is, not the map
    [
        vrp.Vehicle(f"V{k}", int(head["CAPACITY"]), 0, end_location_index=0, fixed_cost=route_cost,
                    departure_time=windows[0][0], max_end_time=windows[0][1])
        for k in range(int(head.get("VEHICLES", n)))
    ],
    [
        vrp.Visit(str(c), str(c), c, demand[c], windows[c][0], windows[c][1] + service[c], service[c],
                  unassigned_penalty_minutes=1)
        for c in range(1, n + 1)
    ],
    durations=[d],
    distances=[d],
)
vrp.solve(plan, time_limit_seconds=seconds / 2, random_seed=1)
if not tenths:
    # The number of routes stands. The rest of the time is for the distance, with the vehicles in use.
    plan.vehicles = [vehicle for vehicle in plan.vehicles if vehicle.visit_indices]
    for vehicle in plan.vehicles:
        vehicle.fixed_cost = 0
vrp.solve(plan, time_limit_seconds=seconds / 2, random_seed=1)

routes = [[int(c) for c in route] for route in plan.routes().values() if route]
total = sum(d[a][b] for route in routes for a, b in zip([0, *route], [*route, 0]))
print(plan.score, "|", len(routes), "routes, distance", total / 10 if tenths else total)

with open(f"{head.get('NAME', 'answer')}.sol", "w") as out:
    for number, route in enumerate(routes, 1):
        print(f"Route #{number}:", *route, file=out)
    print("Cost", total / 10 if tenths else total, file=out)
