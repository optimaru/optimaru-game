// The loading module: optimaru's container loading use case as one floor seen from above, exactly as
// LoadingProblem and LoadingSolution in src/lib/engine/types.ts describe it.
//
// How the problem maps to the engine (optimaru 0.20.0, optimaru/container_loading/cpp/cl):
//   - the floor is the only container, x along its length from the closed end and y along its width. It is as
//     tall as every item (kTall), so nothing can stand on anything: a place is a place on the floor;
//   - every item is optional with priority = value: left out, it costs its value on the soft level
//     (optionalItemCost), and no answer ever breaks a hard rule;
//   - rotatable is Rotation::Upright (as given, or turned by 90 degrees), otherwise Rotation::Fixed.
//
// What the engine decides is the order in which the items are loaded, nothing else. Its decoder
// (cl/score/calculation/packing.hpp) then puts them down one after the other: each goes to the free corner
// nearest the closed end (smallest x, then smallest y) at which it fits, and one that fits at no corner stays
// out. A turnable item that fits both ways round at that corner is turned by a rule and not by the search:
// the way that divides the free room better, else the one that reaches less far along x. So there are floor
// plans that no order leads to, and a plan made by hand can be worth more than the best order. For the same
// reason the engine cannot score given positions: score() reads an order.
#include <cstddef>
#include <cstdint>
#include <string>
#include <utility>
#include <vector>

#include "common.hpp"

#include "cl/constraints.hpp"
#include "cl/model/domain.hpp"
#include "cl/score/calculation/packing.hpp"
#include "cl/score/calculation/score_calculator.hpp"
#include "cl/solver.hpp"
#include "optimaru/score/levels.hpp"

