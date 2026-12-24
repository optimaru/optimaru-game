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
//
// With items that have their place already (LoadingProblem.fixed) the use case does not help: its decoder loads
// an empty floor. What is left of the floor is then filled by a small model of this file's own (namespace
// filling below) on the engine's generic solver, core/optimaru, which every use case runs on. Its answer is
// a floor plan and not only an order, so with fixed items score() reads the places.
#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <numeric>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "common.hpp"

#include "cl/constraints.hpp"
#include "cl/model/domain.hpp"
#include "cl/score/calculation/packing.hpp"
#include "cl/score/calculation/score_calculator.hpp"
#include "cl/solver.hpp"
#include "optimaru/score/calculation/decomposed_objective.hpp"
#include "optimaru/score/constraint/global_constraint.hpp"
#include "optimaru/score/levels.hpp"
#include "optimaru/solution/solution_traits.hpp"
#include "optimaru/solver.hpp"
#include "optimaru/solver_config.hpp"

// ---------------------------------------------------------------------------------------------------------
// The rest of a floor on which some items stand already, as a model on the engine's generic solver.
//
// The decision is a number per item: its turn in the loading order, and how it goes down when its turn comes. It
// goes to a corner, a place where it touches something (a wall or another item) on its side towards the closed
// end and on its side towards y = 0: to the first one that has room for it, by x and then y, or, if the
// decision says so, to the second. The decision also says which way round is tried first; the other way is tried
// when that one finds no corner. An item without a corner either way stays out.
//
// Why an order alone will not do: with items standing about, the first corner is often one that a good plan leaves
// to something else, or empty. On 7,500 small floors with 2 to 5 open items every possible decision was compared
// with the best of all floor plans. Orders alone cannot reach it on 96 of them, orders with the way round on 10.
// With the second corner it was reached on all.
namespace filling {

// A rectangle on the floor. One without a length is nowhere.
struct Place {
    int x = 0;
    int y = 0;
    int dx = 0;
    int dy = 0;

    bool isOnFloor() const { return dx > 0; }
    bool operator==(const Place& other) const {
        return x == other.x && y == other.y && dx == other.dx && dy == other.dy;
    }
};

inline bool overlap(const Place& a, const Place& b) {
    return a.x < b.x + b.dx && b.x < a.x + a.dx && a.y < b.y + b.dy && b.y < a.y + a.dy;
}

struct Item {
    int length = 0;
    int width = 0;
    std::int64_t value = 0;
    bool rotatable = false;
};

// The floor, what stands on it and what may still be loaded.
struct Problem {
    int length = 0;
    int width = 0;
    std::vector<Place> standing;
    std::vector<Item> items;
};

// Per item: its turn in the loading order x kChoices + the choices below that it makes. Of two items with the
// same turn the one with the lower number goes first.
struct Decision {
    std::vector<int> of;
};
constexpr int kTurnedFirst = 1;
constexpr int kSecondCorner = 2;
constexpr int kChoices = 4;

// Loads the floor as a decision says.
class Loader {
public:
    explicit Loader(const Problem& problem) : problem_(problem) {
        // Two of the walls are places like any other: the closed end, before x = 0, and the one at the far end of y.
        put({-1, 0, 1, problem.width});
        put({0, problem.width, problem.length, 1});
        for (const Place& place : problem.standing) put(place);
        standing_ = down_;
        standingEdges_ = edges_;
    }

    // Whether an item has room beside what stands there from the beginning.
    bool hasRoom(const Item& item) {
        clear();
        return find(item, 0).isOnFloor();
    }

    // The value of the items that stay out.
    std::int64_t load(const std::vector<int>& decision) {
        clear();
        order_.resize(decision.size());
        std::iota(order_.begin(), order_.end(), 0);
        std::sort(order_.begin(), order_.end(), [&](int a, int b) {
            const int turnOfA = decision[static_cast<std::size_t>(a)] / kChoices;
            const int turnOfB = decision[static_cast<std::size_t>(b)] / kChoices;
            return turnOfA != turnOfB ? turnOfA < turnOfB : a < b;
        });
        places_.assign(decision.size(), Place{});
        std::int64_t leftOut = 0;
        for (const int index : order_) {
            const std::size_t i = static_cast<std::size_t>(index);
            places_[i] = find(problem_.items[i], decision[i] % kChoices);
            if (places_[i].isOnFloor()) {
                put(places_[i]);
            } else {
                leftOut += problem_.items[i].value;
            }
        }
        return leftOut;
    }

