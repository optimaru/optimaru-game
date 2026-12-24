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
//     minute counts) and vehicleMaxEndTimeCost (time units past the depot's closing) to the soft level.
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
// The engine folds the medium level into its soft level as medium * 10^9 + soft: a soft total of 10^9 or
// more would outweigh a customer left out.
constexpr double kSoftLimit = static_cast<double>(vrp::kMediumUnit);
constexpr double kExactLimit = static_cast<double>(play::kMaxExact);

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
    std::int64_t latePenalty = 0;  // per late minute; 0 = lateness is forbidden

    int customers() const { return nodes - 1; }
    bool depotCloses() const { return due[0] > 0; }
};

// Per vehicle: the engine's visit indices (customer - 1) in visit order.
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
    double lateMinutes = 0;  // every customer as late as it can be
    for (std::size_t i = 1; i < problem.due.size(); ++i) {
        const double late = horizon - static_cast<double>(problem.due[i]);
        if (late > 0) lateMinutes += std::floor(late / static_cast<double>(kMinute)) + 1;
    }
    const double depotLate =
            problem.depotCloses() ? routes * std::max(0.0, horizon - static_cast<double>(problem.due[0])) : 0;
    if (horizon > kExactLimit || totalDemand + lateMinutes + depotLate > kExactLimit) {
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
    if (legs + fixed + lateness >= kSoftLimit) {
        refuse("problem: its worst plan would cost about " + play::numberText(legs + fixed + lateness) +
               " (legs " + play::numberText(legs) + ", vehicleFixedCost " + play::numberText(fixed) +
               ", lateness " + play::numberText(lateness) +
               "), and the engine keeps a customer left out ahead of the cost only below 1000000000. "
               "Use a coarser unit, or a smaller vehicleFixedCost or latePenaltyPerMinute");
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
    if (problem.latePenalty % kMinute != 0 && problem.depotCloses()) {
        refuse("problem.latePenaltyPerMinute is " + std::to_string(problem.latePenalty) +
               " and the depot closes (due[0] is " + std::to_string(problem.due[0]) +
               "): a late return costs latePenaltyPerMinute / 60 per time unit, so it must be a multiple "
               "of 60 (or set due[0] to 0)");
    }
    checkRange(problem);
    return problem;
}

// A RoutingSolution of the caller (`name`: "solution" or "options.start") as routes of the engine. The
// engine itself checks only that an index is in range, so a customer listed twice is refused here.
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
            routes[k].push_back(static_cast<int>(customer) - 1);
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
    return routes;
}

vrp::VehicleRoutePlan buildPlan(const Problem& problem, Routes routes) {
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
    plan.durationMatrices.push_back(matrix);
    plan.distanceMatrices.push_back(std::move(matrix));

    // The vehicles differ in nothing but their id and route, so the search tries one empty vehicle of the
    // kind and not each of them (SolutionTraits::lists_alike).
    plan.vehicles.reserve(static_cast<std::size_t>(problem.vehicles));
    for (int k = 0; k < problem.vehicles; ++k) {
        vrp::Vehicle vehicle;
        vehicle.id = "V" + std::to_string(k + 1);
        vehicle.capacity = static_cast<int>(problem.capacity);
        vehicle.startLocationIndex = 0;
        vehicle.endLocationIndex = 0;  // a closed route (the engine's default, -1, is an open one)
        vehicle.departureTime = problem.ready[0];
        vehicle.maxEndTime = problem.due[0];  // 0 = no closing time
        vehicle.fixedCost = static_cast<double>(problem.fixedCost);
        if (!routes.empty()) vehicle.visitIndices = std::move(routes[static_cast<std::size_t>(k)]);
        plan.vehicles.push_back(std::move(vehicle));
    }
    plan.visits.reserve(nodes - 1);
    for (std::size_t i = 1; i < nodes; ++i) {
        vrp::Visit visit;
        visit.id = std::to_string(i);
        visit.name = visit.id;
        visit.locationIndex = static_cast<int>(i);
        visit.demand = static_cast<int>(problem.demand[i]);
        visit.serviceDuration = problem.service[i];
        visit.minStartTime = problem.ready[i];
        visit.maxEndTime = problem.due[i] + problem.service[i];
        visit.unassignedPenaltyMinutes = 1;
        plan.visits.push_back(std::move(visit));
    }
    return plan;
}

// The constraints the problem is scored on: the engine's default set, with lateness moved to the soft
// level when the problem prices it.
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
    return assembly;
}

std::unique_ptr<vrp::DecomposedCalculator> calculatorOf(const Problem& problem) {
    auto calculator = std::make_unique<vrp::DecomposedCalculator>();
    constraintsOf(problem).into(*calculator);
    return calculator;
}

play::Score scoreOf(const vrp::Score& score) { return {score.hard, score.medium, score.soft}; }

// The plan's routes as a RoutingSolution.
val solutionOf(const vrp::VehicleRoutePlan& plan) {
    val routes = val::array();
    std::vector<int> customers;
    for (const vrp::Vehicle& vehicle : plan.vehicles) {
        customers.assign(vehicle.visitIndices.begin(), vehicle.visitIndices.end());
        for (int& customer : customers) ++customer;
        routes.call<void>("push", val::array(customers));
    }
    customers.assign(plan.unassignedVisitIndices.begin(), plan.unassignedVisitIndices.end());
    for (int& customer : customers) ++customer;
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
        // The plan being solved is the engine's working solution, and it is the new best while this runs.
        config.on_new_best = [&](std::int64_t, const vrp::Score& score) {
            run.best(scoreOf(score), solutionOf(plan));
        };
        run.search([&] { vrp::Solver(config).solve(plan, [&problem] { return calculatorOf(problem); }); });
        return run.finish([&] { return play::Answer{scoreOf(plan.score), solutionOf(plan)}; });
    });
}

// The engine's own score of given routes on the problem's constraints: what vrp::calculateScore does on
// the default ones. Nothing is solved.
val score(val problemInput, val solutionInput) {
    return play::answer([&] {
        const Problem problem = readProblem(problemInput);
        vrp::VehicleRoutePlan plan = buildPlan(problem, readRoutes(solutionInput, "solution", problem));
        plan.rebuildUnassignedPool();
        vrp::checkVisitGroups(plan);
        vrp::checkProfileVisits(plan);
        vrp::checkSchedulesAndLoads(plan);
        vrp::ScoreCalculator::updateShadowVariables(plan);
        const std::unique_ptr<vrp::DecomposedCalculator> calculator = calculatorOf(problem);
        calculator->rebuild(plan);
        calculator->score();
        const auto levels = calculator->level_scores();
        return play::scored({static_cast<std::int64_t>(levels.hard),
                             optimaru::round_score_level(levels.medium, "medium"),
                             optimaru::round_score_level(levels.soft, "soft")});
    });
}

}  // namespace

EMSCRIPTEN_BINDINGS(play_routing) {
    emscripten::function("solve", &solve);
    emscripten::function("score", &score);
    emscripten::function("version", &play::version);
}
