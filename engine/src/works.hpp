// The model behind the works module (works.cpp): one week of a works that makes its goods on a line, a colour at a
// time, and drives them out by truck, a region at a time. WorksProblem in the site's types says what is asked;
// this file says it to the engine's generic solver (optimaru 0.20.0, core/optimaru): the decisions, the constraints
// and the move. Plain C++, nothing of JavaScript: it can be compiled and measured natively as it is.
//
// Two sides that look alike. The LINE has a row per colour and its switches are runs; the ROAD has a row per region
// and its switches are trips. A switch is a row on a day. An order needs a run of its colour and a trip to its
// region, and brings its own price for every pair of days.
//
// The engine has one entity per row, whose value is the set of days the row is switched on, as a bit mask. The
// orders are no decisions: each takes its cheapest pair, looked up in a table per colour and region. One change moves
// every order of a row at once. That is exact because no order gets into another's way.
//
// A CalendarState keeps the totals current under single changes, one context hands them to the constraints and prices
// moves before they are made, and the search is simulated annealing, in several rounds (search()).
#ifndef PLAY_WORKS_HPP
#define PLAY_WORKS_HPP

#include <algorithm>
#include <array>
#include <chrono>
#include <cstdint>
#include <memory>
#include <random>
#include <vector>

#include "optimaru/move/custom/batch_move.hpp"
#include "optimaru/score/calculation/decomposed_objective.hpp"
#include "optimaru/solver.hpp"
#include "optimaru/solver_config.hpp"
#include "optimaru/utils/random.hpp"

namespace works {

constexpr int kMaxDays = 7;
constexpr int kMaxRows = 8;
constexpr int kMaxOrders = 200;

constexpr int kLine = 0;
constexpr int kRoad = 1;

template <typename T>
using PerSide = std::array<T, 2>;

struct Order {
    // row[kLine] is its colour, row[kRoad] its region.
    PerSide<int> row{};
    // cost[make * days + ship], -1 where the pair is not possible.
    std::vector<std::int64_t> cost;
};

struct Problem {
    int days = 0;
    PerSide<int> rows{};
    PerSide<std::vector<std::int64_t>> price;  // per row: what a switch costs
    PerSide<std::vector<int>> room;            // per day: how many switches there may be
    std::vector<Order> orders;
    // Per row the days that are on and stay on, whatever the engine decides about the others.
    PerSide<std::array<int, kMaxRows>> kept{};
};

// ---------------------------------------------------------------------------------------------------------
// The totals and the score

struct Totals {
    std::int64_t over = 0;     // switches above a day's room
    std::int64_t missing = 0;  // orders without a way
    std::int64_t runs = 0;
    std::int64_t trips = 0;
    std::int64_t orders = 0;  // the orders' own prices
};

// The engine compares two levels, hard and soft. The site's medium level, `missing`, is folded below the hard one:
// engine hard = -(over * kOverUnit + missing). There are never as many as kOverUnit orders.
constexpr std::int64_t kOverUnit = 1000;
static_assert(kMaxOrders < kOverUnit);

struct LevelScore {
    std::int64_t hard = 0;
    std::int64_t medium = 0;
    std::int64_t soft = 0;
};

inline LevelScore levelsOf(const optimaru::Score& score) {
    const std::int64_t penalty = -score.hard;
    // The soft level is a double that holds a sum of the problem's integers: nothing is lost here.
    return {-(penalty / kOverUnit), -(penalty % kOverUnit), static_cast<std::int64_t>(score.soft)};
}

inline int daysIn(int mask) { return __builtin_popcount(static_cast<unsigned>(mask)); }
inline int firstDay(int mask) { return __builtin_ctz(static_cast<unsigned>(mask)); }
inline int without(int mask, int day) { return mask & ~(1 << day); }

// The n-th day of a set, counted from 0.
inline int nthDay(int mask, int n) {
    while (n-- > 0) mask &= mask - 1;
    return firstDay(mask);
}

// ---------------------------------------------------------------------------------------------------------
// Calendars

// A value of the engine is a row's set of days less, perhaps, the days that are kept: those are on in any case, so
// both spellings are the same week. daysOf() says which days a row is on.
struct Calendars {
    std::vector<int> mask;  // per row, the line's first; -1 while the engine takes a row apart
    int sets = 0;           // 2^days
};

inline int keptOf(const Problem& problem, int entity) {
    const int lines = problem.rows[kLine];
    return entity < lines ? problem.kept[kLine][entity] : problem.kept[kRoad][entity - lines];
}

inline int daysOf(const Problem& problem, const Calendars& week, int entity) {
    return std::max(0, week.mask[static_cast<std::size_t>(entity)]) | keptOf(problem, entity);
}

// The totals of two calendars, kept current while rows change.
class CalendarState {
public:
    explicit CalendarState(const Problem& problem)
        : problem_(problem),
          sets_(1 << problem.days),
          pairs_(static_cast<std::size_t>(problem.rows[kLine] * problem.rows[kRoad])) {
        for (const Order& order : problem.orders) addToPair(order);
        for (int line = 0; line < problem.rows[kLine]; ++line) {
            for (int road = 0; road < problem.rows[kRoad]; ++road) {
                if (pairAt(line, road).cost.empty()) continue;
                partners_[kLine][line].push_back(road);
                partners_[kRoad][road].push_back(line);
            }
        }
        clear();
    }