    // Of the last load(): the items in their order, and the place of each.
    const std::vector<int>& order() const { return order_; }
    const std::vector<Place>& places() const { return places_; }

private:
    void clear() {
        down_ = standing_;
        edges_ = standingEdges_;
        found_.clear();
    }

    void put(const Place& place) {
        const auto nearer = [](const Place& a, const Place& b) { return a.y < b.y; };
        down_.insert(std::upper_bound(down_.begin(), down_.end(), place, nearer), place);
        const int edge = place.x + place.dx;
        const auto at = std::lower_bound(edges_.begin(), edges_.end(), edge);
        if (at == edges_.end() || *at != edge) edges_.insert(at, edge);
    }

    Place find(const Item& item, int choices) {
        const bool second = (choices & kSecondCorner) != 0;
        const bool turned = item.rotatable && (choices & kTurnedFirst) != 0;
        const Place place = turned ? corner(item.width, item.length, second) : corner(item.length, item.width, second);
        if (place.isOnFloor() || !item.rotatable) return place;
        return turned ? corner(item.length, item.width, second) : corner(item.width, item.length, second);
    }

    // The first corner with room for a size, or the second when there are two and `second` asks for it.
    Place corner(int dx, int dy, bool second) {
        // The floor only fills up: a size finds no corner before the one that something as small or smaller found.
        int from = 0;
        for (const Place& found : found_) {
            if (dx >= found.dx && dy >= found.dy) from = std::max(from, found.x);
        }
        Place first;
        for (auto edge = std::lower_bound(edges_.begin(), edges_.end(), from); edge != edges_.end(); ++edge) {
            const int x = *edge;
            if (x + dx > problem_.length) break;
            int y = 0;  // the end of what stands between x and x + dx so far, going along y
            for (const Place& next : down_) {
                if (next.x >= x + dx || next.x + next.dx <= x) continue;
                if (next.y - y >= dy && touchesBefore(x, y, dy)) {
                    if (first.isOnFloor()) return {x, y, dx, dy};
                    first = {x, y, dx, dy};
                    found_.push_back(first);
                    if (!second) return first;
                }
                y = std::max(y, next.y + next.dy);
            }
        }
        if (!first.isOnFloor()) found_.push_back({problem_.length, 0, dx, dy});
        return first;
    }

    // Whether something ends at x right beside the stretch from y to y + dy. If nothing does, an item there could go
    // nearer to the closed end.
    bool touchesBefore(int x, int y, int dy) const {
        for (const Place& place : down_) {
            if (place.x + place.dx == x && place.y < y + dy && y < place.y + place.dy) return true;
        }
        return false;
    }

    const Problem& problem_;
    std::vector<Place> down_;     // what is on the floor by now, by y
    std::vector<int> edges_;      // the far ends of all that along x, each once: where a corner can be
    std::vector<Place> standing_;
    std::vector<int> standingEdges_;
    std::vector<Place> found_;  // the first corner of every size that was looked for; beyond the floor when it had none
    std::vector<int> order_;
    std::vector<Place> places_;
};

}  // namespace filling

template <>
struct optimaru::SolutionTraits<filling::Decision> {
    static constexpr optimaru::Shape shape = optimaru::Shape::Assignment;
    static int entity_count(const filling::Decision& decision) { return static_cast<int>(decision.of.size()); }
    static int value_count(const filling::Decision& decision) {
        return static_cast<int>(decision.of.size()) * filling::kChoices;
    }
    static int value_of(const filling::Decision& decision, int item) {
        return decision.of[static_cast<std::size_t>(item)];
    }
    static void assign(filling::Decision& decision, int item, int value) {
        decision.of[static_cast<std::size_t>(item)] = value;
    }
};

