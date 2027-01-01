// The works module: one week of a works that makes its goods on a line, a colour at a time, and drives them out by
// truck, a region at a time, exactly as WorksProblem and WorksSolution in src/lib/engine/types.ts describe it.
//
// No use case of the engine stands behind it. The decisions, the constraints and the move are this module's own,
// written against the engine's generic solver (optimaru 0.20.0, core/optimaru); they are in works.hpp, which says how
// the problem maps to the engine. This file is the way in and out: it reads and checks what comes from JavaScript,
// and writes the engine's answer back. The engine decides the set of days of every colour and every region; which way
// each order takes follows from them and is not part of the answer. Single switches can be kept on (keptRuns,
// keptTrips) while the rest is decided.
//
// Three score levels cross the boundary: hard counts the switches above a day's room, medium the orders that have no
// way, soft the cost. The engine itself compares two levels, so works.hpp folds medium below hard and levelsOf() takes
// them apart again.
//
// A solve searches in several rounds, one after the other, each with its share of the budget (works.hpp, search());
// the steps of a result are those of all rounds together. The first best of a solve is its start: the caller's, or a
// plain week in which every colour runs once and every region gets one truck. A time limit of 0 answers with it.
//
// works.json has to name a source of the engine, and this module needs none, as the generic solver is all headers. The
// one it names is a small file that nothing here calls, so the linker leaves it out.
#include <algorithm>
#include <cstdint>
#include <string>
#include <vector>

#include "common.hpp"
#include "works.hpp"

