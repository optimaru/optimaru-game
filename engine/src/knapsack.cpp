// The knapsack module: optimaru's knapsack use case as the plain 0/1 knapsack, exactly as KnapsackProblem and
// KnapsackSolution in src/lib/engine/types.ts describe it: one bag, one weight limit, every item taken or left.
//
// How the problem maps to the engine (optimaru 0.20.0, optimaru/knapsack/cpp/ks):
//   - item i is the engine's item i, its number is its id (the engine wants ids that differ). The use case's
//     other rules (more resources, mandatory and forbidden items, groups, items that need others) stay empty
//     and score 0;
//   - hard is minus the weight over the capacity (knapsackCapacityCost) and soft is the value taken
//     (selectedValueCost, a reward), both at the engine's own weight, 1;
//   - without a start the engine first packs greedily: by value per weight, every item that still fits. That
//     is the first best of a solve, and the whole answer with a time limit of 0;
//   - a start decides every item, so the greedy adds nothing to it. It may be over the capacity: hard comes
//     first, so the search brings the weight down before it looks at the value.
//
// Now and then the engine re-decides a window of the items exactly (ks/move/custom/moves.hpp): 8 to 64 items to
// each side of where the greedy stops, with a table of window x (room + 1) cells that may hold 1,000,000. The
// wide windows hold a whole board of 25 items, which solves it, as long as the capacity is below 40,000; above
// that the window shrinks and the search relies on its small moves.
#include <cstdint>
#include <string>
#include <utility>
#include <vector>

#include "common.hpp"

#include "ks/model/domain.hpp"
#include "ks/score/calculation/score_calculator.hpp"
#include "ks/solver.hpp"

namespace {

using emscripten::val;
using play::Reader;
using play::refuse;

// Far more than any board shows: a larger list is a mistake of the caller.
constexpr std::int64_t kMaxItems = 10000;

struct Problem {
    std::vector<std::int64_t> weight;
    std::vector<std::int64_t> value;
    std::int64_t capacity = 0;

    std::size_t items() const { return weight.size(); }
};

// Refuses numbers whose total could not cross the boundary exactly, whatever is taken.
void checkTotal(const std::vector<std::int64_t>& numbers, const char* field) {
    std::int64_t total = 0;
    for (const std::int64_t number : numbers) {
        if (number > play::kMaxExact - total) {
            refuse(std::string("problem.") + field + " adds up to more than " +
                   std::to_string(play::kMaxExact) + ": use a coarser unit");
        }
        total += number;
    }
}

Problem readProblem(const val& input) {
    Reader in(input, "problem");
    Problem problem;
    problem.weight = in.integers("weight", 1, play::kMaxExact);
    const auto items = static_cast<std::int64_t>(problem.items());
    if (items < 1 || items > kMaxItems) {
        refuse("problem.weight has " + std::to_string(items) + " entries: there must be 1 to " +
               std::to_string(kMaxItems) + " items");
    }
    problem.value = in.integers("value", 0, play::kMaxExact, items, "one per item, as in weight");
    problem.capacity = in.integer("capacity", 0, play::kMaxExact);
    in.done();
    checkTotal(problem.weight, "weight");
    checkTotal(problem.value, "value");
    return problem;
}

// A KnapsackSolution of the caller (`name`: "solution" or "options.start"): per item, 1 = taken, 0 = left.
std::vector<std::int64_t> readSelected(const val& input, const std::string& name, const Problem& problem) {
    Reader in(input, name);
    std::vector<std::int64_t> selected =
            in.integers("selected", 0, 1, static_cast<std::int64_t>(problem.items()), "one per item");
    in.done();
    return selected;
}

ks::KnapsackProblem buildKnapsack(const Problem& problem) {
    ks::KnapsackProblem knapsack;
    knapsack.capacity = problem.capacity;
    knapsack.items.reserve(problem.items());
    for (std::size_t i = 0; i < problem.items(); ++i) {
        ks::Item item;
        item.id = std::to_string(i);
        item.weight = problem.weight[i];
        item.value = problem.value[i];
        knapsack.items.push_back(std::move(item));
    }
    return knapsack;
}

void select(ks::KnapsackProblem& knapsack, const std::vector<std::int64_t>& selected) {
    for (std::size_t i = 0; i < selected.size(); ++i) {
        knapsack.items[i].selected = selected[i] == 1 ? ks::kSelected : ks::kNotSelected;
    }
}

// The engine keeps soft in a double. It is a sum of the problem's integers, so nothing is lost here.
play::Score scoreOf(const ks::Score& score) { return {score.hard, 0, static_cast<std::int64_t>(score.soft)}; }

// The selection as a KnapsackSolution.
val solutionOf(const ks::KnapsackProblem& knapsack) {
    std::vector<int> selected;
    selected.reserve(knapsack.items.size());
    for (const ks::Item& item : knapsack.items) selected.push_back(item.isSelected() ? 1 : 0);
    val solution = val::object();
    solution.set("selected", val::array(selected));
    return solution;
}

val solve(val problemInput, val optionsInput, val hooks) {
    return play::answer([&] {
        play::Solve run(optionsInput, hooks);
        const Problem problem = readProblem(problemInput);
        ks::KnapsackProblem knapsack = buildKnapsack(problem);
        if (run.hasStart()) {
            select(knapsack, readSelected(run.start(), "options.start", problem));
            knapsack.warmStart = true;  // without it the solve would drop the selection
        }

        ks::Solver::Config config;
        run.configure(config);
        // The problem being solved is the engine's working solution, and it is the new best while this runs.
        config.on_new_best = [&](std::int64_t, const ks::Score& score) {
            run.best(scoreOf(score), solutionOf(knapsack));
        };
        run.search([&] { ks::Solver(config).solve(knapsack); });
        return run.finish([&] { return play::Answer{scoreOf(knapsack.score), solutionOf(knapsack)}; });
    });
}

// The engine's own score of a given selection. Nothing is solved.
val score(val problemInput, val solutionInput) {
    return play::answer([&] {
        const Problem problem = readProblem(problemInput);
        ks::KnapsackProblem knapsack = buildKnapsack(problem);
        select(knapsack, readSelected(solutionInput, "solution", problem));
        return play::scored(scoreOf(ks::ScoreCalculator::score(knapsack)));
    });
}

}  // namespace

EMSCRIPTEN_BINDINGS(play_knapsack) {
    emscripten::function("solve", &solve);
    emscripten::function("score", &score);
    emscripten::function("version", &play::version);
}