namespace filling {

// The one constraint. A move is priced by loading the floor as it would be after it.
class ValueLeftOut final : public optimaru::GlobalConstraint<Decision> {
public:
    explicit ValueLeftOut(Loader& loader) : GlobalConstraint("valueLeftOut", 1.0, optimaru::Level::Soft), loader_(loader) {}

    void reset(const Decision& decision, const std::vector<std::vector<int>>&) override { now_ = decision.of; }
    void on_unit_changed(const Decision& decision, int, const std::vector<int>&) override { now_ = decision.of; }
    double cost() const override { return price(now_); }

    bool supports_change_preview() const override { return true; }
    double change_preview_cost(const Decision& decision, int item, int from, int to) const override {
        const optimaru::EntityMove move{item, from, to};
        return batch_preview_cost(decision, &move, 1);
    }
    bool supports_batch_preview() const override { return true; }
    double batch_preview_cost(const Decision& decision, const optimaru::EntityMove* moves, int count) const override {
        tried_ = decision.of;
        for (int i = 0; i < count; ++i) tried_[static_cast<std::size_t>(moves[i].entity)] = moves[i].to_unit;
        return price(tried_);
    }

private:
    // A move that is made has just been priced: the last price is kept.
    double price(const std::vector<int>& decision) const {
        if (decision != priced_) {
            priced_ = decision;
            price_ = static_cast<double>(loader_.load(decision));
        }
        return price_;
    }

    Loader& loader_;
    std::vector<int> now_;
    mutable std::vector<int> tried_;
    mutable std::vector<int> priced_;
    mutable double price_ = 0.0;
};

struct Config : optimaru::SolverConfigBase<optimaru::Score>, optimaru::AcceptanceConfig {};

// Searches from `decision` on, within the limits of `config` and until nothing stays out. `decision` holds each new
// best while config.on_new_best is told of it.
inline void search(const Problem& problem, Loader& loader, Decision& decision, Config config) {
    double value = 0.0;
    for (const Item& item : problem.items) value += static_cast<double>(item.value);
    config.target_score = {0, 0.0};
    // Simulated annealing, from a quarter of what an item is worth on average.
    config.rule = optimaru::AcceptanceRule::SimulatedAnnealing;
    config.start_temperature = {0, 0.25 * value / static_cast<double>(problem.items.size())};
    optimaru::DecomposedObjective<Decision> objective;
    objective.add(std::make_unique<ValueLeftOut>(loader));
    optimaru::Solver<Decision>(optimaru::settings_from(config)).solve(decision, objective);
}

}  // namespace filling

// ---------------------------------------------------------------------------------------------------------
// The module

namespace {

using emscripten::val;
using filling::Place;
using play::Reader;
using play::refuse;

// The height of the floor's container and of every item.
constexpr int kTall = 1;
// The construction loads the items one by one before the search first looks at the clock: about a second of
// work for this many, so a time limit still means something.
constexpr std::size_t kMaxItems = 2000;

struct Problem {
    cl::ContainerLoadingProblem floor;  // the use case's: every item, and nothing on the floor yet
    // Per item: its place, a place that is nowhere when it stays out for good, or nothing when it is open. Empty when
    // nothing is fixed.
    std::vector<std::optional<Place>> fixed;