namespace {

using emscripten::val;
using play::Reader;
using play::refuse;

// The height of the floor's container and of every item.
constexpr int kTall = 1;
// The construction loads the items one by one before the search first looks at the clock: about a second of
// work for this many, so a time limit still means something.
constexpr std::size_t kMaxItems = 2000;

cl::ContainerLoadingProblem readProblem(const val& input) {
    Reader in(input, "problem");
    cl::ContainerLoadingProblem problem;
    cl::Container floor;
    floor.id = "floor";
    floor.length = static_cast<int>(in.integer("length", 1, cl::kMaxLength));
    floor.width = static_cast<int>(in.integer("width", 1, cl::kMaxLength));
    floor.height = kTall;
    floor.cost = 0.0;  // using the floor costs nothing: the score is the value left out alone
    std::vector<Reader> items = in.objects("items");
    in.done();
    if (items.empty()) refuse("problem.items is empty: there must be at least one item to load");
    if (items.size() > kMaxItems) {
        refuse("problem.items has " + std::to_string(items.size()) + " entries: it can have at most " +
               std::to_string(kMaxItems));
    }
    problem.containers.push_back(std::move(floor));
    problem.items.reserve(items.size());
    for (Reader& reader : items) {
        cl::Item item;
        item.id = std::to_string(problem.items.size());
        item.length = static_cast<int>(reader.integer("length", 1, cl::kMaxLength));
        item.width = static_cast<int>(reader.integer("width", 1, cl::kMaxLength));
        item.height = kTall;
        item.priority = static_cast<int>(reader.integer("value", 1, cl::kMaxPriority));
        item.rotations = reader.boolean("rotatable") ? cl::Rotation::Upright : cl::Rotation::Fixed;
        item.optional = true;
        reader.done();
        problem.items.push_back(std::move(item));
    }
    return problem;
}

// The loading order of a LoadingSolution of the caller (`name`: "solution" or "options.start"). Its
// placements are not read: they follow from the order, and the engine takes no positions.
//
// `complete`: whether every item must be listed. The engine counts an item that its list does not hold
// nowhere, not even as left out, so an incomplete order would score too well.
std::vector<int> readOrder(const val& input, const std::string& name, std::size_t itemCount,
                           bool complete) {
    Reader in(input, name);
    const std::vector<std::int64_t> listed =
            in.integers("order", 0, static_cast<std::int64_t>(itemCount) - 1);
    in.raw("placements");  // a field of the type, so not a misspelt one
    in.done();

    constexpr int kNowhere = -1;
    std::vector<int> where(itemCount, kNowhere);
    std::vector<int> order;
    order.reserve(listed.size());
    for (std::size_t k = 0; k < listed.size(); ++k) {
        int& seen = where[static_cast<std::size_t>(listed[k])];
        if (seen != kNowhere) {
            refuse(name + ".order[" + std::to_string(k) + "] is item " + std::to_string(listed[k]) +
                   ", which order[" + std::to_string(seen) + "] loads already: an item is loaded once");
        }
        seen = static_cast<int>(k);
        order.push_back(static_cast<int>(listed[k]));
    }
    for (std::size_t item = 0; complete && item < itemCount; ++item) {
        if (where[item] != kNowhere) continue;
        refuse(name + ".order does not list item " + std::to_string(item) + " (it has " +
               std::to_string(order.size()) + " of the " + std::to_string(itemCount) +
               " items): list every item once, those left out too. An item that finds no room at its turn "
               "stays out");
    }
    return order;
}

play::Score scoreOf(const cl::Score& score) {
    return {score.hard, 0, optimaru::round_score_level(score.soft, "soft")};
}

// The floor's loading order with the places it leads to, as a LoadingSolution. The engine writes the
// positions to its items only after the search, so while it runs they are read off the order here, by the
// engine's own decoder.
val solutionOf(const cl::ContainerLoadingProblem& problem) {
    const std::vector<int>& order = problem.containers.front().items;
    cl::Packing packing;
    cl::decode(problem, 0, order, packing);
    const cl::Box nowhere;  // all zeros: what the type asks for an item left out
    std::vector<const cl::Box*> boxes(problem.items.size(), nullptr);
    for (const cl::Box& box : packing.boxes) boxes[static_cast<std::size_t>(box.item)] = &box;

    val placements = val::array();
    for (const cl::Box* placed : boxes) {
        const cl::Box& box = placed != nullptr ? *placed : nowhere;
        val placement = val::object();
        placement.set("placed", placed != nullptr);
        placement.set("x", box.x);
        placement.set("y", box.y);
        placement.set("dx", box.length);
        placement.set("dy", box.width);
        placements.call<void>("push", placement);
    }
    val solution = val::object();
    solution.set("order", val::array(order));
    solution.set("placements", placements);
    return solution;
}

val solve(val problemInput, val optionsInput, val hooks) {
    return play::answer([&] {
        play::Solve run(optionsInput, hooks);
        cl::ContainerLoadingProblem problem = readProblem(problemInput);
        // A start is a warm start: the construction adds the items it does not list, after the others.
        if (run.hasStart()) {
            problem.containers.front().items =
                    readOrder(run.start(), "options.start", problem.items.size(), false);
        }

        cl::Solver::Config config;
        run.configure(config);
        config.target_score = cl::Score{0, 0.0};  // everything is loaded: nothing is left to search for
        // The problem being solved is the engine's working solution, and it is the new best while this runs.
        config.on_new_best = [&](std::int64_t, const cl::Score& score) {
            run.best(scoreOf(score), solutionOf(problem));
        };
        // Of the engine's constraints only optionalItemCost can differ from 0 on this problem. Scoring with
        // it alone takes the same steps to the same answer as the whole default set, in about 3/4 of the time.
        cl::DecomposedCalculator calculator;
        cl::defaultConstraints().only({"optionalItemCost"}).into(calculator);
        run.search([&] { cl::Solver(config).solve(problem, calculator); });
        return run.finish([&] { return play::Answer{scoreOf(problem.score), solutionOf(problem)}; });
    });
}

// The engine's own score of a loading order: its full recompute over every default constraint, which is not
// the calculator the search uses. Nothing is solved.
val score(val problemInput, val solutionInput) {
    return play::answer([&] {
        cl::ContainerLoadingProblem problem = readProblem(problemInput);
        problem.containers.front().items =
                readOrder(solutionInput, "solution", problem.items.size(), true);
        return play::scored(scoreOf(cl::ScoreCalculator::score(problem)));
    });
}

}  // namespace

EMSCRIPTEN_BINDINGS(play_loading) {
    emscripten::function("solve", &solve);
    emscripten::function("score", &score);
    emscripten::function("version", &play::version);
}
