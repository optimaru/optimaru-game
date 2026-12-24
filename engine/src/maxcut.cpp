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
//     first attempt at a good cut;
//   - nodes whose side is decided already (MaxCutProblem.fixed) are not pinned either, for the same reason. All
//     those on one side are one vertex of the engine, with the edges of all of them, those on the other side
//     another, and the use case's rule for a pair that must be apart (differentPartitionPairs, hard) holds the
//     two on different sides. To swap them is one move, and the same as moving everybody else. What is cut
//     between fixed nodes is a constant beside the engine's score. The answers are turned so that the fixed
//     nodes are where they were put; node 0 may then be on side 1.
//
// Where a solve begins matters here. When the alternating sides happen to be a split that no small change makes
// better, the engine never leaves it, whatever its seed and however long the solve is (5 of 600 boards of 8 nodes,
// 1 of 600 of 12). A caller can number its nodes so that a solve begins with a poor cut. With some of them fixed no
// numbering of the caller's can see to that, so the open ones are given out here (beginLow).
#include <cstddef>
#include <cstdint>
#include <string>
#include <utility>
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
// MaxCutProblem.fixed: the engine decides.
constexpr int kOpen = -1;

struct Problem {
    int nodes = 0;
    std::vector<mc::Edge> edges;
    std::vector<int> fixed;  // per node: its side, or kOpen

    // What that leaves to the engine (settle). Its vertices are one for each of `fixedSides`, then the open nodes.
    std::vector<int> open;        // the nodes without a side
    std::vector<int> fixedSides;  // the sides that have fixed nodes; none when no node is open
    std::int64_t settledCut = 0;  // the weight between the fixed nodes of the two sides
};

// Divides the board into what `fixed` decides and what the engine decides.
void settle(Problem& problem, std::vector<int> fixed) {
    problem.fixed = std::move(fixed);
    problem.open.clear();
    problem.fixedSides.clear();
    problem.settledCut = 0;
    bool used[mc::kSideCount] = {false, false};
    for (int node = 0; node < problem.nodes; ++node) {
        const int side = problem.fixed[static_cast<std::size_t>(node)];
        if (side == kOpen) {
            problem.open.push_back(node);
        } else {
            used[side] = true;
        }
    }
    for (int side = 0; side < mc::kSideCount; ++side) {
        if (used[side] && !problem.open.empty()) problem.fixedSides.push_back(side);
    }
    for (const mc::Edge& edge : problem.edges) {
        const int a = problem.fixed[static_cast<std::size_t>(edge.source)];
        const int b = problem.fixed[static_cast<std::size_t>(edge.target)];
        if (a != kOpen && b != kOpen && a != b) problem.settledCut += edge.weight;
    }
}

// Numbers the open nodes so that the engine begins with a split that cuts little (see the top of this file): from
// their own order on, two of them on different sides change places as long as that cuts less. On a graph far larger
// than a board it stops early.
void beginLow(Problem& problem) {
    const auto at = [](int node) { return static_cast<std::size_t>(node); };
    // The side every node begins on: the engine's vertex v on side v % 2.
    std::vector<int> side(problem.fixed.size(), 0);
    for (int node = 0; node < problem.nodes; ++node) {
        if (problem.fixed[at(node)] != kOpen && problem.fixed[at(node)] != problem.fixedSides[0]) side[at(node)] = 1;
    }
    for (std::size_t k = 0; k < problem.open.size(); ++k) {
        side[at(problem.open[k])] = static_cast<int>((problem.fixedSides.size() + k) % mc::kSideCount);
    }
    std::vector<std::vector<mc::Edge>> edgesOf(problem.fixed.size());
    for (const mc::Edge& edge : problem.edges) {
        edgesOf[at(edge.source)].push_back(edge);
        edgesOf[at(edge.target)].push_back(edge);
    }
    std::int64_t work = 20'000'000;
    const auto cutAt = [&](int node) {
        std::int64_t cut = 0;
        for (const mc::Edge& edge : edgesOf[at(node)]) {
            if (side[at(edge.source)] != side[at(edge.target)]) cut += edge.weight;
        }
        work -= 1 + static_cast<std::int64_t>(edgesOf[at(node)].size());
        return cut;
    };
    for (bool changed = true; changed;) {
        changed = false;
        for (std::size_t a = 0; a < problem.open.size(); ++a) {
            for (std::size_t b = a + 1; b < problem.open.size(); b += 2) {  // every other one is on the other side
                if (work <= 0) return;
                int& one = problem.open[a];
                int& other = problem.open[b];
                // An edge between the two is cut before and after, and counted twice in both.
                const std::int64_t before = cutAt(one) + cutAt(other);
                std::swap(side[at(one)], side[at(other)]);
                if (cutAt(one) + cutAt(other) < before) {
                    std::swap(one, other);
                    changed = true;
                } else {
                    std::swap(side[at(one)], side[at(other)]);
                }
            }
        }
    }
}

Problem readProblem(const val& input) {
    Reader in(input, "problem");
    Problem problem;
    problem.nodes = static_cast<int>(in.integer("nodeCount", 1, kMaxNodes));
    const std::vector<std::int64_t> numbers = in.integers("edges", 0, play::kMaxExact);
    std::vector<std::int64_t> fixed(static_cast<std::size_t>(problem.nodes), kOpen);
    if (in.has("fixed")) fixed = in.integers("fixed", kOpen, 1, problem.nodes, "one per node");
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
    settle(problem, std::vector<int>(fixed.begin(), fixed.end()));
    return problem;
}