    Totals now;

    void clear() {
        now = Totals{};
        for (int side = 0; side < 2; ++side) {
            mask_[side].fill(0);
            used_[side].fill(0);
        }
        now.missing = static_cast<std::int64_t>(problem_.orders.size());
    }

    // A row gets the set of days `to`; -1 is no set at all, which counts as an empty one.
    void change(int entity, int to) {
        const int side = entity < problem_.rows[kLine] ? kLine : kRoad;
        const int row = side == kLine ? entity : entity - problem_.rows[kLine];
        const int next = std::max(0, to) | problem_.kept[side][row];
        const int before = mask_[side][row];
        if (next == before) return;
        std::int64_t& price = side == kLine ? now.runs : now.trips;
        price += problem_.price[side][row] * (daysIn(next) - daysIn(before));
        for (int changed = before ^ next; changed != 0; changed &= changed - 1) {
            const int day = firstDay(changed);
            int& used = used_[side][day];
            const int room = problem_.room[side][day];
            now.over -= std::max(0, used - room);
            used += (next >> day & 1) != 0 ? 1 : -1;
            now.over += std::max(0, used - room);
        }
        for (const int other : partners_[side][row]) {
            const int theirs = mask_[1 - side][other];
            const Pair& pair = side == kLine ? pairAt(row, other) : pairAt(other, row);
            const std::size_t then = side == kLine ? at(before, theirs) : at(theirs, before);
            const std::size_t soon = side == kLine ? at(next, theirs) : at(theirs, next);
            now.orders += pair.cost[soon] - pair.cost[then];
            now.missing += pair.missing[soon] - pair.missing[then];
        }
        mask_[side][row] = next;
    }

private:
    // What the orders between a colour and a region cost, and how many of them have no way, for all sets of days
    // the colour runs (x) and all sets of days the region gets a truck (y): entry x * sets + y.
    struct Pair {
        std::vector<std::int64_t> cost;
        std::vector<std::int32_t> missing;
    };

    std::size_t at(int runs, int trips) const { return static_cast<std::size_t>(runs * sets_ + trips); }
    Pair& pairAt(int line, int road) {
        return pairs_[static_cast<std::size_t>(line * problem_.rows[kRoad] + road)];
    }

    void addToPair(const Order& order) {
        Pair& pair = pairAt(order.row[kLine], order.row[kRoad]);
        if (pair.cost.empty()) {
            pair.cost.assign(at(sets_, 0), 0);
            pair.missing.assign(at(sets_, 0), 0);
        }
        constexpr std::int64_t kNone = std::int64_t{1} << 40;
        const int days = problem_.days;
        // cheapest[x][ship]: made on the best day of x and driven out on that day. A set is its first day and a
        // smaller set, so every entry is one comparison.
        std::vector<std::array<std::int64_t, kMaxDays>> cheapest(static_cast<std::size_t>(sets_));
        cheapest[0].fill(kNone);
        for (int x = 1; x < sets_; ++x) {
            const int make = firstDay(x);
            for (int ship = 0; ship < days; ++ship) {
                const std::int64_t cost = order.cost[static_cast<std::size_t>(make * days + ship)];
                cheapest[x][ship] = std::min(cheapest[without(x, make)][ship], cost < 0 ? kNone : cost);
            }
        }
        std::vector<std::int64_t> best(static_cast<std::size_t>(sets_));
        for (int x = 0; x < sets_; ++x) {
            best[0] = kNone;
            for (int y = 0; y < sets_; ++y) {
                if (y != 0) {
                    const int ship = firstDay(y);
                    best[y] = std::min(best[without(y, ship)], cheapest[x][ship]);
                }
                if (best[y] == kNone) {
                    ++pair.missing[at(x, y)];
                } else {
                    pair.cost[at(x, y)] += best[y];
                }
            }
        }
    }

