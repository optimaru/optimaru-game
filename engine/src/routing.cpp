// The routing module: optimaru's vehicle routing use case as a capacitated vehicle routing problem with time
// windows, exactly as RoutingProblem and RoutingSolution in src/lib/engine/types.ts describe it. Node 0 is
// the depot and nodes 1..n are the customers; the engine's visit i is customer i + 1.
//
// How the problem maps to the engine (optimaru 0.20.0, optimaru/vehicle_routing/cpp/vrp):
//   - one matrix is both the duration matrix (windows, travelTimeCost: the objective) and the distance
//     matrix (required, read by a cost that weighs 0);
//   - every vehicle starts and ends at the depot (endLocationIndex = 0: a closed route), leaves at
//     ready[0] and has maxEndTime = due[0] (0 = no closing time);
//   - a customer's window bounds the start of its service, the engine's deadline bounds arrival + service:
//     maxEndTime = due + service;
//   - a customer left out costs 1 on the medium level (unassignedPenaltyMinutes = 1; the engine's automatic
//     value, service / 60, is 0 for a short service);
//   - vehicleFixedCost is Vehicle::fixedCost (vehicleFixedCost, soft, weight 1);
//   - latePenaltyPerMinute moves maxEndTimeCost (late minutes of 60 time units per customer, every started
//     minute counts) and vehicleMaxEndTimeCost (time units past the depot's closing) to the soft level;
//   - lateUnitsPerLeftOut U moves those two to the medium level instead, beside the customers left out: a time
//     unit late counts 1 and a customer left out counts U. The engine gets every time 60 times as large, so
//     that its started minutes are the problem's time units; its soft level then counts 60 per unit of
//     distance, and scoreOf divides that away. The solve ends at the first plan with nobody late or left out
//     (the engine's target_score);
//   - search 'distance' changes how the search spends its steps (configureForDistance) and nothing else.
//
// Customers that are decided already (RoutingProblem.fixed) are no visits of the engine's plan. A vehicle that has some
// begins where they end: at the last of them, in the minute its service ends, with the capacity they leave. What such
// a vehicle costs when nothing follows is a constant beside the engine's score (Problem::settledCost). The engine
// charges a route nothing while it is empty and its way home once it holds a visit, so a first visit would seem to
// cost the way home as well, which is in the constant already: Vehicle::fixedCost, the engine's price for a route with
// a visit in it, is minus that way home. No two such vehicles are alike to the engine, as each begins somewhere else.
#include <algorithm>
#include <cstdint>
#include <memory>
#include <string>
#include <utility>
#include <vector>

#include "common.hpp"

#include "optimaru/score/levels.hpp"
#include "vrp/constraints.hpp"
#include "vrp/model/domain.hpp"
#include "vrp/score/calculation/score_calculator.hpp"
#include "vrp/solver.hpp"

namespace {

using emscripten::val;
using play::Reader;
using play::refuse;

constexpr std::int64_t kMaxInt32 = 2147483647;
// Above this a matrix does not fit in the memory of a browser tab anyway.
constexpr std::int64_t kMaxNodes = 10001;
constexpr std::int64_t kMaxVehicles = 100000;
// One late minute is this many time units (the engine's maxEndTimeCost).
constexpr std::int64_t kMinute = 60;
constexpr std::int64_t kMaxLateUnitsPerLeftOut = 1000000;
// The engine folds the medium level into its soft level as medium * 10^9 + soft: a soft total of 10^9 or
// more would outweigh a customer left out.
constexpr double kSoftLimit = static_cast<double>(vrp::kMediumUnit);
constexpr double kExactLimit = static_cast<double>(play::kMaxExact);

// A vehicle when the engine takes over: at the depot, about to leave, or where the customers it has been given already
// (RoutingProblem.fixed) end.
struct Standing {
    std::vector<int> served;  // those customers, in visit order
    int node = 0;
    std::int64_t leaves = 0;
    std::int64_t load = 0;
    std::int64_t spent = 0;  // soft: the vehicle's fixed cost, the legs so far and the price of lateness so far
    // Soft, and only if nothing follows: the way home, and what it adds to the price of coming back late.
    std::int64_t wayHome = 0;
};

struct Problem {
    int nodes = 0;  // n + 1
    int vehicles = 0;
    std::int64_t capacity = 0;
    std::vector<std::int64_t> matrix;  // nodes x nodes, row-major
    std::vector<std::int64_t> demand;
    std::vector<std::int64_t> ready;
    std::vector<std::int64_t> due;
    std::vector<std::int64_t> service;
    std::int64_t fixedCost = 0;
    std::int64_t latePenalty = 0;          // per late minute; 0 = lateness is not priced
    std::int64_t lateUnitsPerLeftOut = 0;  // 0 = lateness is not counted beside the customers left out
    bool searchForDistance = false;
    std::vector<Standing> standing;  // per vehicle: where the engine takes over
    std::int64_t settledCost = 0;    // soft: what the engine's score leaves out (Standing)