// A MaxCutSolution of the caller (`name`: "solution" or "options.start"): the side of every node. One that does not
// hold what is fixed answers another problem and is refused, its mirror image too: what is fixed says which is which.
std::vector<int> readSides(const val& input, const std::string& name, const Problem& problem) {
    Reader in(input, name);
    const std::vector<std::int64_t> sides = in.integers("side", 0, 1, problem.nodes, "one per node");
    in.done();
    for (std::size_t v = 0; v < sides.size(); ++v) {
        if (problem.fixed[v] == kOpen || problem.fixed[v] == sides[v]) continue;
        const std::string entry = "[" + std::to_string(v) + "]";
        refuse(name + ".side" + entry + " is " + std::to_string(sides[v]) + ": it must be " +
               std::to_string(problem.fixed[v]) + ", as problem.fixed" + entry + " says");
    }
    return std::vector<int>(sides.begin(), sides.end());
}

mc::MaxCutProblem buildGraph(const Problem& problem) {
    mc::MaxCutProblem graph;
    std::vector<int> vertexOf(static_cast<std::size_t>(problem.nodes), -1);
    for (const int side : problem.fixedSides) {
        for (std::size_t node = 0; node < vertexOf.size(); ++node) {
            if (problem.fixed[node] == side) vertexOf[node] = static_cast<int>(graph.vertexIds.size());
        }
        graph.vertexIds.push_back("side " + std::to_string(side));
    }
    for (const int node : problem.open) {
        vertexOf[static_cast<std::size_t>(node)] = static_cast<int>(graph.vertexIds.size());
        graph.vertexIds.push_back(std::to_string(node));
    }
    const auto isOpen = [&](int node) { return problem.fixed[static_cast<std::size_t>(node)] == kOpen; };
    graph.edges.reserve(problem.edges.size());
    for (const mc::Edge& edge : problem.edges) {
        if (!isOpen(edge.source) && !isOpen(edge.target)) continue;
        graph.edges.push_back({vertexOf[static_cast<std::size_t>(edge.source)],
                               vertexOf[static_cast<std::size_t>(edge.target)], edge.weight});
    }
    if (problem.fixedSides.size() == mc::kSideCount) graph.differentPartitionPairs.push_back({0, 1});
    return graph;
}

// `sides` are those of the whole board (readSides).
void setSides(mc::MaxCutProblem& graph, const Problem& problem, const std::vector<int>& sides) {
    graph.side = problem.fixedSides;
    for (const int node : problem.open) graph.side.push_back(sides[static_cast<std::size_t>(node)]);
}

// The engine keeps soft in a double. It is a sum of the problem's integers, so nothing is lost here.
play::Score scoreOf(const Problem& problem, const mc::Score& score) {
    return {score.hard, 0, static_cast<std::int64_t>(score.soft) + problem.settledCut};
}

// Of the two images of a split, the one with the first vertex on `side`. The cut is the same.
std::vector<int> turned(std::vector<int> sides, int side) {
    if (!sides.empty() && sides[0] != side) {
        for (int& other : sides) other = 1 - other;
    }
    return sides;
}

// The sides of the whole board, what is fixed included, as a MaxCutSolution. Every state the engine reports has all
// nodes on a side.
val solutionOf(const Problem& problem, const mc::MaxCutProblem& graph) {
    const std::size_t first = problem.fixedSides.size();  // the vertex of the first open node
    const std::vector<int> found = turned(graph.side, first > 0 ? problem.fixedSides[0] : 0);
    std::vector<int> sides = problem.fixed;
    for (std::size_t k = 0; k < problem.open.size(); ++k) {
        sides[static_cast<std::size_t>(problem.open[k])] = found[first + k];
    }
    val solution = val::object();
    solution.set("side", val::array(sides));
    return solution;
}

val solve(val problemInput, val optionsInput, val hooks) {
    return play::answer([&] {
        play::Solve run(optionsInput, hooks);
        Problem problem = readProblem(problemInput);
        if (!problem.fixedSides.empty()) beginLow(problem);
        mc::MaxCutProblem graph = buildGraph(problem);
        if (run.hasStart()) {
            setSides(graph, problem, readSides(run.start(), "options.start", problem));
            if (problem.fixedSides.empty()) graph.side = turned(graph.side, 0);
            graph.warmStart = true;  // without it the solve would drop the sides
        }

        mc::Solver::Config config;
        run.configure(config);
        // The graph being solved is the engine's working solution, and it is the new best while this runs.
        config.on_new_best = [&](std::int64_t, const mc::Score& score) {
            run.best(scoreOf(problem, score), solutionOf(problem, graph));
        };
        run.search([&] { mc::Solver(config).solve(graph); });
        return run.finish([&] {
            return play::Answer{scoreOf(problem, graph.score), solutionOf(problem, graph)};
        });
    });
}

// The engine's own score of given sides, whichever way they are turned unless some are fixed. Nothing is solved, and
// nothing is taken as settled: the engine counts every edge, those between fixed nodes included.
val score(val problemInput, val solutionInput) {
    return play::answer([&] {
        Problem problem = readProblem(problemInput);
        const std::vector<int> sides = readSides(solutionInput, "solution", problem);
        settle(problem, std::vector<int>(sides.size(), kOpen));
        mc::MaxCutProblem graph = buildGraph(problem);
        setSides(graph, problem, sides);
        return play::scored(scoreOf(problem, mc::ScoreCalculator::score(graph)));
    });
}

}  // namespace

EMSCRIPTEN_BINDINGS(play_maxcut) {
    emscripten::function("solve", &solve);
    emscripten::function("score", &score);
    emscripten::function("version", &play::version);
}
