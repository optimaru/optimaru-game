// The works module: one week of a works that makes its goods on a line, a colour at a time, and drives them out by
// truck, a region at a time, exactly as WorksProblem and WorksSolution in src/lib/engine/types.ts describe it.
//
// No use case of the engine stands behind it. The decisions, the constraints and the moves are this module's own,
// written against the engine's generic solver (optimaru 0.20.0, core/optimaru); they are in works.hpp, which says how
// the problem maps to the engine. This file is the way in and out: it reads and checks what comes from JavaScript,
// and writes the engine's answer back.
//
//   - Kind 'calendars': the engine decides the set of days of every colour and every region. Which way each order
//     takes follows from them and is not part of the answer. One calendar can be settled as a whole (fixedRuns,
//     fixedTrips), and single switches can be kept on (keptRuns, keptTrips) while the rest is decided.
//   - Kind 'orders': the engine decides the pair of days of every order, or that it is left out. The calendars of the
//     answer follow from the orders. Those of an answer that is given to the module are not looked at.
//
// Three score levels cross the boundary: hard counts the switches above a day's room and the minutes beyond the
// longest overtime, medium the orders that have no way, soft the cost. The engine itself compares two levels, so
// works.hpp folds medium below hard and levelsOf() takes them apart again.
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
#include <utility>
#include <vector>

#include "common.hpp"
#include "works.hpp"

namespace {

using emscripten::val;
using play::Reader;
using play::refuse;
using works::kLine;
using works::kRoad;

// Prices of a switch, of an order's pair of days, of an order left out, of a minute of overtime.
constexpr std::int64_t kMaxPrice = 1000000;
constexpr std::int64_t kMaxMinutes = 100000;
// Room on a day: any number says "as many as you like" when it is at least the number of rows.
constexpr std::int64_t kMaxRoom = 1000000;

// The most a week can cost: every order at its dearest, every switch on, every minute of the week overtime.
constexpr std::int64_t kSwitches = std::int64_t{works::kMaxDays} * works::kMaxRows;
constexpr std::int64_t kMinutesOfASide = (works::kMaxOrders + kSwitches) * kMaxMinutes;
static_assert(works::kMaxOrders * kMaxPrice + 2 * kSwitches * kMaxPrice + 2 * kMinutesOfASide * kMaxPrice <
                      play::kMaxExact,
              "a cost has to cross the boundary exactly");
static_assert((2 * kMinutesOfASide + 2 * kSwitches) * works::kOverUnit < play::kMaxExact,
              "and so has a broken rule");

// The names of the two sides' fields, as the messages use them.
constexpr const char* kFixedField[2] = {"fixedRuns", "fixedTrips"};
constexpr const char* kKeptField[2] = {"keptRuns", "keptTrips"};
constexpr const char* kRoomField[2] = {"runsPerDay", "tripsPerDay"};
constexpr const char* kCalendarField[2] = {"runs", "trips"};
constexpr const char* kRowMeaning[2] = {"one per colour", "one per region"};
constexpr const char* kCalendarMeaning[2] = {"colours x days", "regions x days"};

struct Input {
    bool plans = false;  // kind 'orders'
    works::Problem problem;
};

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

works::Time readTime(Reader& in, int side, const works::Problem& problem) {
    const bool line = side == kLine;
    works::Time time;
    time.perSwitch = in.integers(line ? "runMinutes" : "tripMinutes", 0, kMaxMinutes, problem.rows[side],
                                 kRowMeaning[side]);
    time.regular = in.integers(line ? "lineMinutes" : "truckMinutes", 0, kMaxMinutes, problem.days, "one per day");
    time.overtimeCost = in.integer(line ? "lineOvertimeCost" : "truckOvertimeCost", 0, kMaxPrice);
    time.overtimeMax = in.integer(line ? "lineOvertimeMax" : "truckOvertimeMax", 0, kMaxMinutes);
    return time;
}

works::Order readOrder(Reader& in, bool plans, const works::Problem& problem) {
    works::Order order;
    order.row[kLine] = static_cast<int>(in.integer("colour", 0, problem.rows[kLine] - 1));
    order.row[kRoad] = static_cast<int>(in.integer("region", 0, problem.rows[kRoad] - 1));
    order.cost = in.integers("cost", -1, kMaxPrice, std::int64_t{problem.days} * problem.days, "days x days");
    if (plans) {
        order.leftOutCost = in.integerOr("leftOutCost", 0, kMaxPrice, -1);
        if (problem.timed) {
            order.minutes[kLine] = in.integerOr("makeMinutes", 0, kMaxMinutes, 0);
            order.minutes[kRoad] = in.integerOr("dropMinutes", 0, kMaxMinutes, 0);
        }
    }
    in.done();
    bool possible = false;
    for (const std::int64_t cost : order.cost) possible = possible || cost >= 0;
    if (!possible) refuse(in.nameOf("cost") + " is -1 everywhere: an order needs at least one possible pair of days");
    return order;
}

// The switches of one side that the problem itself settles, in `field`. They keep the rules by themselves, or no answer
// could.
std::vector<int> readSettled(Reader& in, const char* field, int side, const works::Problem& problem) {
    std::vector<int> masks = readCalendar(in, field, side, problem);
    for (int day = 0; day < problem.days; ++day) {
        int used = 0;
        for (const int mask : masks) used += mask >> day & 1;
        const int room = problem.room[side][static_cast<std::size_t>(day)];
        if (used > room) {
            refuse(in.nameOf(field) + " has " + std::to_string(used) + " entries of 1 on day " + std::to_string(day) +
                   ", and " + at(in.nameOf(kRoomField[side]), static_cast<std::size_t>(day)) + " is " +
                   std::to_string(room) + ": what is settled must keep every rule");
        }
    }
    return masks;
}

Input readProblem(const val& source) {
    Reader in(source, "problem");
    Input input;
    const val kind = in.raw("kind");
    if (kind.strictlyEquals(val("orders"))) {
        input.plans = true;
    } else if (!kind.strictlyEquals(val("calendars"))) {
        refuse("problem.kind is " + play::describe(kind) + ": it must be \"calendars\" or \"orders\"");
    }
    works::Problem& problem = input.problem;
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
    if (input.plans && in.has("time")) {
        problem.timed = true;
        Reader time(in.raw("time"), "problem.time");
        for (int side = 0; side < 2; ++side) problem.time[side] = readTime(time, side, problem);
        time.done();
    }
    if (!input.plans) {
        if (in.has(kFixedField[kLine]) && in.has(kFixedField[kRoad])) {
            refuse("problem.fixedRuns and problem.fixedTrips are both given: one calendar has to be left to decide");
        }
        for (int side = 0; side < 2; ++side) {
            const bool isFixed = in.has(kFixedField[side]);
            if (isFixed) problem.fixed[side] = readSettled(in, kFixedField[side], side, problem);
            if (!in.has(kKeptField[side])) continue;
            if (isFixed) {
                refuse(in.nameOf(kFixedField[side]) + " and " + in.nameOf(kKeptField[side]) +
                       " are both given: a calendar that is fixed has nothing left to keep");
            }
            const std::vector<int> kept = readSettled(in, kKeptField[side], side, problem);
            std::copy(kept.begin(), kept.end(), problem.kept[side].begin());
        }
    }
    in.done();
    problem.orders.reserve(orders.size());
    for (Reader& order : orders) problem.orders.push_back(readOrder(order, input.plans, problem));
    return input;
}

// ---------------------------------------------------------------------------------------------------------
// The two kinds of solution: how each is read and written. `name` is "solution" or "options.start".

val calendarOf(const std::vector<int>& masks, int days) {
    std::vector<int> entries;
    entries.reserve(masks.size() * static_cast<std::size_t>(days));
    for (const int mask : masks) {
        for (int day = 0; day < days; ++day) entries.push_back(mask >> day & 1);
    }
    return val::array(entries);
}

struct CalendarKind {
    using State = works::CalendarState;

