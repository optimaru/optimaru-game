// The qap module: optimaru's quadratic assignment use case, exactly as QapProblem and QapSolution in
// src/lib/engine/types.ts describe it: as many facilities as locations, one facility at each, and a cost for
// every pair of facilities, its flow times the distance between the two locations.
//
// How the problem maps to the engine (optimaru 0.20.0, optimaru/quadratic_assignment/cpp/qap):
//   - facility i and location a are the engine's facility i and location a, their numbers are their ids. The
//     use case's other parts (a direct cost per placement, pinned and forbidden placements, demands and
//     capacities) stay empty and score 0. Every permutation is allowed, so hard is always 0;
//   - soft is minus the sum of flow[i][j] * distance[location[i]][location[j]] over ALL ordered pairs (i, j)
//     (flowDistanceCost at the engine's own weight 1). So a pair of facilities counts TWICE, as (i, j) and as
//     (j, i): with symmetric matrices the cost is double the sum over unordered pairs. A game that counts a
//     pair once either halves soft or leaves one half of its flow matrix 0 (the distances being symmetric,
//     flow[i][j] for i < j alone gives the single sum). The matrices need not be symmetric. The diagonal
//     belongs to the sum: flow[i][i] * distance[a][a], which is 0 when either diagonal is;
//   - without a start the engine begins with facility i at location i. That is the first best of a solve, and the
//     whole answer with a time limit of 0: a place to begin, not a first attempt at a good layout;
//   - facilities that have their location already (QapProblem.fixed) are no facilities of the engine's problem, and
//     their locations are none of its locations. What an open facility pays at a free location for its flows to and
//     from the fixed ones is the use case's direct cost of that placement (assignmentCost, soft, weight 1), and what
//     the fixed ones pay among themselves is a constant beside the engine's score.
//
// Where a solve begins matters here. The engine's only move swaps the locations of two facilities, this use case
// has no kicks, and the search never stands on a layout that costs more than the one it began with, given or
// not. So a beginning that every swap makes worse comes back unchanged, however long the solve is, and a fairly
// good beginning can wall the search in. On 5,000 random floors of 6 to 9 rooms, 50,000 steps missed the best
// layout 41 times on the 2,533 whose layout i -> i costs less than the average layout, for good on most of
// them, and twice on the others, which more steps solved. A caller that wants the best answer therefore numbers
// its facilities so that i -> i is a costly layout. With some of them fixed no numbering of the caller's can see to
// that, so the open ones are given out here (beginCostly).
#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <initializer_list>
#include <string>
#include <utility>
#include <vector>

#include "common.hpp"

#include "qap/model/domain.hpp"
#include "qap/score/calculation/score_calculator.hpp"
#include "qap/solver.hpp"

namespace {

using emscripten::val;
using play::Reader;
using play::refuse;

// Far more than any board shows: a larger number is a mistake of the caller.
constexpr std::int64_t kMaxSize = 1000;

// QapProblem.fixed: the engine decides.
constexpr int kOpen = -1;

struct Problem {
    int size = 0;
    std::vector<std::int64_t> flow;      // size x size, row-major
    std::vector<std::int64_t> distance;  // size x size, row-major
    std::vector<int> fixed;              // per facility: its location, or kOpen

    // What that leaves to the engine (settle): as many open facilities as free locations. Its facility k is
    // facilities[k], its location k is locations[k].
    std::vector<int> facilities;
    std::vector<int> locations;
    std::int64_t settledCost = 0;  // what the fixed facilities cost among themselves

