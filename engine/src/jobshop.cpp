// The jobshop module: optimaru's project job scheduling use case as a job shop, exactly as JobShopProblem and
// JobShopSolution in src/lib/engine/types.ts describe it. A job is a chain of operations, an operation holds
// one machine for a fixed time, a machine does one operation at a time, and the last operation should end
// as early as possible.
//
// How the problem maps to the engine (optimaru 0.20.0, optimaru/project_job_scheduling/cpp/pjs):
//   - a machine is a renewable resource of capacity 1: a time unit in which k operations share it costs
//     k - 1 on the hard level (renewableResourceCapacityCost);
//   - an operation is a job with one execution mode, so all the engine decides about it is its delay: how
//     long it waits once the previous operation of its job has ended. A delay is never negative, so an
//     answer that starts an operation before that end has no counterpart in the engine and is refused;
//   - one SINK follows the last operation of every job, so its end is the end of the whole shop: the
//     makespan (makespanCost, soft, weight 1). The engine reads it off the SINK alone, and would see 0
//     without one;
//   - the medium level (projectDelayCost: how long after the project's critical path the SINK ends) is
//     always 0, because criticalPathDuration is an end that no plan of the search can pass;
//   - delayRangeSize bounds the delays the engine chooses from. When nothing waits without a reason, some
//     machine works at every moment until the end, so neither the plan nor any wait in it is longer than
//     all durations together. That sum is the longest delay on offer, unless a given start waits longer.
//
// What it costs: the engine keeps a table of every time unit of every machine, and its construction tries
// every delay on offer for every operation: operations x total duration trials before the first answer. Count
// time in the units of a board, not in seconds. A time limit without a step limit can run out before the
// construction is done: the operations it has not placed by then start as soon as their jobs allow, whatever
// their machines are doing, and the hard level says so. With a step limit the construction is always finished,
// and a finished construction books no machine twice.
#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <map>
#include <string>
#include <utility>
#include <vector>

#include "common.hpp"

#include "pjs/model/domain.hpp"
#include "pjs/score/calculation/score_calculator.hpp"
#include "pjs/solver.hpp"