    static works::Calendars first(const works::Problem& problem) { return works::firstCalendars(problem); }

    static works::Calendars read(const val& input, const std::string& name, const works::Problem& problem) {
        Reader in(input, name);
        works::Calendars week = works::firstCalendars(problem);
        week.mask.clear();
        for (int side = 0; side < 2; ++side) {
            const std::vector<int> masks = readCalendar(in, kCalendarField[side], side, problem);
            if (!problem.fixed[side].empty() && masks != problem.fixed[side]) {
                refuse(in.nameOf(kCalendarField[side]) + " is not problem." + kFixedField[side] +
                       ", which settles these days");
            }
            for (std::size_t row = 0; row < masks.size(); ++row) {
                const int gone = problem.kept[side][row] & ~masks[row];
                if (gone == 0) continue;
                const std::size_t entry = row * static_cast<std::size_t>(problem.days) +
                                          static_cast<std::size_t>(works::firstDay(gone));
                refuse(at(in.nameOf(kCalendarField[side]), entry) + " is 0, and " +
                       at(std::string("problem.") + kKeptField[side], entry) + " is 1: what is kept stays on");
            }
            week.mask.insert(week.mask.end(), masks.begin(), masks.end());
        }
        in.integers("make", 0, 0, 0, "it is empty with kind \"calendars\"");
        in.integers("ship", 0, 0, 0, "it is empty with kind \"calendars\"");
        in.done();
        return week;
    }

    static val write(const works::Problem& problem, const works::Calendars& week) {
        works::PerSide<std::vector<int>> masks;
        for (int entity = 0; entity < static_cast<int>(week.mask.size()); ++entity) {
            masks[entity < problem.rows[kLine] ? kLine : kRoad].push_back(works::daysOf(problem, week, entity));
        }
        val solution = val::object();
        solution.set("runs", calendarOf(masks[kLine], problem.days));
        solution.set("trips", calendarOf(masks[kRoad], problem.days));
        solution.set("make", val::array());
        solution.set("ship", val::array());
        return solution;
    }
};

struct PlanKind {
    using State = works::PlanState;