    // What facility i at location a costs because of facility j at location b, one way.
    std::int64_t way(int i, int j, int a, int b) const {
        const auto cell = [this](int row, int column) {
            return static_cast<std::size_t>(row) * static_cast<std::size_t>(size) + static_cast<std::size_t>(column);
        };
        return flow[cell(i, j)] * distance[cell(a, b)];
    }
    // The same for both ways.
    std::int64_t ways(int i, int j, int a, int b) const { return way(i, j, a, b) + way(j, i, b, a); }
    // What an open facility i at location a costs because of all the fixed ones.
    std::int64_t waysToFixed(int i, int a) const {
        std::int64_t cost = 0;
        for (int j = 0; j < size; ++j) {
            const int b = fixed[static_cast<std::size_t>(j)];
            if (b != kOpen) cost += ways(i, j, a, b);
        }
        return cost;
    }
};

// Refuses two facilities at one location, which the engine would score. `locations` may hold kOpen.
void checkLocations(const std::vector<std::int64_t>& locations, const std::string& name) {
    constexpr int kNobody = -1;
    std::vector<int> facilityAt(locations.size(), kNobody);
    for (std::size_t i = 0; i < locations.size(); ++i) {
        if (locations[i] == kOpen) continue;
        int& facility = facilityAt[static_cast<std::size_t>(locations[i])];
        if (facility != kNobody) {
            refuse(name + " puts facilities " + std::to_string(facility) + " and " + std::to_string(i) +
                   " both at location " + std::to_string(locations[i]) + ": every location holds one facility");
        }
        facility = static_cast<int>(i);
    }
}

// Divides the board into what `fixed` decides and what the engine decides.
void settle(Problem& problem, std::vector<int> fixed) {
    problem.fixed = std::move(fixed);
    problem.facilities.clear();
    problem.locations.clear();
    problem.settledCost = 0;
    std::vector<char> taken(problem.fixed.size(), 0);
    for (int i = 0; i < problem.size; ++i) {
        const int a = problem.fixed[static_cast<std::size_t>(i)];
        if (a == kOpen) {
            problem.facilities.push_back(i);
            continue;
        }
        taken[static_cast<std::size_t>(a)] = 1;
        for (int j = 0; j < problem.size; ++j) {
            const int b = problem.fixed[static_cast<std::size_t>(j)];
            if (b != kOpen) problem.settledCost += problem.way(i, j, a, b);
        }
    }
    for (int a = 0; a < problem.size; ++a) {
        if (taken[static_cast<std::size_t>(a)] == 0) problem.locations.push_back(a);
    }
}

// Numbers the open facilities so that the engine begins with a costly layout (see the top of this file): from their own
// order on, two of them change places as long as that costs more. For more facilities than a board has it stops early:
// one try is as much work as the board has facilities.
void beginCostly(Problem& problem) {
    std::vector<int>& facilities = problem.facilities;
    const std::vector<int>& locations = problem.locations;
    // What the facilities at the free locations a and b cost, whoever they pay it with.
    const auto costOf = [&](std::size_t a, std::size_t b) {
        std::int64_t cost = problem.ways(facilities[a], facilities[b], locations[a], locations[b]);
        for (const std::size_t at : {a, b}) {
            const int facility = facilities[at];
            cost += problem.way(facility, facility, locations[at], locations[at]);
            cost += problem.waysToFixed(facility, locations[at]);
            for (std::size_t c = 0; c < facilities.size(); ++c) {
                if (c != a && c != b) cost += problem.ways(facility, facilities[c], locations[at], locations[c]);
            }
        }
        return cost;
    };
    std::int64_t tries = 20'000'000 / problem.size;
    for (bool changed = true; changed && tries > 0;) {
        changed = false;
        for (std::size_t a = 0; a < facilities.size(); ++a) {
            for (std::size_t b = a + 1; b < facilities.size() && tries > 0; ++b, --tries) {
                const std::int64_t before = costOf(a, b);
                std::swap(facilities[a], facilities[b]);
                if (costOf(a, b) > before) {
                    changed = true;
                } else {
                    std::swap(facilities[a], facilities[b]);
                }
            }
        }
    }
}

Problem readProblem(const val& input) {
    Reader in(input, "problem");
    Problem problem;
    problem.size = static_cast<int>(in.integer("size", 1, kMaxSize));
    const std::int64_t cells = static_cast<std::int64_t>(problem.size) * problem.size;
    problem.flow = in.integers("flow", 0, play::kMaxExact, cells, "size x size");
    problem.distance = in.integers("distance", 0, play::kMaxExact, cells, "size x size");
    std::vector<std::int64_t> fixed(static_cast<std::size_t>(problem.size), kOpen);
    if (in.has("fixed")) {
        fixed = in.integers("fixed", kOpen, problem.size - 1, problem.size, "one per facility");
        checkLocations(fixed, "problem.fixed");
    }
    in.done();

    // The cost must cross the boundary exactly, whatever the layout: no layout costs more than every flow over
    // the longest distance.
    const std::int64_t longest = *std::max_element(problem.distance.begin(), problem.distance.end());
    const std::int64_t mostFlow = longest == 0 ? play::kMaxExact : play::kMaxExact / longest;
    std::int64_t total = 0;
    for (const std::int64_t flow : problem.flow) {
        if (flow > mostFlow - total) {
            refuse("problem: a layout could cost more than " + std::to_string(play::kMaxExact) +
                   " (the longest distance is " + std::to_string(longest) +
                   " and the flows add up to more than " + std::to_string(mostFlow) + "): use a coarser unit");
        }
        total += flow;
    }
    settle(problem, std::vector<int>(fixed.begin(), fixed.end()));
    return problem;
}

// A QapSolution of the caller (`name`: "solution" or "options.start"): the location of every facility. One that does
// not hold what is fixed answers another problem and is refused.
std::vector<int> readLocations(const val& input, const std::string& name, const Problem& problem) {
    Reader in(input, name);
    const std::vector<std::int64_t> locations =
            in.integers("location", 0, problem.size - 1, problem.size, "one per facility");
    in.done();
    checkLocations(locations, name + ".location");
    for (std::size_t i = 0; i < locations.size(); ++i) {
        if (problem.fixed[i] == kOpen || problem.fixed[i] == locations[i]) continue;
        const std::string entry = "[" + std::to_string(i) + "]";
        refuse(name + ".location" + entry + " is " + std::to_string(locations[i]) + ": it must be " +
               std::to_string(problem.fixed[i]) + ", as problem.fixed" + entry + " says");
    }
    return std::vector<int>(locations.begin(), locations.end());
}

// The rows and columns `picked` of a size x size matrix.
std::vector<std::vector<std::int64_t>> partOf(const std::vector<std::int64_t>& matrix, int size,
                                              const std::vector<int>& picked) {
    std::vector<std::vector<std::int64_t>> rows;
    rows.reserve(picked.size());
    for (const int row : picked) {
        const auto cells = matrix.begin() + static_cast<std::ptrdiff_t>(row) * size;
        std::vector<std::int64_t>& part = rows.emplace_back();
        part.reserve(picked.size());
        for (const int column : picked) part.push_back(cells[column]);
    }
    return rows;
}

qap::QuadraticAssignmentProblem buildLayout(const Problem& problem) {
    qap::QuadraticAssignmentProblem layout;
    for (const int i : problem.facilities) {
        qap::Facility facility;
        facility.id = std::to_string(i);
        layout.facilities.push_back(std::move(facility));
    }
    for (const int a : problem.locations) {
        qap::Location location;
        location.id = std::to_string(a);
        layout.locations.push_back(std::move(location));
    }
    layout.flows = partOf(problem.flow, problem.size, problem.facilities);
    layout.distances = partOf(problem.distance, problem.size, problem.locations);
    if (problem.facilities.size() < problem.fixed.size()) {
        std::vector<std::vector<std::int64_t>>& costs = layout.assignmentCosts.emplace();
        for (const int i : problem.facilities) {
            std::vector<std::int64_t>& row = costs.emplace_back();
            for (const int a : problem.locations) row.push_back(problem.waysToFixed(i, a));
        }
    }
    return layout;
}

// `locations` are those of the whole board (readLocations).
void place(qap::QuadraticAssignmentProblem& layout, const Problem& problem, const std::vector<int>& locations) {
    std::vector<int> numberOf(locations.size(), -1);  // per location of the board: the engine's
    for (std::size_t k = 0; k < problem.locations.size(); ++k) {
        numberOf[static_cast<std::size_t>(problem.locations[k])] = static_cast<int>(k);
    }
    for (std::size_t k = 0; k < problem.facilities.size(); ++k) {
        const int location = locations[static_cast<std::size_t>(problem.facilities[k])];
        layout.facilities[k].location = numberOf[static_cast<std::size_t>(location)];
    }
}

// The engine keeps soft in a double. It is a sum of products of the problem's integers, within the range
// readProblem checked, so nothing is lost here.
play::Score scoreOf(const Problem& problem, const qap::Score& score) {
    return {score.hard, 0, static_cast<std::int64_t>(score.soft) - problem.settledCost};
}

// The layout of the whole board, what is fixed included, as a QapSolution.
val solutionOf(const Problem& problem, const qap::QuadraticAssignmentProblem& layout) {
    std::vector<int> locations = problem.fixed;
    for (std::size_t k = 0; k < problem.facilities.size(); ++k) {
        locations[static_cast<std::size_t>(problem.facilities[k])] =
                problem.locations[static_cast<std::size_t>(layout.facilities[k].location)];
    }
    val solution = val::object();
    solution.set("location", val::array(locations));
    return solution;
}

val solve(val problemInput, val optionsInput, val hooks) {
    return play::answer([&] {
        play::Solve run(optionsInput, hooks);
        Problem problem = readProblem(problemInput);
        if (problem.facilities.size() < problem.fixed.size()) beginCostly(problem);
        qap::QuadraticAssignmentProblem layout = buildLayout(problem);
        if (run.hasStart()) {
            place(layout, problem, readLocations(run.start(), "options.start", problem));
            layout.warmStart = true;  // without it the solve would drop the layout
        }

        qap::Solver::Config config;
        run.configure(config);
        // The layout being solved is the engine's working solution, and it is the new best while this runs.
        config.on_new_best = [&](std::int64_t, const qap::Score& score) {
            run.best(scoreOf(problem, score), solutionOf(problem, layout));
        };
        run.search([&] { qap::Solver(config).solve(layout); });
        return run.finish([&] {
            return play::Answer{scoreOf(problem, layout.score.value()), solutionOf(problem, layout)};
        });
    });
}

// The engine's own score of a given layout. Nothing is solved, and nothing is taken as settled: the engine adds up the
// ways of every facility, the fixed ones included.
val score(val problemInput, val solutionInput) {
    return play::answer([&] {
        Problem problem = readProblem(problemInput);
        const std::vector<int> locations = readLocations(solutionInput, "solution", problem);
        settle(problem, std::vector<int>(locations.size(), kOpen));
        qap::QuadraticAssignmentProblem layout = buildLayout(problem);
        place(layout, problem, locations);
        return play::scored(scoreOf(problem, qap::ScoreCalculator::score(layout)));
    });
}

}  // namespace

EMSCRIPTEN_BINDINGS(play_qap) {
    emscripten::function("solve", &solve);
    emscripten::function("score", &score);
    emscripten::function("version", &play::version);
}