    std::size_t items() const { return floor.items.size(); }
};

// A whole answer: every item once, in the order in which they are loaded, and the place of each.
struct Plan {
    std::vector<int> order;
    std::vector<Place> places;
};

std::string entry(const std::string& list, std::size_t index) { return list + "[" + std::to_string(index) + "]"; }

std::string sizeText(int length, int width) { return std::to_string(length) + " x " + std::to_string(width); }

// A LoadingPlacement of the caller for item `index`: on the floor, and with the item's size one way round or the other.
Place readPlace(const val& input, const std::string& name, const cl::ContainerLoadingProblem& problem,
                std::size_t index) {
    Reader in(input, name);
    const bool placed = in.boolean("placed");
    const std::int64_t least = placed ? 1 : 0;
    const std::int64_t most = placed ? cl::kMaxLength : 0;  // nothing but zeros for an item that is left out
    Place place;
    place.x = static_cast<int>(in.integer("x", 0, most));
    place.y = static_cast<int>(in.integer("y", 0, most));
    place.dx = static_cast<int>(in.integer("dx", least, most));
    place.dy = static_cast<int>(in.integer("dy", least, most));
    in.done();
    if (!placed) return place;

    const cl::Item& item = problem.items[index];
    const bool rotatable = item.rotations == cl::Rotation::Upright;
    const bool asGiven = place.dx == item.length && place.dy == item.width;
    const bool turned = place.dx == item.width && place.dy == item.length;
    if (!asGiven && !(turned && rotatable)) {
        refuse(name + " is " + sizeText(place.dx, place.dy) + ": item " + std::to_string(index) + " is " +
               sizeText(item.length, item.width) + (rotatable ? " or turned" : " and may not be turned"));
    }
    const cl::Container& floor = problem.containers.front();
    if (place.x + place.dx > floor.length || place.y + place.dy > floor.width) {
        refuse(name + " reaches x = " + std::to_string(place.x + place.dx) + " and y = " +
               std::to_string(place.y + place.dy) + ": the floor is " + sizeText(floor.length, floor.width));
    }
    return place;
}

// The places of all items, none on another. `openAllowed`: an entry may be null, and that item has no place yet.
std::vector<std::optional<Place>> readPlaces(const val& list, const std::string& name,
                                             const cl::ContainerLoadingProblem& problem, bool openAllowed) {
    if (!list.isArray()) {
        refuse(name + " is " + play::describe(list) + ": it must be an array with the place of every item");
    }
    const std::size_t count = list["length"].as<unsigned>();
    if (count != problem.items.size()) {
        refuse(name + " has " + std::to_string(count) + " entries: it must have " +
               std::to_string(problem.items.size()) + " (one per item)");
    }
    std::vector<std::optional<Place>> places(count);
    for (std::size_t i = 0; i < count; ++i) {
        const val place = list[i];
        if (openAllowed && place.isNull()) continue;
        places[i] = readPlace(place, entry(name, i), problem, i);
        for (std::size_t other = 0; other < i; ++other) {
            if (!places[other] || !filling::overlap(*places[other], *places[i])) continue;
            refuse(entry(name, i) + " and " + entry(name, other) + " share a part of the floor");
        }
    }
    return places;
}

Problem readProblem(const val& input) {
    Reader in(input, "problem");
    Problem read;
    cl::ContainerLoadingProblem& problem = read.floor;
    cl::Container floor;
    floor.id = "floor";
    floor.length = static_cast<int>(in.integer("length", 1, cl::kMaxLength));
    floor.width = static_cast<int>(in.integer("width", 1, cl::kMaxLength));
    floor.height = kTall;
    floor.cost = 0.0;  // using the floor costs nothing: the score is the value left out alone
    std::vector<Reader> items = in.objects("items");
    const val fixed = in.raw("fixed");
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
    if (!fixed.isUndefined()) {
        read.fixed = readPlaces(fixed, in.nameOf("fixed"), problem, true);
        bool any = false;
        for (const std::optional<Place>& place : read.fixed) any = any || place.has_value();
        if (!any) read.fixed.clear();
    }
    return read;
}

// The loading order of a LoadingSolution of the caller (`name`: "solution" or "options.start"). Its
// placements are not read here: without fixed items they follow from the order, and the engine takes no positions.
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

// A floor plan of the caller, to a problem with fixed items: it has to hold them.
Plan readPlan(const val& input, const std::string& name, const Problem& problem) {
    Plan plan;
    plan.order = readOrder(input, name, problem.items(), true);
    const std::string field = name + ".placements";
    for (const std::optional<Place>& place : readPlaces(input["placements"], field, problem.floor, false)) {
        const std::size_t i = plan.places.size();
        if (problem.fixed[i] && !(*problem.fixed[i] == *place)) {
            refuse(entry(field, i) + " is not the place that " + entry("problem.fixed", i) + " says");
        }
        plan.places.push_back(*place);
    }
    return plan;
}

play::Score scoreOf(const cl::Score& score) {
    return {score.hard, 0, optimaru::round_score_level(score.soft, "soft")};
}

// The score of a floor plan that breaks no rule: minus the value it leaves out.
play::Score scoreOf(const Problem& problem, const Plan& plan) {
    play::Score score;
    for (std::size_t i = 0; i < problem.items(); ++i) {
        if (!plan.places[i].isOnFloor()) score.soft -= problem.floor.items[i].priority;
    }
    return score;
}

// The floor plan that the use case's loading order leads to. The engine writes the positions to its items only
// after the search, so while it runs they are read off the order here, by the engine's own decoder.
Plan planOf(const cl::ContainerLoadingProblem& problem) {
    Plan plan;
    plan.order = problem.containers.front().items;
    plan.places.resize(problem.items.size());
    cl::Packing packing;
    cl::decode(problem, 0, plan.order, packing);
    for (const cl::Box& box : packing.boxes) {
        plan.places[static_cast<std::size_t>(box.item)] = {box.x, box.y, box.length, box.width};
    }
    return plan;
}

// A plan as a LoadingSolution. An item that is left out has zeros, as the type asks.
val solutionOf(const Plan& plan) {
    val placements = val::array();
    for (const Place& place : plan.places) {
        val placement = val::object();
        placement.set("placed", place.isOnFloor());
        placement.set("x", place.x);
        placement.set("y", place.y);
        placement.set("dx", place.dx);
        placement.set("dy", place.dy);
        placements.call<void>("push", placement);
    }
    val solution = val::object();
    solution.set("order", val::array(plan.order));
    solution.set("placements", placements);
    return solution;
}

// An empty floor: the use case.
val solveFloor(play::Solve& run, cl::ContainerLoadingProblem& problem) {
    // A start is a warm start: the construction adds the items it does not list, after the others.
    if (run.hasStart()) {
        problem.containers.front().items = readOrder(run.start(), "options.start", problem.items.size(), false);
    }

    cl::Solver::Config config;
    run.configure(config);
    config.target_score = cl::Score{0, 0.0};  // everything is loaded: nothing is left to search for
    // The problem being solved is the engine's working solution, and it is the new best while this runs.
    config.on_new_best = [&](std::int64_t, const cl::Score& score) {
        run.best(scoreOf(score), solutionOf(planOf(problem)));
    };
    // Of the engine's constraints only optionalItemCost can differ from 0 on this problem. Scoring with
    // it alone takes the same steps to the same answer as the whole default set, in about 3/4 of the time.
    cl::DecomposedCalculator calculator;
    cl::defaultConstraints().only({"optionalItemCost"}).into(calculator);
    run.search([&] { cl::Solver(config).solve(problem, calculator); });
    return run.finish([&] { return play::Answer{scoreOf(problem.score), solutionOf(planOf(problem))}; });
}

// A floor with fixed items: what is left of it is filled by the model at the top of this file.
val solveRest(play::Solve& run, const Problem& problem) {
    Plan start;
    if (run.hasStart()) start = readPlan(run.start(), "options.start", problem);

    std::vector<Place> settled;  // per item: its fixed place, else nowhere
    filling::Problem rest;
    rest.length = problem.floor.containers.front().length;
    rest.width = problem.floor.containers.front().width;
    for (const std::optional<Place>& place : problem.fixed) {
        settled.push_back(place.value_or(Place{}));
        if (settled.back().isOnFloor()) rest.standing.push_back(settled.back());
    }
    filling::Loader loader(rest);
    std::vector<int> open;  // the open items, as rest.items; one without room beside what stands is not worth a decision
    for (std::size_t i = 0; i < problem.items(); ++i) {
        if (problem.fixed[i]) continue;
        const cl::Item& item = problem.floor.items[i];
        const bool rotatable = item.rotations == cl::Rotation::Upright && item.length != item.width;
        const filling::Item candidate{item.length, item.width, item.priority, rotatable};
        if (!loader.hasRoom(candidate)) continue;
        open.push_back(static_cast<int>(i));
        rest.items.push_back(candidate);
    }

    // Where the search begins: the start's items on the floor in their order and then its others, or, without a start,
    // the most valuable item first.
    std::vector<std::int64_t> first(open.size());
    filling::Decision decision;
    decision.of.assign(open.size(), 0);
    for (std::size_t k = 0; k < open.size(); ++k) first[k] = -rest.items[k].value;
    if (run.hasStart()) {
        std::vector<std::size_t> at(problem.items());
        for (std::size_t position = 0; position < start.order.size(); ++position) {
            at[static_cast<std::size_t>(start.order[position])] = position;
        }
        for (std::size_t k = 0; k < open.size(); ++k) {
            const std::size_t i = static_cast<std::size_t>(open[k]);
            const Place& place = start.places[i];
            first[k] = static_cast<std::int64_t>(place.isOnFloor() ? at[i] : at[i] + problem.items());
            if (place.isOnFloor() && place.dx != rest.items[k].length) decision.of[k] = filling::kTurnedFirst;
        }
    }
    std::vector<int> turns(open.size());
    std::iota(turns.begin(), turns.end(), 0);
    std::stable_sort(turns.begin(), turns.end(), [&](int a, int b) {
        return first[static_cast<std::size_t>(a)] < first[static_cast<std::size_t>(b)];
    });
    for (std::size_t turn = 0; turn < turns.size(); ++turn) {
        decision.of[static_cast<std::size_t>(turns[turn])] += static_cast<int>(turn) * filling::kChoices;
    }

    // The whole plan of a decision: what stands, then what is loaded, then what stays out.
    const auto planOfDecision = [&] {
        loader.load(decision.of);
        Plan plan;
        plan.places = settled;
        for (std::size_t i = 0; i < settled.size(); ++i) {
            if (settled[i].isOnFloor()) plan.order.push_back(static_cast<int>(i));
        }
        for (const int k : loader.order()) {
            const Place& place = loader.places()[static_cast<std::size_t>(k)];
            if (!place.isOnFloor()) continue;
            plan.places[static_cast<std::size_t>(open[static_cast<std::size_t>(k)])] = place;
            plan.order.push_back(open[static_cast<std::size_t>(k)]);
        }
        for (std::size_t i = 0; i < plan.places.size(); ++i) {
            if (!plan.places[i].isOnFloor()) plan.order.push_back(static_cast<int>(i));
        }
        return plan;
    };
    std::optional<Plan> best;
    const auto offer = [&](const Plan& plan) {
        const play::Score score = scoreOf(problem, plan);
        if (best && score.soft <= scoreOf(problem, *best).soft) return;
        best = plan;
        run.best(score, solutionOf(plan));
    };
    run.search([&] {
        if (run.hasStart()) offer(start);
        if (run.hasStart() && run.timeLimitMs() == 0) return;
        // A decision does not lead to every plan, so the start itself may be better than where the search begins.
        offer(planOfDecision());
        if (open.size() < 2 || run.timeLimitMs() == 0) return;
        filling::Config config;
        run.configure(config);
        config.on_new_best = [&](std::int64_t, const optimaru::Score&) { offer(planOfDecision()); };
        filling::search(rest, loader, decision, config);
    });
    return run.finish([&] { return play::Answer{scoreOf(problem, *best), solutionOf(*best)}; });
}

val solve(val problemInput, val optionsInput, val hooks) {
    return play::answer([&] {
        play::Solve run(optionsInput, hooks);
        Problem problem = readProblem(problemInput);
        return problem.fixed.empty() ? solveFloor(run, problem.floor) : solveRest(run, problem);
    });
}

// The score of a given answer. Nothing is solved. Without fixed items it is the engine's own of the loading order: its
// full recompute over every default constraint, which is not the calculator the search uses. With them it is the
// floor plan's, once every place has been checked.
val score(val problemInput, val solutionInput) {
    return play::answer([&] {
        Problem problem = readProblem(problemInput);
        if (!problem.fixed.empty()) {
            return play::scored(scoreOf(problem, readPlan(solutionInput, "solution", problem)));
        }
        problem.floor.containers.front().items = readOrder(solutionInput, "solution", problem.items(), true);
        return play::scored(scoreOf(cl::ScoreCalculator::score(problem.floor)));
    });
}

}  // namespace

EMSCRIPTEN_BINDINGS(play_loading) {
    emscripten::function("solve", &solve);
    emscripten::function("score", &score);
    emscripten::function("version", &play::version);
}