    const Problem& problem_;
    int sets_;
    std::vector<Pair> pairs_;
    PerSide<std::array<std::vector<int>, kMaxRows>> partners_;  // rows of the other side it shares orders with
    PerSide<std::array<int, kMaxRows>> mask_{};
    PerSide<std::array<int, kMaxDays>> used_{};
};

}  // namespace works

// ---------------------------------------------------------------------------------------------------------
// How the engine reads and writes the calendars

template <>
struct optimaru::SolutionTraits<works::Calendars> {
    static constexpr optimaru::Shape shape = optimaru::Shape::Assignment;
    static int entity_count(const works::Calendars& week) { return static_cast<int>(week.mask.size()); }
    static int value_count(const works::Calendars& week) { return week.sets; }
    static int value_of(const works::Calendars& week, int row) { return week.mask[static_cast<std::size_t>(row)]; }
    static void assign(works::Calendars& week, int row, int set) { week.mask[static_cast<std::size_t>(row)] = set; }
};

namespace works {

// ---------------------------------------------------------------------------------------------------------
// The constraints. They share one context: it hears every change once, and it works out what a move would come to
// by making it in the CalendarState and taking it back.

class Context final : public optimaru::SharedConstraintContext {
public:
    using Traits = optimaru::SolutionTraits<Calendars>;

    explicit Context(CalendarState& state) : state_(state) {}

    Totals previewed;

    // Every constraint asks for it at a reset; the first one gets it done.
    void rebuild(const Calendars& week) {
        if (builtFor_ == generation) return;
        builtFor_ = generation;
        state_.clear();
        for (int entity = 0; entity < Traits::entity_count(week); ++entity) {
            state_.change(entity, Traits::value_of(week, entity));
        }
    }

    bool hears_member_changes() const override { return true; }
    void on_member_changed(int value, int entity, bool joined) override {
        state_.change(entity, joined ? value : -1);
    }

    void preview_moves(const optimaru::EntityMove* moves, int count) override {
        for (int i = 0; i < count; ++i) state_.change(moves[i].entity, moves[i].to_unit);
        previewed = state_.now;
        for (int i = count - 1; i >= 0; --i) state_.change(moves[i].entity, moves[i].from_unit);
    }

private:
    CalendarState& state_;
    std::uint64_t builtFor_ = 0;
};

// One of the totals as a constraint.
class TotalCost final : public optimaru::GlobalConstraint<Calendars> {
public:
    using Base = optimaru::GlobalConstraint<Calendars>;

    TotalCost(const char* name, optimaru::Level level, std::int64_t weight, CalendarState& state,
              std::int64_t Totals::*total)
        : Base(name, static_cast<double>(weight), level), state_(state), total_(total) {}

    void reset(const Calendars& week, const std::vector<std::vector<int>>&) override { context_->rebuild(week); }
    // The context hears the changes.
    void on_unit_changed(const Calendars&, int, const std::vector<int>&) override {}
    bool notified_through_context() const override { return true; }
    double cost() const override { return static_cast<double>(state_.now.*total_); }

    bool supports_change_preview() const override { return true; }
    double change_preview_cost(const Calendars&, int entity, int from, int to) const override {
        const optimaru::EntityMove move{entity, from, to};
        return batch_preview_cost({}, &move, 1);
    }
    bool supports_batch_preview() const override { return true; }
    double batch_preview_cost(const Calendars&, const optimaru::EntityMove* moves, int count) const override {
        context_->preview_moves(moves, count);
        return static_cast<double>(context_->previewed.*total_);
    }
    Base::RawSource raw_source() const override {
        return {&(state_.now.*total_), 1, &(context_->previewed.*total_)};
    }

