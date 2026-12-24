// The maxcut module: optimaru's max-cut use case on an undirected graph with weighted edges, exactly as
// MaxCutProblem and MaxCutSolution in src/lib/engine/types.ts describe it: every node goes to side 0 or side 1,
// and an edge between the two sides scores its weight.
//
// How the problem maps to the engine (optimaru 0.20.0, optimaru/max_cut/cpp/mc):
//   - node v is the engine's vertex v, its number is its id. The use case's other rules (pairs that must be
//     together or apart, bounds on the size of a side) stay empty and score 0, so hard is always 0: every
//     split is allowed, all nodes on one side included;
//   - soft is the weight of the edges between the sides (cutWeightCost, a reward, at the engine's own weight 1).
//     Two edges between the same nodes add up; an edge from a node to itself is refused, as nothing can cut it;
//   - swapping the sides gives the same cut. Every answer is the image with node 0 on side 0: a start is turned
//     that way before the engine sees it, and what the engine finds is turned before the caller sees it.
//     score() takes either image. In between the engine may move node 0 like any other node. Pinning it (the
//     engine's fixedSide) would make the turning unnecessary, but what a move of node 0 does would then take a
//     move of all the other nodes at once, and no move of the engine does that: on 1,440 random graphs of 8 to
//     20 nodes, 50,000 steps missed the heaviest cut 51 times with the pin and 8 times without;
//   - without a start the engine begins with the sides alternating by node number (node v on side v % 2). That
//     is the first best of a solve, and the whole answer with a time limit of 0: a place to begin, not a
//     first attempt at a good cut.
#include <cstdint>
#include <string>
#include <vector>

#include "common.hpp"

#include "mc/model/domain.hpp"
#include "mc/score/calculation/score_calculator.hpp"
#include "mc/solver.hpp"

namespace {

using emscripten::val;
using play::Reader;
using play::refuse;

// Far more than any board shows: a larger number is a mistake of the caller.
constexpr std::int64_t kMaxNodes = 10000;
// Numbers per edge in MaxCutProblem.edges: a, b, weight.
constexpr std::size_t kEdgeFields = 3;

struct Problem {
    int nodes = 0;
    std::vector<mc::Edge> edges;
};

Problem readProblem(const val& input) {
    Reader in(input, "problem");
    Problem problem;
    problem.nodes = static_cast<int>(in.integer("nodeCount", 1, kMaxNodes));
    const std::vector<std::int64_t> numbers = in.integers("edges", 0, play::kMaxExact);
    in.done();

    if (numbers.size() % kEdgeFields != 0) {
        refuse("problem.edges has " + std::to_string(numbers.size()) +
               " entries: it must have three per edge (a, b, weight)");
    }
    const std::size_t count = numbers.size() / kEdgeFields;
    problem.edges.reserve(count);
    std::int64_t total = 0;
    for (std::size_t e = 0; e < count; ++e) {
        const std::size_t at = e * kEdgeFields;
        for (std::size_t end = at; end < at + 2; ++end) {
            if (numbers[end] >= problem.nodes) {
                refuse("problem.edges[" + std::to_string(end) + "] is " + std::to_string(numbers[end]) +
                       ": edge " + std::to_string(e) + " must join two of the nodes 0 to " +
                       std::to_string(problem.nodes - 1));
            }
        }
        if (numbers[at] == numbers[at + 1]) {
            refuse("problem.edges[" + std::to_string(at) + "] and problem.edges[" + std::to_string(at + 1) +
                   "] are both " + std::to_string(numbers[at]) + ": edge " + std::to_string(e) +
                   " must join two different nodes");
        }
        const std::int64_t weight = numbers[at + 2];
        // The weight of a cut must cross the boundary exactly, whatever the split.
        if (weight > play::kMaxExact - total) {
            refuse("problem.edges: the weights add up to more than " + std::to_string(play::kMaxExact) +
                   ": use a coarser unit");
        }
        total += weight;
        problem.edges.push_back({static_cast<int>(numbers[at]), static_cast<int>(numbers[at + 1]), weight});
    }
    return problem;
}

// A MaxCutSolution of the caller (`name`: "solution" or "options.start"): the side of every node.
std::vector<int> readSides(const val& input, const std::string& name, const Problem& problem) {
    Reader in(input, name);
    const std::vector<std::int64_t> sides = in.integers("side", 0, 1, problem.nodes, "one per node");
    in.done();
    return std::vector<int>(sides.begin(), sides.end());
}

mc::MaxCutProblem buildGraph(const Problem& problem) {
    mc::MaxCutProblem graph;
    graph.vertexIds.reserve(static_cast<std::size_t>(problem.nodes));
    for (int v = 0; v < problem.nodes; ++v) graph.vertexIds.push_back(std::to_string(v));
    graph.edges = problem.edges;
    return graph;
}

// The engine keeps soft in a double. It is a sum of the problem's integers, so nothing is lost here.
play::Score scoreOf(const mc::Score& score) { return {score.hard, 0, static_cast<std::int64_t>(score.soft)}; }

// Of the two images of a split, the one with node 0 on side 0. The cut is the same.
std::vector<int> turned(std::vector<int> sides) {
    if (sides[0] == 1) {
        for (int& side : sides) side = 1 - side;
    }
    return sides;
}

// The sides as a MaxCutSolution. Every state the engine reports has all nodes on a side.
val solutionOf(const mc::MaxCutProblem& graph) {
    val solution = val::object();
    solution.set("side", val::array(turned(graph.side)));
    return solution;
}

val solve(val problemInput, val optionsInput, val hooks) {
    return play::answer([&] {
        play::Solve run(optionsInput, hooks);
        const Problem problem = readProblem(problemInput);
        mc::MaxCutProblem graph = buildGraph(problem);
        if (run.hasStart()) {
            graph.side = turned(readSides(run.start(), "options.start", problem));
            graph.warmStart = true;  // without it the solve would drop the sides
        }

        mc::Solver::Config config;
        run.configure(config);
        // The graph being solved is the engine's working solution, and it is the new best while this runs.
        config.on_new_best = [&](std::int64_t, const mc::Score& score) {
            run.best(scoreOf(score), solutionOf(graph));
        };
        run.search([&] { mc::Solver(config).solve(graph); });
        return run.finish([&] { return play::Answer{scoreOf(graph.score), solutionOf(graph)}; });
    });
}

// The engine's own score of given sides, whichever way they are turned. Nothing is solved.
val score(val problemInput, val solutionInput) {
    return play::answer([&] {
        const Problem problem = readProblem(problemInput);
        mc::MaxCutProblem graph = buildGraph(problem);
        graph.side = readSides(solutionInput, "solution", problem);
        return play::scored(scoreOf(mc::ScoreCalculator::score(graph)));
    });
}

}  // namespace

EMSCRIPTEN_BINDINGS(play_maxcut) {
    emscripten::function("solve", &solve);
    emscripten::function("score", &score);
    emscripten::function("version", &play::version);
}