namespace {

using emscripten::val;
using play::Reader;
using play::refuse;
using works::kLine;
using works::kRoad;

// Prices of a switch and of an order's pair of days.
constexpr std::int64_t kMaxPrice = 1000000;
// Room on a day: any number says "as many as you like" when it is at least the number of rows.
constexpr std::int64_t kMaxRoom = 1000000;

// The most a week can cost: every order at its dearest and every switch on.
static_assert((works::kMaxOrders + 2 * works::kMaxDays * works::kMaxRows) * kMaxPrice < play::kMaxExact,
              "a cost has to cross the boundary exactly");

// The names of the two sides' fields, as the messages use them.
constexpr const char* kKeptField[2] = {"keptRuns", "keptTrips"};
constexpr const char* kRoomField[2] = {"runsPerDay", "tripsPerDay"};
constexpr const char* kCalendarField[2] = {"runs", "trips"};
constexpr const char* kRowMeaning[2] = {"one per colour", "one per region"};
constexpr const char* kCalendarMeaning[2] = {"colours x days", "regions x days"};

std::string at(const std::string& name, std::size_t index) { return name + "[" + std::to_string(index) + "]"; }

std::vector<int> toInts(const std::vector<std::int64_t>& numbers) {
    return std::vector<int>(numbers.begin(), numbers.end());
}

// A calendar as a set of days per row.
std::vector<int> readCalendar(Reader& in, const char* field, int side, const works::Problem& problem) {
    const int days = problem.days;
    const std::vector<std::int64_t> entries =
            in.integers(field, 0, 1, std::int64_t{problem.rows[side]} * days, kCalendarMeaning[side]);
    std::vector<int> masks(static_cast<std::size_t>(problem.rows[side]), 0);
    for (std::size_t i = 0; i < entries.size(); ++i) {
        if (entries[i] == 1) masks[i / static_cast<std::size_t>(days)] |= 1 << (i % static_cast<std::size_t>(days));
    }
    return masks;
}

works::Order readOrder(Reader& in, const works::Problem& problem) {
    works::Order order;
    order.row[kLine] = static_cast<int>(in.integer("colour", 0, problem.rows[kLine] - 1));
    order.row[kRoad] = static_cast<int>(in.integer("region", 0, problem.rows[kRoad] - 1));
    order.cost = in.integers("cost", -1, kMaxPrice, std::int64_t{problem.days} * problem.days, "days x days");
    in.done();
    bool possible = false;
    for (const std::int64_t cost : order.cost) possible = possible || cost >= 0;
    if (!possible) refuse(in.nameOf("cost") + " is -1 everywhere: an order needs at least one possible pair of days");
    return order;
}

// The switches of one side that are kept on. They keep the rules by themselves, or no answer could.
std::vector<int> readKept(Reader& in, int side, const works::Problem& problem) {
    const char* const field = kKeptField[side];
    std::vector<int> masks = readCalendar(in, field, side, problem);
    for (int day = 0; day < problem.days; ++day) {
        int used = 0;
        for (const int mask : masks) used += mask >> day & 1;
        const int room = problem.room[side][static_cast<std::size_t>(day)];
        if (used > room) {
            refuse(in.nameOf(field) + " has " + std::to_string(used) + " entries of 1 on day " + std::to_string(day) +
                   ", and " + at(in.nameOf(kRoomField[side]), static_cast<std::size_t>(day)) + " is " +
                   std::to_string(room) + ": what is kept must keep every rule");
        }
    }
    return masks;
}

works::Problem readProblem(const val& source) {
    Reader in(source, "problem");
    works::Problem problem;
    problem.days = static_cast<int>(in.integer("days", 1, works::kMaxDays));
    problem.rows[kLine] = static_cast<int>(in.integer("colours", 1, works::kMaxRows));
    problem.rows[kRoad] = static_cast<int>(in.integer("regions", 1, works::kMaxRows));
    problem.price[kLine] = in.integers("runCost", 0, kMaxPrice, problem.rows[kLine], kRowMeaning[kLine]);
    problem.price[kRoad] = in.integers("tripCost", 0, kMaxPrice, problem.rows[kRoad], kRowMeaning[kRoad]);
    for (int side = 0; side < 2; ++side) {
        problem.room[side] = toInts(in.integers(kRoomField[side], 0, kMaxRoom, problem.days, "one per day"));
    }
    std::vector<Reader> orders = in.objects("orders");
    if (orders.empty() || orders.size() > static_cast<std::size_t>(works::kMaxOrders)) {
        refuse("problem.orders has " + std::to_string(orders.size()) + " entries: there must be 1 to " +
               std::to_string(works::kMaxOrders) + " orders");
    }
    for (int side = 0; side < 2; ++side) {
        if (!in.has(kKeptField[side])) continue;
        const std::vector<int> kept = readKept(in, side, problem);
        std::copy(kept.begin(), kept.end(), problem.kept[side].begin());
    }
    in.done();
    problem.orders.reserve(orders.size());
    for (Reader& order : orders) problem.orders.push_back(readOrder(order, problem));
    return problem;
}

// ---------------------------------------------------------------------------------------------------------
// How a week is read and written. `name` is "solution" or "options.start".

works::Calendars readWeek(const val& input, const std::string& name, const works::Problem& problem) {
    Reader in(input, name);
    works::Calendars week;
    week.sets = 1 << problem.days;
    for (int side = 0; side < 2; ++side) {
        const std::vector<int> masks = readCalendar(in, kCalendarField[side], side, problem);
        for (std::size_t row = 0; row < masks.size(); ++row) {
            const int gone = problem.kept[side][row] & ~masks[row];
            if (gone == 0) continue;
            const std::size_t entry =
                    row * static_cast<std::size_t>(problem.days) + static_cast<std::size_t>(works::firstDay(gone));
            refuse(at(in.nameOf(kCalendarField[side]), entry) + " is 0, and " +
                   at(std::string("problem.") + kKeptField[side], entry) + " is 1: what is kept stays on");
        }
        week.mask.insert(week.mask.end(), masks.begin(), masks.end());
    }
    in.done();
    return week;
}

val writeWeek(const works::Problem& problem, const works::Calendars& week) {
    works::PerSide<std::vector<int>> entries;
    for (int entity = 0; entity < static_cast<int>(week.mask.size()); ++entity) {
        const int mask = works::daysOf(problem, week, entity);
        std::vector<int>& calendar = entries[entity < problem.rows[kLine] ? kLine : kRoad];
        for (int day = 0; day < problem.days; ++day) calendar.push_back(mask >> day & 1);
    }
    val solution = val::object();
    for (int side = 0; side < 2; ++side) solution.set(kCalendarField[side], val::array(entries[side]));
    return solution;
}

play::Score scoreOf(const optimaru::Score& score) {
    const works::LevelScore levels = works::levelsOf(score);
    return {levels.hard, levels.medium, levels.soft};
}

// ---------------------------------------------------------------------------------------------------------

val solve(val problemInput, val optionsInput, val hooks) {
    return play::answer([&] {
        play::Solve run(optionsInput, hooks);
        const works::Problem problem = readProblem(problemInput);
        works::Calendars best =
                run.hasStart() ? readWeek(run.start(), "options.start", problem) : works::firstCalendars(problem);
        works::Config config;
        run.configure(config);
        optimaru::Score score;
        run.search([&] {
            score = works::search(problem, best, config, [&](const auto& found, const auto& week) {
                run.best(scoreOf(found), writeWeek(problem, week));
            });
        });
        return run.finish([&] { return play::Answer{scoreOf(score), writeWeek(problem, best)}; });
    });
}

// The engine's own score of a given week, by the same constraints. Nothing is solved.
val score(val problemInput, val solutionInput) {
    return play::answer([&] {
        const works::Problem problem = readProblem(problemInput);
        return play::scored(scoreOf(works::scoreOf(problem, readWeek(solutionInput, "solution", problem))));
    });
}

}  // namespace

EMSCRIPTEN_BINDINGS(play_works) {
    emscripten::function("solve", &solve);
    emscripten::function("score", &score);
    emscripten::function("version", &play::version);
}
