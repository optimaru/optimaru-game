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
//     first, so the search brings the weight down before it looks at the value;
//   - items that are decided already (KnapsackProblem.fixed) are no items of the engine's problem. It packs the
//     open ones into the capacity that the taken ones leave, and what those are worth is added to its score.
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

// KnapsackProblem.fixed: the engine decides.
constexpr std::int64_t kOpen = -1;

struct Problem {
    std::vector<std::int64_t> weight;
    std::vector<std::int64_t> value;
    std::int64_t capacity = 0;
    std::vector<std::int64_t> fixed;  // per item: 1 = taken, 0 = left, or kOpen

    // What that leaves to the engine (settle).
    std::vector<std::size_t> open;  // the open items, in the order of their numbers
    std::int64_t room = 0;          // the capacity without the items taken already
    std::int64_t settledValue = 0;  // what those are worth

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

// Divides the board into what `fixed` decides and what the engine decides.
void settle(Problem& problem, std::vector<std::int64_t> fixed) {
    problem.fixed = std::move(fixed);
    problem.open.clear();
    problem.room = problem.capacity;
    problem.settledValue = 0;
    for (std::size_t i = 0; i < problem.items(); ++i) {
        if (problem.fixed[i] == kOpen) problem.open.push_back(i);
        if (problem.fixed[i] != ks::kSelected) continue;
        problem.room -= problem.weight[i];
        problem.settledValue += problem.value[i];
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
    std::vector<std::int64_t> fixed(problem.items(), kOpen);
    if (in.has("fixed")) fixed = in.integers("fixed", kOpen, 1, items, "one per item, as in weight");
    in.done();
    checkTotal(problem.weight, "weight");
    checkTotal(problem.value, "value");
    settle(problem, std::move(fixed));
    if (problem.room < 0) {
        refuse("problem.fixed takes items that weigh " + std::to_string(problem.capacity - problem.room) +
               " together, more than problem.capacity (" + std::to_string(problem.capacity) +
               "): what is fixed must keep every rule");
    }
    return problem;
}

// A KnapsackSolution of the caller (`name`: "solution" or "options.start"): per item, 1 = taken, 0 = left. One that
// does not hold what is fixed answers another problem and is refused.
std::vector<std::int64_t> readSelected(const val& input, const std::string& name, const Problem& problem) {
    Reader in(input, name);
    std::vector<std::int64_t> selected =
            in.integers("selected", 0, 1, static_cast<std::int64_t>(problem.items()), "one per item");
    in.done();
    for (std::size_t i = 0; i < selected.size(); ++i) {
        if (problem.fixed[i] == kOpen || problem.fixed[i] == selected[i]) continue;
        const std::string entry = "[" + std::to_string(i) + "]";
        refuse(name + ".selected" + entry + " is " + std::to_string(selected[i]) + ": it must be " +
               std::to_string(problem.fixed[i]) + ", as problem.fixed" + entry + " says");
    }
    return selected;
}

// The open items and the room there is for them.
ks::KnapsackProblem buildKnapsack(const Problem& problem) {
    ks::KnapsackProblem knapsack;
    knapsack.capacity = problem.room;
    knapsack.items.reserve(problem.open.size());
    for (const std::size_t i : problem.open) {
        ks::Item item;
        item.id = std::to_string(i);
        item.weight = problem.weight[i];
        item.value = problem.value[i];
        knapsack.items.push_back(std::move(item));
    }
    return knapsack;
}

// `selected` is the whole board's (readSelected).
void select(ks::KnapsackProblem& knapsack, const Problem& problem, const std::vector<std::int64_t>& selected) {
    for (std::size_t k = 0; k < problem.open.size(); ++k) {
        knapsack.items[k].selected = selected[problem.open[k]] == 1 ? ks::kSelected : ks::kNotSelected;
    }
}

// The engine keeps soft in a double. It is a sum of the problem's integers, so nothing is lost here.
play::Score scoreOf(const Problem& problem, const ks::Score& score) {
    return {score.hard, 0, static_cast<std::int64_t>(score.soft) + problem.settledValue};
}

// The selection of the whole board, what is fixed included, as a KnapsackSolution.
val solutionOf(const Problem& problem, const ks::KnapsackProblem& knapsack) {
    std::vector<int> selected(problem.fixed.begin(), problem.fixed.end());
    for (std::size_t k = 0; k < problem.open.size(); ++k) {
        selected[problem.open[k]] = knapsack.items[k].isSelected() ? 1 : 0;
    }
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
            select(knapsack, problem, readSelected(run.start(), "options.start", problem));
            knapsack.warmStart = true;  // without it the solve would drop the selection
        }

        ks::Solver::Config config;
        run.configure(config);
        // The problem being solved is the engine's working solution, and it is the new best while this runs.
        config.on_new_best = [&](std::int64_t, const ks::Score& score) {
            run.best(scoreOf(problem, score), solutionOf(problem, knapsack));
        };
        run.search([&] { ks::Solver(config).solve(knapsack); });
        return run.finish([&] {
            return play::Answer{scoreOf(problem, knapsack.score), solutionOf(problem, knapsack)};
        });
    });
}

// The engine's own score of a given selection. Nothing is solved, and nothing is taken as settled: the engine weighs
// and counts every item, the fixed ones included.
val score(val problemInput, val solutionInput) {
    return play::answer([&] {
        Problem problem = readProblem(problemInput);
        const std::vector<std::int64_t> selected = readSelected(solutionInput, "solution", problem);
        settle(problem, std::vector<std::int64_t>(problem.items(), kOpen));
        ks::KnapsackProblem knapsack = buildKnapsack(problem);
        select(knapsack, problem, selected);
        return play::scored(scoreOf(problem, ks::ScoreCalculator::score(knapsack)));
    });
}

}  // namespace

EMSCRIPTEN_BINDINGS(play_knapsack) {
    emscripten::function("solve", &solve);
    emscripten::function("score", &score);
    emscripten::function("version", &play::version);
}