    int customers() const { return nodes - 1; }
    std::int64_t leg(int from, int to) const {
        return matrix[static_cast<std::size_t>(from) * static_cast<std::size_t>(nodes) +
                      static_cast<std::size_t>(to)];
    }
    bool depotCloses() const { return due[0] > 0; }
    std::int64_t lateReturn(std::int64_t back) const {
        return depotCloses() ? std::max<std::int64_t>(0, back - due[0]) : 0;
    }
    bool countsLateUnits() const { return lateUnitsPerLeftOut > 0; }
    // How many of the engine's time units one time unit of the problem is.
    std::int64_t timeScale() const { return countsLateUnits() ? kMinute : 1; }
};

// Per vehicle: its customers in visit order, those it has been given already included.
using Routes = std::vector<std::vector<int>>;

std::string entry(const char* field, std::size_t index) {
    return std::string("problem.") + field + "[" + std::to_string(index) + "]";
}

// Refuses numbers that would leave the range where the engine's score is exact and its levels stay in
// order. The bounds are worst cases over every plan the search may pass through, not only good ones.
void checkRange(const Problem& problem) {
    const double customers = problem.customers();
    const double routes = std::min<double>(problem.vehicles, customers);
    double longestLeg = 0;
    for (const std::int64_t leg : problem.matrix) longestLeg = std::max(longestLeg, static_cast<double>(leg));
    double latestReady = 0;
    double totalService = 0;
    double totalDemand = 0;
    for (std::size_t i = 0; i < problem.ready.size(); ++i) {
        latestReady = std::max(latestReady, static_cast<double>(problem.ready[i]));
        totalService += static_cast<double>(problem.service[i]);
        totalDemand += static_cast<double>(problem.demand[i]);
    }
    if (totalDemand > static_cast<double>(kMaxInt32)) {
        refuse("problem.demand adds up to " + play::numberText(totalDemand) +
               ": the total must be at most " + std::to_string(kMaxInt32));
    }
    // No vehicle arrives, leaves or returns later than this: it waits for at most the latest window and
    // then serves and drives at most everything.
    const double horizon = latestReady + totalService + (customers + 1) * longestLeg;
    double lateMinutes = 0;  // every customer as late as it can be: started minutes, and time units
    double lateUnits = 0;
    for (std::size_t i = 1; i < problem.due.size(); ++i) {
        const double late = horizon - static_cast<double>(problem.due[i]);
        if (late <= 0) continue;
        lateMinutes += std::floor(late / static_cast<double>(kMinute)) + 1;
        lateUnits += late;
    }
    const double depotLate =
            problem.depotCloses() ? routes * std::max(0.0, horizon - static_cast<double>(problem.due[0])) : 0;
    const double scale = static_cast<double>(problem.timeScale());
    const double broken =
            problem.countsLateUnits()
                    ? lateUnits + depotLate +
                              customers * static_cast<double>(problem.lateUnitsPerLeftOut)
                    : totalDemand + lateMinutes + depotLate;
    if (horizon * scale > kExactLimit || broken > kExactLimit) {
        refuse("problem: the times are too large (a route could end at time " + play::numberText(horizon) +
               "): the engine could not count the lateness of a bad plan exactly. Use a coarser unit");
    }
    const double legs = (customers + routes) * longestLeg;
    const double fixed = routes * static_cast<double>(problem.fixedCost);
    const double lateness =
            problem.latePenalty == 0
                    ? 0
                    : lateMinutes * static_cast<double>(problem.latePenalty) +
                              depotLate * static_cast<double>(problem.latePenalty / kMinute);
    const double worst = (legs + fixed) * scale + lateness;
    if (worst >= kSoftLimit) {
        refuse("problem: its worst plan would cost about " + play::numberText(worst) + " (legs " +
               play::numberText(legs) + ", vehicleFixedCost " + play::numberText(fixed) + ", lateness " +
               play::numberText(lateness) +
               (problem.countsLateUnits() ? ", all of it 60 times because of lateUnitsPerLeftOut" : "") +
               "), and the engine keeps a customer left out ahead of the cost only below 1000000000. "
               "Use a coarser unit, or a smaller vehicleFixedCost or latePenaltyPerMinute");
    }
}

// Every vehicle at the depot: nothing is decided yet.
void settleNothing(Problem& problem) {
    Standing atDepot;
    atDepot.leaves = problem.ready[0];
    problem.standing.assign(static_cast<std::size_t>(problem.vehicles), atDepot);
    problem.settledCost = 0;
}

// Sends every vehicle along the customers it has been given (`fixed`: a list per vehicle). Whatever follows, a plan
// keeps what these routes break, so a rule without a price that they break is refused here.
void settle(Problem& problem, const std::vector<std::vector<std::int64_t>>& fixed) {
    settleNothing(problem);
    if (fixed.size() != problem.standing.size()) {
        refuse("problem.fixed has " + std::to_string(fixed.size()) + " entries: it must have " +
               std::to_string(problem.standing.size()) + " (one per vehicle)");
    }
    const bool priced = problem.latePenalty > 0;
    constexpr int kNobody = -1;
    std::vector<int> servedBy(static_cast<std::size_t>(problem.nodes), kNobody);
    for (std::size_t k = 0; k < fixed.size(); ++k) {
        if (fixed[k].empty()) continue;
        const std::string name = "problem.fixed[" + std::to_string(k) + "]";
        Standing& at = problem.standing[k];
        at.spent = problem.fixedCost;
        for (std::size_t i = 0; i < fixed[k].size(); ++i) {
            const auto customer = static_cast<std::size_t>(fixed[k][i]);
            int& seen = servedBy[customer];
            if (seen != kNobody) {
                refuse(name + " visits customer " + std::to_string(customer) + ", which fixed[" +
                       std::to_string(seen) + "] visits already: a customer is visited once");
            }
            seen = static_cast<int>(k);
            const std::int64_t leg = problem.leg(at.node, static_cast<int>(customer));
            const std::int64_t arrival = at.leaves + leg;
            const std::int64_t late = std::max<std::int64_t>(0, arrival - problem.due[customer]);
            if (late > 0 && !priced) {
                refuse(name + "[" + std::to_string(i) + "] is customer " + std::to_string(customer) +
                       ", whom the vehicle reaches at " + std::to_string(arrival) + ", after " +
                       entry("due", customer) + " (" + std::to_string(problem.due[customer]) +
                       "): what is fixed must keep every rule");
            }
            at.spent += leg + problem.latePenalty * ((late + kMinute - 1) / kMinute);
            at.leaves = std::max(arrival, problem.ready[customer]) + problem.service[customer];
            at.load += problem.demand[customer];
            at.node = static_cast<int>(customer);
            at.served.push_back(at.node);
        }
        if (at.load > problem.capacity) {
            refuse(name + " loads " + std::to_string(at.load) + " units, more than problem.capacity (" +
                   std::to_string(problem.capacity) + "): what is fixed must keep every rule");
        }
        const std::int64_t home = problem.leg(at.node, 0);
        const std::int64_t late = problem.lateReturn(at.leaves + home);
        if (late > 0 && !priced) {
            refuse(name + " is back at the depot at " + std::to_string(at.leaves + home) +
                   " at the earliest, after problem.due[0] (" + std::to_string(problem.due[0]) +
                   "): what is fixed must keep every rule");
        }
        // The engine takes an empty route for one that is back where and when it begins.
        at.wayHome = home + problem.latePenalty / kMinute * (late - problem.lateReturn(at.leaves));
        problem.settledCost += at.spent + at.wayHome;
    }
}

Problem readProblem(const val& input) {
    Reader in(input, "problem");
    Problem problem;
    problem.nodes = static_cast<int>(in.integer("nodeCount", 2, kMaxNodes));
    const std::int64_t nodes = problem.nodes;
    problem.matrix = in.integers("matrix", 0, play::kMaxExact, nodes * nodes, "nodeCount x nodeCount");
    problem.demand = in.integers("demand", 0, kMaxInt32, nodes, "nodeCount");
    problem.ready = in.integers("ready", 0, play::kMaxExact, nodes, "nodeCount");
    problem.due = in.integers("due", 0, play::kMaxExact, nodes, "nodeCount");
    problem.service = in.integers("service", 0, play::kMaxExact, nodes, "nodeCount");
    problem.vehicles = static_cast<int>(in.integer("vehicles", 1, kMaxVehicles));
    problem.capacity = in.integer("capacity", 0, kMaxInt32);
    problem.fixedCost = in.integerOr("vehicleFixedCost", 0, play::kMaxExact, 0);
    problem.latePenalty = in.integerOr("latePenaltyPerMinute", 0, play::kMaxExact, 0);
    problem.lateUnitsPerLeftOut = in.integerOr("lateUnitsPerLeftOut", 0, kMaxLateUnitsPerLeftOut, 0);
    const val search = in.raw("search");
    if (search.strictlyEquals(val("distance"))) {
        problem.searchForDistance = true;
    } else if (!search.isUndefined() && !search.strictlyEquals(val("default"))) {
        refuse("problem.search is " + play::describe(search) + ": it must be \"default\" or \"distance\"");
    }
    const bool hasFixed = in.has("fixed");
    const auto fixed = hasFixed ? in.integerLists("fixed", 1, problem.customers())
                                : std::vector<std::vector<std::int64_t>>{};
    in.done();

    if (problem.demand[0] != 0) {
        refuse("problem.demand[0] is " + std::to_string(problem.demand[0]) +
               ": node 0 is the depot, which has no demand");
    }
    if (problem.service[0] != 0) {
        refuse("problem.service[0] is " + std::to_string(problem.service[0]) +
               ": node 0 is the depot, which has no service");
    }
    if (problem.depotCloses() && problem.due[0] < problem.ready[0]) {
        refuse("problem.due[0] is " + std::to_string(problem.due[0]) + ", before problem.ready[0] (" +
               std::to_string(problem.ready[0]) +
               "): the depot must close after the vehicles leave, or be 0 for a depot that never closes");
    }
    for (std::size_t i = 1; i < problem.due.size(); ++i) {
        if (problem.due[i] < problem.ready[i]) {
            refuse(entry("due", i) + " is " + std::to_string(problem.due[i]) + ", before " +
                   entry("ready", i) + " (" + std::to_string(problem.ready[i]) +
                   "): a window opens before it closes");
        }
    }
    if (problem.countsLateUnits() && problem.latePenalty > 0) {
        refuse("problem has both lateUnitsPerLeftOut and latePenaltyPerMinute: lateness is either counted "
               "beside the customers left out or priced beside the distance");
    }
    if (problem.latePenalty % kMinute != 0 && problem.depotCloses()) {
        refuse("problem.latePenaltyPerMinute is " + std::to_string(problem.latePenalty) +
               " and the depot closes (due[0] is " + std::to_string(problem.due[0]) +
               "): a late return costs latePenaltyPerMinute / 60 per time unit, so it must be a multiple "
               "of 60 (or set due[0] to 0)");
    }
    checkRange(problem);
    if (hasFixed) {
        settle(problem, fixed);
    } else {
        settleNothing(problem);
    }
    return problem;
}

// The routes of a RoutingSolution of the caller (`name`: "solution" or "options.start"). The engine itself checks
// only that an index is in range, so a customer listed twice is refused here, and so are routes that do not begin
// with what is fixed: they answer another problem.
Routes readRoutes(const val& input, const std::string& name, const Problem& problem) {
    Reader in(input, name);
    const std::int64_t customers = problem.customers();
    const auto lists = in.integerLists("routes", 1, customers);
    const bool listsUnassigned = in.has("unassigned");
    const std::vector<std::int64_t> unassigned =
            listsUnassigned ? in.integers("unassigned", 1, customers) : std::vector<std::int64_t>{};
    in.done();

    if (lists.size() > static_cast<std::size_t>(problem.vehicles)) {
        refuse(name + ".routes has " + std::to_string(lists.size()) + " routes: the problem has " +
               std::to_string(problem.vehicles) + " vehicles");
    }
    constexpr int kNowhere = -1;
    constexpr int kUnassigned = -2;
    std::vector<int> where(static_cast<std::size_t>(problem.nodes), kNowhere);
    Routes routes(static_cast<std::size_t>(problem.vehicles));
    for (std::size_t k = 0; k < lists.size(); ++k) {
        for (const std::int64_t customer : lists[k]) {
            int& seen = where[static_cast<std::size_t>(customer)];
            if (seen != kNowhere) {
                refuse(name + ".routes[" + std::to_string(k) + "] visits customer " +
                       std::to_string(customer) + ", which routes[" + std::to_string(seen) +
                       "] visits already: a customer is visited once");
            }
            seen = static_cast<int>(k);
            routes[k].push_back(static_cast<int>(customer));
        }
    }
    if (listsUnassigned) {
        for (const std::int64_t customer : unassigned) {
            int& seen = where[static_cast<std::size_t>(customer)];
            if (seen == kUnassigned) {
                refuse(name + ".unassigned lists customer " + std::to_string(customer) + " twice");
            }
            if (seen != kNowhere) {
                refuse(name + ".unassigned lists customer " + std::to_string(customer) +
                       ", which routes[" + std::to_string(seen) + "] visits");
            }
            seen = kUnassigned;
        }
        for (std::int64_t customer = 1; customer <= customers; ++customer) {
            if (where[static_cast<std::size_t>(customer)] == kNowhere) {
                refuse(name + ": customer " + std::to_string(customer) +
                       " is in no route and not in unassigned: list every customer once");
            }
        }
    }
    for (std::size_t k = 0; k < routes.size(); ++k) {
        const std::vector<int>& served = problem.standing[k].served;
        for (std::size_t i = 0; i < served.size(); ++i) {
            if (i < routes[k].size() && routes[k][i] == served[i]) continue;
            refuse(name + ".routes[" + std::to_string(k) + "] does not begin with problem.fixed[" +
                   std::to_string(k) + "]: its customer number " + std::to_string(i + 1) + " must be " +
                   std::to_string(served[i]));
        }
    }
    return routes;
}

// The part of the board that is the engine's to decide: a visit for every customer that is not fixed, in the order
// of their numbers, and every vehicle where it stands. `routes` are whole ones (readRoutes), or none.
vrp::VehicleRoutePlan buildPlan(const Problem& problem, const Routes& routes) {
    vrp::VehicleRoutePlan plan;
    plan.name = "play";
    const auto nodes = static_cast<std::size_t>(problem.nodes);
    // The coordinates stay 0: both matrices are given, and nothing else reads them.
    plan.locations.resize(nodes);
    for (std::size_t i = 0; i < nodes; ++i) plan.locations[i].index = static_cast<int>(i);
    vrp::Matrix matrix(nodes, std::vector<std::int64_t>(nodes));
    for (std::size_t i = 0; i < nodes; ++i) {
        for (std::size_t j = 0; j < nodes; ++j) matrix[i][j] = problem.matrix[i * nodes + j];
    }
    // The times are the engine's, the distances (which weigh nothing) and the demands the problem's own.
    const std::int64_t scale = problem.timeScale();
    plan.durationMatrices.push_back(matrix);
    if (scale != 1) {
        for (std::vector<std::int64_t>& row : plan.durationMatrices.back()) {
            for (std::int64_t& leg : row) leg *= scale;
        }
    }
    plan.distanceMatrices.push_back(std::move(matrix));

    std::vector<char> settled(nodes, 0);
    for (const Standing& at : problem.standing) {
        for (const int customer : at.served) settled[static_cast<std::size_t>(customer)] = 1;
    }
    std::vector<int> visitOf(nodes, -1);
    int visits = 0;
    for (std::size_t i = 1; i < nodes; ++i) {
        if (settled[i] == 0) visitOf[i] = visits++;
    }

    // The vehicles at the depot differ in nothing but their id and route, so the search tries one empty vehicle of
    // the kind and not each of them (SolutionTraits::lists_alike).
    plan.vehicles.reserve(problem.standing.size());
    for (std::size_t k = 0; k < problem.standing.size(); ++k) {
        const Standing& at = problem.standing[k];
        vrp::Vehicle vehicle;
        vehicle.id = "V" + std::to_string(k + 1);
        vehicle.capacity = static_cast<int>(problem.capacity - at.load);
        vehicle.startLocationIndex = at.node;
        vehicle.endLocationIndex = 0;  // a closed route (the engine's default, -1, is an open one)
        vehicle.departureTime = at.leaves * scale;
        vehicle.maxEndTime = problem.due[0] * scale;  // 0 = no closing time
        const std::int64_t firstVisit = at.served.empty() ? problem.fixedCost : -at.wayHome;
        vehicle.fixedCost = static_cast<double>(firstVisit * scale);
        if (!routes.empty()) {
            const auto open = static_cast<std::ptrdiff_t>(at.served.size());
            for (auto customer = routes[k].begin() + open; customer != routes[k].end(); ++customer) {
                vehicle.visitIndices.push_back(visitOf[static_cast<std::size_t>(*customer)]);
            }
        }
        plan.vehicles.push_back(std::move(vehicle));
    }
    plan.visits.reserve(static_cast<std::size_t>(visits));
    for (std::size_t i = 1; i < nodes; ++i) {
        if (settled[i] != 0) continue;
        vrp::Visit visit;
        visit.id = std::to_string(i);
        visit.name = visit.id;
        visit.locationIndex = static_cast<int>(i);
        visit.demand = static_cast<int>(problem.demand[i]);
        visit.serviceDuration = problem.service[i] * scale;
        visit.minStartTime = problem.ready[i] * scale;
        visit.maxEndTime = (problem.due[i] + problem.service[i]) * scale;
        visit.unassignedPenaltyMinutes = problem.countsLateUnits() ? problem.lateUnitsPerLeftOut : 1;
        plan.visits.push_back(std::move(visit));
    }
    return plan;
}

// The constraints the problem is scored on: the engine's default set, with lateness moved to the soft
// level when the problem prices it, and to the medium level when the problem counts it.
vrp::ConstraintAssembly constraintsOf(const Problem& problem) {
    vrp::ConstraintAssembly assembly = vrp::defaultConstraints();
    if (problem.latePenalty > 0) {
        assembly.soft("maxEndTimeCost")
                .weight("maxEndTimeCost", static_cast<double>(problem.latePenalty));
        if (problem.depotCloses()) {
            assembly.soft("vehicleMaxEndTimeCost")
                    .weight("vehicleMaxEndTimeCost",
                            static_cast<double>(problem.latePenalty / kMinute));
        }
    }
    if (problem.countsLateUnits()) {
        // The first counts started minutes, which are time units of the problem here. The second counts the
        // engine's units, always a multiple of 60: times 1 / 60 that is a whole number in a double too (the
        // relative error of 1 / 60 is 2^-56, too small to survive the rounding of the product).
        assembly.level("maxEndTimeCost", optimaru::Level::Medium).weight("maxEndTimeCost", 1.0);
        assembly.level("vehicleMaxEndTimeCost", optimaru::Level::Medium)
                .weight("vehicleMaxEndTimeCost", 1.0 / static_cast<double>(kMinute));
    }
    return assembly;
}

std::unique_ptr<vrp::DecomposedCalculator> calculatorOf(const Problem& problem) {
    auto calculator = std::make_unique<vrp::DecomposedCalculator>();
    constraintsOf(problem).into(*calculator);
    return calculator;
}

play::Score scoreOf(const Problem& problem, const vrp::Score& score) {
    // Travel and fixed costs are whole multiples of the scale, so nothing is rounded.
    return {score.hard, score.medium, score.soft / problem.timeScale() - problem.settledCost};
}

// search 'distance': for shortening a plan whose number of vehicles is settled. docs/lab-engine.md has the
// measurements.
void configureForDistance(vrp::Solver::Config& config) {
    config.iterated_local_search_weight = 0.15;     // three times the engine's default
    config.driving_time_nearby_wait_weight = 0.02;  // neighbours by travel time and window: the values the
    config.driving_time_nearby_late_weight = 1.0;   // engine's documentation measured
    config.route_elimination_weight = 0.0;          // no move that empties a route
    config.ejection_chain_weight = 0.0;             // no move that breaks a rule to repair it
}

// Going on from a plan that is partly settled. With few customers open the engine's kicks come back to where they
// were: they take the open ones out and put each into its best place, which is the same place every time. So more of
// the moves are kicks, and a kick passes over a good place more often.
void configureForTheRest(vrp::Solver::Config& config) {
    config.iterated_local_search_weight = 0.3;
    config.blink_rate = 0.2;
}

// The plan as a RoutingSolution of the whole board: what is fixed first, then what the engine decided.
val solutionOf(const Problem& problem, const vrp::VehicleRoutePlan& plan) {
    // A visit's location is its customer's node.
    const auto customerOf = [&plan](int visit) {
        return plan.visits[static_cast<std::size_t>(visit)].locationIndex;
    };
    val routes = val::array();
    std::vector<int> customers;
    for (std::size_t k = 0; k < plan.vehicles.size(); ++k) {
        customers = problem.standing[k].served;
        for (const int visit : plan.vehicles[k].visitIndices) customers.push_back(customerOf(visit));
        routes.call<void>("push", val::array(customers));
    }
    customers.clear();
    for (const int visit : plan.unassignedVisitIndices) customers.push_back(customerOf(visit));
    std::sort(customers.begin(), customers.end());
    val solution = val::object();
    solution.set("routes", routes);
    solution.set("unassigned", val::array(customers));
    return solution;
}

val solve(val problemInput, val optionsInput, val hooks) {
    return play::answer([&] {
        play::Solve run(optionsInput, hooks);
        const Problem problem = readProblem(problemInput);
        // A start is a warm start: the construction places only the customers it leaves out.
        vrp::VehicleRoutePlan plan = buildPlan(
                problem, run.hasStart() ? readRoutes(run.start(), "options.start", problem) : Routes{});

        vrp::Solver::Config config;
        run.configure(config);
        if (problem.searchForDistance) configureForDistance(config);
        if (std::any_of(problem.standing.begin(), problem.standing.end(),
                        [](const auto& at) { return !at.served.empty(); })) {
            configureForTheRest(config);
        }
        // With lateness counted, a solve looks for a plan that keeps every rule and ends at the first one. No
        // plan costs as much as this target's soft level (checkRange), so hard and medium decide alone.
        if (problem.countsLateUnits()) config.target_score = vrp::Score{0, 0, 1 - vrp::kMediumUnit};
        // The plan being solved is the engine's working solution, and it is the new best while this runs.
        config.on_new_best = [&](std::int64_t, const vrp::Score& score) {
            run.best(scoreOf(problem, score), solutionOf(problem, plan));
        };
        run.search([&] { vrp::Solver(config).solve(plan, [&problem] { return calculatorOf(problem); }); });
        return run.finish([&] {
            return play::Answer{scoreOf(problem, plan.score), solutionOf(problem, plan)};
        });
    });
}

// The engine's own score of given routes on the problem's constraints: what vrp::calculateScore does on
// the default ones. Nothing is solved, and nothing is taken as settled: the engine goes along every route from the
// depot, the fixed part of it included.
val score(val problemInput, val solutionInput) {
    return play::answer([&] {
        Problem problem = readProblem(problemInput);
        const Routes routes = readRoutes(solutionInput, "solution", problem);
        settleNothing(problem);
        vrp::VehicleRoutePlan plan = buildPlan(problem, routes);
        plan.rebuildUnassignedPool();
        vrp::checkVisitGroups(plan);
        vrp::checkProfileVisits(plan);
        vrp::checkSchedulesAndLoads(plan);
        vrp::ScoreCalculator::updateShadowVariables(plan);
        const std::unique_ptr<vrp::DecomposedCalculator> calculator = calculatorOf(problem);
        calculator->rebuild(plan);
        calculator->score();
        const auto levels = calculator->level_scores();
        return play::scored(scoreOf(problem, {static_cast<std::int64_t>(levels.hard),
                                              optimaru::round_score_level(levels.medium, "medium"),
                                              optimaru::round_score_level(levels.soft, "soft")}));
    });
}

}  // namespace

EMSCRIPTEN_BINDINGS(play_routing) {
    emscripten::function("solve", &solve);
    emscripten::function("score", &score);
    emscripten::function("version", &play::version);
}
