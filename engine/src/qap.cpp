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
//     whole answer with a time limit of 0: a place to begin, not a first attempt at a good layout.
//
// Where a solve begins matters here. The engine's only move swaps the locations of two facilities, this use case
// has no kicks, and the search never stands on a layout that costs more than the one it began with, given or
// not. So a beginning that every swap makes worse comes back unchanged, however long the solve is, and a fairly
// good beginning can wall the search in. On 5,000 random floors of 6 to 9 rooms, 50,000 steps missed the best
// layout 41 times on the 2,533 whose layout i -> i costs less than the average layout, for good on most of
// them, and twice on the others, which more steps solved. A caller that wants the best answer therefore numbers
// its facilities so that i -> i is a costly layout.
#include <algorithm>
#include <cstddef>
#include <cstdint>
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

struct Problem {
    int size = 0;
    std::vector<std::int64_t> flow;      // size x size, row-major
    std::vector<std::int64_t> distance;  // size x size, row-major
};

Problem readProblem(const val& input) {
    Reader in(input, "problem");
    Problem problem;
    problem.size = static_cast<int>(in.integer("size", 1, kMaxSize));
    const std::int64_t cells = static_cast<std::int64_t>(problem.size) * problem.size;
    problem.flow = in.integers("flow", 0, play::kMaxExact, cells, "size x size");
    problem.distance = in.integers("distance", 0, play::kMaxExact, cells, "size x size");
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
    return problem;
}

// A QapSolution of the caller (`name`: "solution" or "options.start"): the location of every facility. The
// engine would score two facilities at one location, so that is refused here.
std::vector<int> readLocations(const val& input, const std::string& name, const Problem& problem) {
    Reader in(input, name);
    const std::vector<std::int64_t> locations =
            in.integers("location", 0, problem.size - 1, problem.size, "one per facility");
    in.done();
    constexpr int kNobody = -1;
    std::vector<int> facilityAt(static_cast<std::size_t>(problem.size), kNobody);
    for (std::size_t i = 0; i < locations.size(); ++i) {
        int& facility = facilityAt[static_cast<std::size_t>(locations[i])];
        if (facility != kNobody) {
            refuse(name + ".location puts facilities " + std::to_string(facility) + " and " +
                   std::to_string(i) + " both at location " + std::to_string(locations[i]) +
                   ": every location holds one facility");
        }
        facility = static_cast<int>(i);
    }
    return std::vector<int>(locations.begin(), locations.end());
}

std::vector<std::vector<std::int64_t>> rowsOf(const std::vector<std::int64_t>& matrix, int size) {
    std::vector<std::vector<std::int64_t>> rows;
    rows.reserve(static_cast<std::size_t>(size));
    for (auto row = matrix.begin(); row != matrix.end(); row += size) rows.emplace_back(row, row + size);
    return rows;
}

qap::QuadraticAssignmentProblem buildLayout(const Problem& problem) {
    qap::QuadraticAssignmentProblem layout;
    for (int i = 0; i < problem.size; ++i) {
        qap::Facility facility;
        facility.id = std::to_string(i);
        layout.facilities.push_back(std::move(facility));
        qap::Location location;
        location.id = std::to_string(i);
        layout.locations.push_back(std::move(location));
    }
    layout.flows = rowsOf(problem.flow, problem.size);
    layout.distances = rowsOf(problem.distance, problem.size);
    return layout;
}

void place(qap::QuadraticAssignmentProblem& layout, const std::vector<int>& locations) {
    for (std::size_t i = 0; i < locations.size(); ++i) layout.facilities[i].location = locations[i];
}

// The engine keeps soft in a double. It is a sum of products of the problem's integers, within the range
// readProblem checked, so nothing is lost here.
play::Score scoreOf(const qap::Score& score) { return {score.hard, 0, static_cast<std::int64_t>(score.soft)}; }

// The layout as a QapSolution.
val solutionOf(const qap::QuadraticAssignmentProblem& layout) {
    std::vector<int> locations;
    locations.reserve(layout.facilities.size());
    for (const qap::Facility& facility : layout.facilities) locations.push_back(facility.location);
    val solution = val::object();
    solution.set("location", val::array(locations));
    return solution;
}

val solve(val problemInput, val optionsInput, val hooks) {
    return play::answer([&] {
        play::Solve run(optionsInput, hooks);
        const Problem problem = readProblem(problemInput);
        qap::QuadraticAssignmentProblem layout = buildLayout(problem);
        if (run.hasStart()) {
            place(layout, readLocations(run.start(), "options.start", problem));
            layout.warmStart = true;  // without it the solve would drop the layout
        }

        qap::Solver::Config config;
        run.configure(config);
        // The layout being solved is the engine's working solution, and it is the new best while this runs.
        config.on_new_best = [&](std::int64_t, const qap::Score& score) {
            run.best(scoreOf(score), solutionOf(layout));
        };
        run.search([&] { qap::Solver(config).solve(layout); });
        return run.finish([&] { return play::Answer{scoreOf(layout.score.value()), solutionOf(layout)}; });
    });
}

// The engine's own score of a given layout. Nothing is solved.
val score(val problemInput, val solutionInput) {
    return play::answer([&] {
        const Problem problem = readProblem(problemInput);
        qap::QuadraticAssignmentProblem layout = buildLayout(problem);
        place(layout, readLocations(solutionInput, "solution", problem));
        return play::scored(scoreOf(qap::ScoreCalculator::score(layout)));
    });
}

}  // namespace

EMSCRIPTEN_BINDINGS(play_qap) {
    emscripten::function("solve", &solve);
    emscripten::function("score", &score);
    emscripten::function("version", &play::version);
}