    const char* shared_context_key() const override { return "works"; }
    std::unique_ptr<optimaru::SharedConstraintContext> create_shared_context() const override {
        return std::make_unique<Context>(state_);
    }
    void bind_shared_context(optimaru::SharedConstraintContext& context) override {
        context_ = &static_cast<Context&>(context);
    }

private:
    CalendarState& state_;
    std::int64_t Totals::*total_;
    Context* context_ = nullptr;
};

inline void addConstraints(optimaru::DecomposedObjective<Calendars>& objective, CalendarState& state) {
    using optimaru::Level;
    const auto add = [&](const char* name, Level level, std::int64_t weight, std::int64_t Totals::*total) {
        objective.add(std::make_unique<TotalCost>(name, level, weight, state, total));
    };
    add("roomOnADay", Level::Hard, kOverUnit, &Totals::over);
    add("everyOrderServed", Level::Hard, 1, &Totals::missing);
    add("runCost", Level::Soft, 1, &Totals::runs);
    add("tripCost", Level::Soft, 1, &Totals::trips);
    add("orderCost", Level::Soft, 1, &Totals::orders);
}

// ---------------------------------------------------------------------------------------------------------
// The module's own move, beside the engine's change (one entity) and swap (two)

// Another set of days for a row: one switch turned over, or one moved to another day. `free` are the days there is
// something to decide about, at least one.
inline int changedDays(int mask, int free, std::mt19937_64& rng) {
    const int day = nthDay(free, optimaru::random_index(rng, daysIn(free)));
    const int flipped = mask ^ (1 << day);
    const int loose = mask & free;
    if (loose == 0 || optimaru::random_bool(rng, 0.5)) return flipped;
    // `day` goes on, and one of the days that were on goes off: a move, or two runs made one.
    return without(mask | 1 << day, nthDay(loose, optimaru::random_index(rng, daysIn(loose))));
}

class SwitchMove final : public optimaru::BatchMove<Calendars> {
public:
    explicit SwitchMove(const Problem& problem) : problem_(problem) {}

    const char* name() const override { return "switch"; }