namespace {

using emscripten::val;
using play::Reader;
using play::refuse;

constexpr std::int64_t kMaxMachines = 1000;
constexpr std::int64_t kMaxOperations = 5000;
// The most all durations may add up to, and the latest start an answer of the caller may have.
constexpr std::int64_t kMaxTime = 100000;
// No plan the search can pass through ends later than one job with every operation, each of them waiting as
// long as it can. That end stays below 10^9, the engine's unit of the medium level: it folds the medium level
// into its soft level as medium * 10^9 + soft, and would take a longer makespan for a project delay.
static_assert(kMaxOperations * kMaxTime + kMaxTime < pjs::kMediumUnit);

struct Operation {
    int machine = 0;
    int duration = 0;
    bool first = false;  // of its job
    bool last = false;   // of its job
};

struct Problem {
    int machines = 0;
    std::vector<Operation> operations;  // in the caller's order: job by job
    int totalDuration = 0;
};

// Per operation: how long it waits after the previous operation of its job. Empty when nothing is placed.
using Delays = std::vector<int>;

std::string entry(std::size_t index) { return "problem.operations[" + std::to_string(index) + "]"; }

Problem readProblem(const val& input) {
    Reader in(input, "problem");
    Problem problem;
    problem.machines = static_cast<int>(in.integer("machines", 1, kMaxMachines));
    std::vector<Reader> readers = in.objects("operations");
    in.done();
    if (readers.empty()) refuse("problem.operations is empty: a shop has at least one operation");
    if (readers.size() > static_cast<std::size_t>(kMaxOperations)) {
        refuse("problem.operations has " + std::to_string(readers.size()) +
               " entries: it must have at most " + std::to_string(kMaxOperations));
    }

    std::map<std::int64_t, std::size_t> lastOfJob;  // the last operation of each job read so far
    std::int64_t job = -1;
    std::int64_t totalDuration = 0;
    problem.operations.reserve(readers.size());
    for (std::size_t k = 0; k < readers.size(); ++k) {
        Reader& reader = readers[k];
        const std::int64_t previousJob = job;
        job = reader.integer("job", 0, play::kMaxExact);
        Operation operation;
        operation.machine = static_cast<int>(reader.integer("machine", 0, problem.machines - 1));
        operation.duration = static_cast<int>(reader.integer("duration", 1, kMaxTime));
        reader.done();
        if (job != previousJob) {
            const auto ended = lastOfJob.find(job);
            if (ended != lastOfJob.end()) {
                refuse(entry(k) + ".job is " + std::to_string(job) + ", but the operations of that job ended at " +
                       entry(ended->second) +
                       ": list the operations job by job, each job's in the order they must run");
            }
            operation.first = true;
            if (k > 0) problem.operations.back().last = true;
        }
        lastOfJob[job] = k;
        totalDuration += operation.duration;
        problem.operations.push_back(operation);
    }
    problem.operations.back().last = true;
    if (totalDuration > kMaxTime) {
        refuse("problem.operations: the durations add up to " + std::to_string(totalDuration) +
               ", and the engine keeps a table of every time unit: the total must be at most " +
               std::to_string(kMaxTime) + ". Use a coarser unit");
    }
    problem.totalDuration = static_cast<int>(totalDuration);
    return problem;
}

// A JobShopSolution of the caller (`name`: "solution" or "options.start") as the engine's delays. Two
// operations on one machine at a time are read as they are: the score counts them.
Delays readDelays(const val& input, const std::string& name, const Problem& problem) {
    Reader in(input, name);
    const std::size_t count = problem.operations.size();
    const std::vector<std::int64_t> starts =
            in.integers("start", 0, kMaxTime, static_cast<std::int64_t>(count), "one per operation");
    in.done();
    Delays delays(count);
    std::int64_t ready = 0;  // when the previous operation of the job ends
    for (std::size_t k = 0; k < count; ++k) {
        const Operation& operation = problem.operations[k];
        if (operation.first) ready = 0;
        if (starts[k] < ready) {
            refuse(name + ".start[" + std::to_string(k) + "] is " + std::to_string(starts[k]) +
                   ", but operation " + std::to_string(k - 1) + ", the one before it in its job, ends at " +
                   std::to_string(ready) + ": an operation starts after the previous one of its job has ended");
        }
        delays[k] = static_cast<int>(starts[k] - ready);
        ready = starts[k] + operation.duration;
    }
    return delays;
}

pjs::Job jobOf(std::string id, pjs::JobType type, int duration) {
    pjs::ExecutionMode only;
    only.id = "only";
    only.duration = duration;
    pjs::Job job;
    job.id = std::move(id);
    job.jobType = type;
    job.executionModes.push_back(std::move(only));
    return job;
}

// The shop as the engine's schedule: allocation k is operation k, and the SINK comes after them.
pjs::ProjectJobSchedule buildShop(const Problem& problem, const Delays& delays) {
    const std::size_t count = problem.operations.size();
    int longestDelay = problem.totalDuration;
    for (const int delay : delays) longestDelay = std::max(longestDelay, delay);
    int latestEnd = 0;  // of any plan whose delays are at most longestDelay
    int end = 0;
    for (const Operation& operation : problem.operations) {
        if (operation.first) end = 0;
        end += longestDelay + operation.duration;
        latestEnd = std::max(latestEnd, end);
    }

    pjs::ProjectJobSchedule shop;
    shop.delayRangeSize = longestDelay + 1;
    pjs::Project project;
    project.id = "shop";
    project.criticalPathDuration = latestEnd;
    shop.projects.push_back(std::move(project));
    shop.resources.reserve(static_cast<std::size_t>(problem.machines));
    for (int m = 0; m < problem.machines; ++m) {
        pjs::Resource machine;
        machine.id = "machine " + std::to_string(m);
        machine.capacity = 1;
        machine.renewable = true;
        shop.resources.push_back(std::move(machine));
    }

    shop.jobs.reserve(count + 1);
    shop.allocations.resize(count + 1);
    pjs::Allocation& sink = shop.allocations[count];
    for (std::size_t k = 0; k < count; ++k) {
        const Operation& operation = problem.operations[k];
        const int index = static_cast<int>(k);
        pjs::Job job = jobOf("operation " + std::to_string(k), pjs::JobType::STANDARD, operation.duration);
        job.executionModes[0].resourceRequirements.push_back({operation.machine, 1});
        pjs::Allocation& allocation = shop.allocations[k];
        allocation.id = job.id;
        allocation.job = index;
        if (!operation.first) allocation.predecessorAllocations.push_back(index - 1);
        if (!delays.empty()) allocation.modeDelay = shop.valueOf(delays[k], 0);
        if (operation.last) sink.predecessorAllocations.push_back(index);
        shop.jobs.push_back(std::move(job));
    }
    shop.jobs.push_back(jobOf("end", pjs::JobType::SINK, 0));
    sink.id = "end";
    sink.job = static_cast<int>(count);
    sink.modeDelay = 0;  // it waits for nothing else; the engine never moves a SINK
    return shop;
}

play::Score scoreOf(const pjs::Score& score) { return {score.hard, score.medium, score.soft}; }

// The plan as a JobShopSolution. The starts are added up from the delays, the engine's decisions: the dates
// on the allocations are brought up to date at the end of a solve, not at every new best.
val solutionOf(const Problem& problem, const pjs::ProjectJobSchedule& shop) {
    std::vector<int> starts(problem.operations.size());
    int ready = 0;
    for (std::size_t k = 0; k < starts.size(); ++k) {
        const Operation& operation = problem.operations[k];
        if (operation.first) ready = 0;
        starts[k] = ready + shop.delayOfValue(shop.allocations[k].modeDelay);
        ready = starts[k] + operation.duration;
    }
    val solution = val::object();
    solution.set("start", val::array(starts));
    return solution;
}

val solve(val problemInput, val optionsInput, val hooks) {
    return play::answer([&] {
        play::Solve run(optionsInput, hooks);
        const Problem problem = readProblem(problemInput);
        // A start places every operation, so the construction has nothing left to do.
        pjs::ProjectJobSchedule shop = buildShop(
                problem, run.hasStart() ? readDelays(run.start(), "options.start", problem) : Delays{});

        pjs::Solver::Config config;
        run.configure(config);
        // Half of the steps, not a tenth, place the whole plan again from a changed order of its operations
        // (the engine's SerialScheduleMove). Out of 2,400 solves of random shops, 3 to 6 jobs on 3 to 5
        // machines, 97.5 % were at the shortest plan after 20,000 steps, and 90.9 % with the engine's 0.2.
        // A step takes about twice as long; shops of 40 to 100 operations come out about the same in equal time.
        config.custom_move_probability = 1.0;
        // The plan being solved is the engine's working solution, and it is the new best while this runs.
        config.on_new_best = [&](std::int64_t, const pjs::Score& score) {
            run.best(scoreOf(score), solutionOf(problem, shop));
        };
        run.search([&] { pjs::Solver(config).solve(shop); });
        return run.finish([&] { return play::Answer{scoreOf(shop.score), solutionOf(problem, shop)}; });
    });
}

// The engine's own score of given starts: its full recompute. Nothing is solved.
val score(val problemInput, val solutionInput) {
    return play::answer([&] {
        const Problem problem = readProblem(problemInput);
        pjs::ProjectJobSchedule shop = buildShop(problem, readDelays(solutionInput, "solution", problem));
        return play::scored(scoreOf(pjs::ScoreCalculator::score(shop)));
    });
}

}  // namespace

EMSCRIPTEN_BINDINGS(play_jobshop) {
    emscripten::function("solve", &solve);
    emscripten::function("score", &score);
    emscripten::function("version", &play::version);
}