    static works::Plan first(const works::Problem& problem) { return works::firstPlan(problem); }

    static works::Plan read(const val& input, const std::string& name, const works::Problem& problem) {
        Reader in(input, name);
        const auto count = static_cast<std::int64_t>(problem.orders.size());
        // The calendars follow from the orders: only their form is looked at.
        for (int side = 0; side < 2; ++side) readCalendar(in, kCalendarField[side], side, problem);
        const std::vector<std::int64_t> make = in.integers("make", -1, problem.days - 1, count, "one per order");
        const std::vector<std::int64_t> ship = in.integers("ship", -1, problem.days - 1, count, "one per order");
        in.done();
        works::Plan plan;
        plan.slots = problem.days * problem.days + 1;
        for (std::size_t i = 0; i < problem.orders.size(); ++i) {
            const auto pair = [&] {
                return at(in.nameOf("make"), i) + " is " + std::to_string(make[i]) + " and " + at(in.nameOf("ship"), i) +
                       " is " + std::to_string(ship[i]);
            };
            if (make[i] < 0 && ship[i] < 0) {
                plan.slot.push_back(plan.slots - 1);
                continue;
            }
            if (make[i] < 0 || ship[i] < 0) refuse(pair() + ": both are -1 for an order that is left out, or none is");
            const int slot = static_cast<int>(make[i]) * problem.days + static_cast<int>(ship[i]);
            if (problem.orders[i].cost[static_cast<std::size_t>(slot)] < 0) {
                refuse(pair() + ", and " + at(at("problem.orders", i) + ".cost", static_cast<std::size_t>(slot)) +
                       " says that this pair of days is not possible");
            }
            plan.slot.push_back(slot);
        }
        return plan;
    }

    static val write(const works::Problem& problem, const works::Plan& plan) {
        const works::PlanState state(problem);
        works::PerSide<std::vector<int>> masks;
        for (int side = 0; side < 2; ++side) masks[side].assign(static_cast<std::size_t>(problem.rows[side]), 0);
        std::vector<int> make;
        std::vector<int> ship;
        for (std::size_t i = 0; i < problem.orders.size(); ++i) {
            const works::Order& order = problem.orders[i];
            const bool served = state.serves(order, plan.slot[i]);
            make.push_back(served ? plan.slot[i] / problem.days : -1);
            ship.push_back(served ? plan.slot[i] % problem.days : -1);
            if (!served) continue;
            masks[kLine][static_cast<std::size_t>(order.row[kLine])] |= 1 << make.back();
            masks[kRoad][static_cast<std::size_t>(order.row[kRoad])] |= 1 << ship.back();
        }
        val solution = val::object();
        solution.set("runs", calendarOf(masks[kLine], problem.days));
        solution.set("trips", calendarOf(masks[kRoad], problem.days));
        solution.set("make", val::array(make));
        solution.set("ship", val::array(ship));
        return solution;
    }
};

play::Score scoreOf(const optimaru::Score& score) {
    const works::LevelScore levels = works::levelsOf(score);
    return {levels.hard, levels.medium, levels.soft};
}

// ---------------------------------------------------------------------------------------------------------

template <typename Kind>
val solveAs(play::Solve& run, const works::Problem& problem) {
    auto best = run.hasStart() ? Kind::read(run.start(), "options.start", problem) : Kind::first(problem);
    works::Config config;
    run.configure(config);
    optimaru::Score score;
    run.search([&] {
        score = works::search<typename Kind::State>(problem, best, config, [&](const auto& found, const auto& week) {
            run.best(scoreOf(found), Kind::write(problem, week));
        });
    });
    return run.finish([&] { return play::Answer{scoreOf(score), Kind::write(problem, best)}; });
}

val solve(val problemInput, val optionsInput, val hooks) {
    return play::answer([&] {
        play::Solve run(optionsInput, hooks);
        const Input input = readProblem(problemInput);
        return input.plans ? solveAs<PlanKind>(run, input.problem) : solveAs<CalendarKind>(run, input.problem);
    });
}

template <typename Kind>
val scoreAs(const val& solution, const works::Problem& problem) {
    return play::scored(scoreOf(works::scoreOf<typename Kind::State>(problem, Kind::read(solution, "solution", problem))));
}

// The engine's own score of a given week, by the same constraints. Nothing is solved.
val score(val problemInput, val solutionInput) {
    return play::answer([&] {
        const Input input = readProblem(problemInput);
        return input.plans ? scoreAs<PlanKind>(solutionInput, input.problem)
                           : scoreAs<CalendarKind>(solutionInput, input.problem);
    });
}

}  // namespace

EMSCRIPTEN_BINDINGS(play_works) {
    emscripten::function("solve", &solve);
    emscripten::function("score", &score);
    emscripten::function("version", &play::version);
}