    bool propose(const Calendars& week, std::mt19937_64& rng, std::vector<optimaru::EntityChange>& changes) override {
        const int row = optimaru::random_index(rng, static_cast<int>(week.mask.size()));
        const int free = ((1 << problem_.days) - 1) & ~keptOf(problem_, row);
        if (free == 0) return false;
        const int before = daysOf(problem_, week, row);
        const int next = changedDays(before, free, rng);
        if (next == before) return false;
        changes.push_back({row, next});
        return true;
    }

private:
    const Problem& problem_;
};

// ---------------------------------------------------------------------------------------------------------
// The start: a week in which every order has a way, if the days allow one. Every colour runs once, from the first
// day on, and every region gets one truck, from the last day back, as many a day as there is room for. A row that
// keeps a day begins with what it keeps. A search cannot start from an empty week: a run alone costs its price and
// serves nobody until there is a truck, and the other way round, so no single step out of it is an improvement.

inline std::vector<int> firstRows(const Problem& problem, int side) {
    const int step = side == kLine ? 1 : -1;
    int day = side == kLine ? 0 : problem.days - 1;
    std::array<int, kMaxDays> used{};
    for (const int kept : problem.kept[side]) {
        for (int on = kept; on != 0; on &= on - 1) ++used[firstDay(on)];
    }
    std::vector<int> masks;
    for (int row = 0; row < problem.rows[side]; ++row) {
        if (problem.kept[side][row] != 0) {
            masks.push_back(problem.kept[side][row]);
            continue;
        }
        while (day + step >= 0 && day + step < problem.days &&
               used[day] >= problem.room[side][static_cast<std::size_t>(day)]) {
            day += step;
        }
        ++used[day];
        masks.push_back(1 << day);
    }
    return masks;
}

inline Calendars firstCalendars(const Problem& problem) {
    Calendars week;
    week.sets = 1 << problem.days;
    for (int side = 0; side < 2; ++side) {
        const std::vector<int> masks = firstRows(problem, side);
        week.mask.insert(week.mask.end(), masks.begin(), masks.end());
    }
    return week;
}

// ---------------------------------------------------------------------------------------------------------
// The search

struct Config : optimaru::SolverConfigBase<optimaru::Score>, optimaru::AcceptanceConfig {};

// Simulated annealing in rounds. Every round starts from the same week with its own random numbers and cools down
// over its share of the budget; the best week of all rounds is the answer. Measured on 300 boards of the game's daily
// size with 100,000 steps: one round missed the proven best week on 10 of them, ten rounds on 1 (and on none at the
// temperature below).
//
// How many rounds a budget is split into: as many as each round then has thousands of steps. A larger budget thus
// buys more rounds and longer ones. A budget in time does not say how many steps it is worth.
constexpr int kMaxRounds = 64;
constexpr int kRoundsOnTheClock = 12;

inline int roundsFor(std::int64_t steps) {
    int rounds = 1;
    while (rounds < kMaxRounds && (rounds + 1) * std::int64_t{rounds + 1} * 1000 <= steps) ++rounds;
    return rounds;
}

// The temperature a round starts at, in the cost of a switch: at half that price the search still pays now and then
// for a run or a trip that brings nothing at once. The mean price of the switches that cost something.
inline double startTemperature(const Problem& problem) {
    double sum = 0;
    int priced = 0;
    for (const std::vector<std::int64_t>& prices : problem.price) {
        for (const std::int64_t price : prices) {
            if (price == 0) continue;
            sum += static_cast<double>(price);
            ++priced;
        }
    }
    return priced == 0 ? 1.0 : std::max(1.0, 0.55 * sum / priced);
}

// Improves `best` within the limits of `limits` (seed, step limit, time limit and its start).
// `report(score, week)` is called for the start and for every week that is better than all before it.
template <typename Report>
optimaru::Score search(const Problem& problem, Calendars& best, const Config& limits, Report&& report) {
    using Clock = std::chrono::steady_clock;
    CalendarState state(problem);
    optimaru::DecomposedObjective<Calendars> objective;
    addConstraints(objective, state);

    const Calendars start = best;
    optimaru::Score bestScore;
    bool any = false;
    int rounds = limits.step_limit > 0 ? roundsFor(limits.step_limit) : kRoundsOnTheClock;
    if (limits.time_limit.count() == 0) rounds = 1;  // the start as it is
    const Clock::time_point end = optimaru::solve_started_at(limits) + limits.time_limit;
    for (int round = 0; round < rounds; ++round) {
        Calendars week = start;
        Config config = limits;
        // No two rounds of any two seeds draw the same numbers.
        config.seed = limits.seed * kMaxRounds + static_cast<std::uint64_t>(round);
        if (limits.step_limit > 0) {
            config.step_limit = limits.step_limit * (round + 1) / rounds - limits.step_limit * round / rounds;
        } else if (rounds > 1) {
            const auto left = std::chrono::duration_cast<std::chrono::milliseconds>(end - Clock::now());
            if (round > 0 && left.count() < 1) break;
            config.started_at = Clock::now();
            config.time_limit = std::max(std::chrono::milliseconds(1), left / (rounds - round));
        }
        config.rule = optimaru::AcceptanceRule::SimulatedAnnealing;
        // Hard 0: a week that breaks a rule more is never taken.
        config.start_temperature = optimaru::Score{0, startTemperature(problem)};
        config.on_new_best = [&](std::int64_t, const optimaru::Score& score) {
            if (any && !(score > bestScore)) return;
            any = true;
            bestScore = score;
            best = week;
            report(score, best);
        };
        optimaru::Solver<Calendars> solver(optimaru::settings_from(config));
        solver.add_move_operator(std::make_unique<SwitchMove>(problem));
        solver.solve(week, objective);
    }
    return bestScore;
}

// The score of a week as it stands.
inline optimaru::Score scoreOf(const Problem& problem, Calendars week) {
    CalendarState state(problem);
    optimaru::DecomposedObjective<Calendars> objective;
    addConstraints(objective, state);
    objective.rebuild(week);
    return objective.score();
}

}  // namespace works

#endif  // PLAY_WORKS_HPP
