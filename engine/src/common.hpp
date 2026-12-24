// What every engine wrapper (engine/src/<module>.cpp) shares: reading a problem out of JavaScript values with
// validation, the solve options, the clock, reporting a new best to JavaScript, and turning every C++
// exception into an error the JavaScript side receives as a value. docs/engine.md describes the contract.
//
// Include it from the wrapper's one translation unit only: it defines JavaScript helpers (EM_JS), which may
// exist once per module.
#ifndef PLAY_COMMON_HPP
#define PLAY_COMMON_HPP

#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <exception>
#include <new>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include <emscripten/bind.h>
#include <emscripten/em_js.h>
#include <emscripten/val.h>

// The engine's settings, which pull in this build's step hook (ext/optimaru/ext/run.hpp).
#include "optimaru/settings.hpp"

#ifndef OPTIMARU_EXT_RUN
#error "engine/src/ext is not on the include path: the engine did not pick up optimaru/ext/run.hpp"
#endif
#if defined(__EMSCRIPTEN_PTHREADS__) || defined(__EMSCRIPTEN_SHARED_MEMORY__)
#error "the engine modules are single-threaded: build without -pthread"
#endif
#if !defined(PLAY_MODULE) || !defined(PLAY_ENGINE_VERSION) || !defined(PLAY_ENGINE_COMMIT) || \
        !defined(PLAY_EMSCRIPTEN_VERSION) || !defined(PLAY_BUILD_ID)
#error "build the wrappers with engine/build.mjs: it defines PLAY_MODULE, PLAY_ENGINE_VERSION and the rest"
#endif

// ---------------------------------------------------------------------------------------------------------
// JavaScript helpers

EM_JS_DEPS(play_common_deps, "$Emval");

// The length of an Array or of a typed array of numbers; -1 for anything else.
// clang-format off
EM_JS(int, play_array_length, (emscripten::EM_VAL handle), {
    var value = Emval.toValue(handle);
    if (Array.isArray(value)) return value.length;
    if (ArrayBuffer.isView(value) && !(value instanceof DataView) && !(value instanceof BigInt64Array) &&
        !(value instanceof BigUint64Array)) {
        return value.length;
    }
    return -1;
});

// Copies the `count` numbers of an Array or a typed array (play_array_length says which values are) to
// `out`. Returns 0, or 1 + the index of the first entry of an Array that is not a number: nothing is
// converted, so a string, a null or a hole is refused and not read as a number.
EM_JS(int, play_copy_numbers, (emscripten::EM_VAL handle, double* out, int count), {
    var source = Emval.toValue(handle);
    var at = out / 8;
    if (Array.isArray(source)) {
        for (var i = 0; i < count; ++i) {
            var value = source[i];
            if (typeof value != 'number') return i + 1;
            HEAPF64[at + i] = value;
        }
        return 0;
    }
    HEAPF64.set(source, at);
    return 0;
});
// clang-format on

namespace play {

using emscripten::val;

// ---------------------------------------------------------------------------------------------------------
// Errors

// The caller's input is refused. The message names the field and says what it must be.
class Refused : public std::invalid_argument {
public:
    using std::invalid_argument::invalid_argument;
};

[[noreturn]] inline void refuse(const std::string& message) { throw Refused(message); }

// The largest whole number a double holds exactly together with all its smaller neighbours (2^53 - 1):
// nothing larger crosses the boundary.
constexpr std::int64_t kMaxExact = 9007199254740991LL;

inline std::string numberText(double value) {
    if (std::isnan(value)) return "NaN";
    if (std::isinf(value)) return value > 0 ? "Infinity" : "-Infinity";
    char text[32];
    if (std::trunc(value) == value && std::fabs(value) < 1e15) {
        std::snprintf(text, sizeof text, "%lld", static_cast<long long>(value));
    } else {
        std::snprintf(text, sizeof text, "%.15g", value);
    }
    return text;
}

// A value as an error message shows it.
inline std::string describe(const val& value) {
    if (value.isUndefined()) return "missing";
    if (value.isNull()) return "null";
    const std::string type = value.typeOf().as<std::string>();
    if (type == "number") return numberText(value.as<double>());
    if (type == "boolean") return value.isTrue() ? "true" : "false";
    if (type == "string") {
        std::string text = value.as<std::string>();
        if (text.size() > 24) text = text.substr(0, 24) + "...";
        return "the string \"" + text + "\"";
    }
    if (type == "function") return "a function";
    if (type == "object") return value.isArray() ? "an array" : "an object";
    return "a " + type;  // bigint, symbol
}

inline std::string rangeText(std::int64_t least, std::int64_t most) {
    return "a whole number from " + std::to_string(least) + " to " + std::to_string(most);
}

// One number as an integer in [least, most].
inline std::int64_t checkedInteger(double value, const std::string& name, std::int64_t least,
                                   std::int64_t most) {
    const bool whole = std::isfinite(value) && std::trunc(value) == value;
    if (!whole || std::fabs(value) > static_cast<double>(kMaxExact) ||
        value < static_cast<double>(least) || value > static_cast<double>(most)) {
        refuse(name + " is " + numberText(value) + ": it must be " + rangeText(least, most));
    }
    return static_cast<std::int64_t>(value);
}

inline std::int64_t readInteger(const val& value, const std::string& name, std::int64_t least,
                                std::int64_t most) {
    if (!value.isNumber()) {
        refuse(name + " is " + describe(value) + ": it must be " + rangeText(least, most));
    }
    return checkedInteger(value.as<double>(), name, least, most);
}

// An Array or a typed array of integers in [least, most]. `count` below 0 allows any length; otherwise the
// length must be `count`, and `countMeaning` says where that number comes from ("nodeCount x nodeCount").
inline std::vector<std::int64_t> readIntegers(const val& value, const std::string& name,
                                              std::int64_t least, std::int64_t most,
                                              std::int64_t count = -1, const char* countMeaning = "") {
    const int length = play_array_length(value.as_handle());
    if (length < 0) {
        refuse(name + " is " + describe(value) + ": it must be an array of whole numbers");
    }
    if (count >= 0 && length != count) {
        refuse(name + " has " + std::to_string(length) + " entries: it must have " +
               std::to_string(count) + " (" + countMeaning + ")");
    }
    std::vector<double> numbers(static_cast<std::size_t>(length));
    if (length > 0) {
        const int bad = play_copy_numbers(value.as_handle(), numbers.data(), length);
        if (bad != 0) {
            const std::string entry = name + "[" + std::to_string(bad - 1) + "]";
            refuse(entry + " is " + describe(value[bad - 1]) + ": it must be " + rangeText(least, most));
        }
    }
    std::vector<std::int64_t> integers(numbers.size());
    for (std::size_t i = 0; i < numbers.size(); ++i) {
        const double number = numbers[i];
        // The common case first; checkedInteger writes the message for the rest.
        if (std::trunc(number) == number && number >= static_cast<double>(least) &&
            number <= static_cast<double>(most) && std::fabs(number) <= static_cast<double>(kMaxExact)) {
            integers[i] = static_cast<std::int64_t>(number);
        } else {
            integers[i] = checkedInteger(number, name + "[" + std::to_string(i) + "]", least, most);
        }
    }
    return integers;
}

// ---------------------------------------------------------------------------------------------------------
// Reader: the fields of one JavaScript object

// Reads the fields of an object by name and remembers which ones were asked for, so that done() can refuse
// a field nobody reads: a misspelt optional field must not be ignored in silence.
class Reader {
public:
    // `name` is how messages call the object: "problem", "options", "problem.items[3]".
    Reader(const val& object, std::string name) : object_(object), name_(std::move(name)) {
        if (object_.isUndefined() || object_.isNull() ||
            object_.typeOf().as<std::string>() != "object" || object_.isArray()) {
            refuse(name_ + " is " + describe(object_) + ": it must be an object");
        }
    }

    const std::string& name() const { return name_; }
    std::string nameOf(const char* field) const { return name_ + "." + field; }

    // The field as it is (undefined when absent). The wrapper reads it with a reader of its own.
    val raw(const char* field) {
        known_.emplace_back(field);
        return object_[field];
    }
    bool has(const char* field) { return !raw(field).isUndefined(); }

    std::int64_t integer(const char* field, std::int64_t least, std::int64_t most) {
        return readInteger(raw(field), nameOf(field), least, most);
    }
    // The same for an optional field: `fallback` when it is absent.
    std::int64_t integerOr(const char* field, std::int64_t least, std::int64_t most,
                           std::int64_t fallback) {
        const val value = raw(field);
        return value.isUndefined() ? fallback : readInteger(value, nameOf(field), least, most);
    }

    bool boolean(const char* field) {
        const val value = raw(field);
        if (!value.isTrue() && !value.isFalse()) {
            refuse(nameOf(field) + " is " + describe(value) + ": it must be true or false");
        }
        return value.isTrue();
    }
    bool booleanOr(const char* field, bool fallback) {
        return has(field) ? boolean(field) : fallback;
    }

    std::vector<std::int64_t> integers(const char* field, std::int64_t least, std::int64_t most,
                                       std::int64_t count = -1, const char* countMeaning = "") {
        return readIntegers(raw(field), nameOf(field), least, most, count, countMeaning);
    }

    // An Array of arrays of integers (number[][]).
    std::vector<std::vector<std::int64_t>> integerLists(const char* field, std::int64_t least,
                                                        std::int64_t most) {
        const val value = raw(field);
        const std::string name = nameOf(field);
        if (!value.isArray()) {
            refuse(name + " is " + describe(value) + ": it must be an array of arrays of whole numbers");
        }
        const unsigned length = value["length"].as<unsigned>();
        std::vector<std::vector<std::int64_t>> lists;
        lists.reserve(length);
        for (unsigned i = 0; i < length; ++i) {
            lists.push_back(readIntegers(value[i], name + "[" + std::to_string(i) + "]", least, most));
        }
        return lists;
    }

    // An Array of objects, each with a Reader of its own (call done() on each).
    std::vector<Reader> objects(const char* field) {
        const val value = raw(field);
        const std::string name = nameOf(field);
        if (!value.isArray()) {
            refuse(name + " is " + describe(value) + ": it must be an array of objects");
        }
        const unsigned length = value["length"].as<unsigned>();
        std::vector<Reader> readers;
        readers.reserve(length);
        for (unsigned i = 0; i < length; ++i) {
            readers.emplace_back(value[i], name + "[" + std::to_string(i) + "]");
        }
        return readers;
    }

    // Call it after the last field was read: refuses a field of the object that was never asked for.
    void done() const {
        const val keys = val::global("Object").call<val>("keys", object_);
        const unsigned length = keys["length"].as<unsigned>();
        for (unsigned i = 0; i < length; ++i) {
            const std::string key = keys[i].as<std::string>();
            bool known = false;
            for (const std::string& name : known_) known = known || name == key;
            if (known) continue;
            std::string fields;
            for (std::size_t k = 0; k < known_.size(); ++k) {
                bool listed = false;  // a field asked for twice is named once
                for (std::size_t earlier = 0; earlier < k; ++earlier) {
                    listed = listed || known_[earlier] == known_[k];
                }
                if (!listed) fields += (fields.empty() ? "" : ", ") + known_[k];
            }
            refuse(name_ + " has a field \"" + key + "\" that the engine does not read (it reads: " +
                   fields + ")");
        }
    }

private:
    val object_;
    std::string name_;
    std::vector<std::string> known_;
};

// ---------------------------------------------------------------------------------------------------------
// Scores and answers

// The engine's score levels as the site sees them (EngineScore in src/lib/engine/types.ts). A module
// without a medium level leaves it 0.
struct Score {
    std::int64_t hard = 0;
    std::int64_t medium = 0;
    std::int64_t soft = 0;

    bool operator==(const Score& other) const {
        return hard == other.hard && medium == other.medium && soft == other.soft;
    }
};

inline val toVal(const Score& score) {
    const auto level = [](std::int64_t value, const char* name) {
        if (value > kMaxExact || value < -kMaxExact) {
            throw std::overflow_error(std::string("the ") + name + " score " + std::to_string(value) +
                                      " is beyond what JavaScript holds exactly");
        }
        return static_cast<double>(value);
    };
    val object = val::object();
    object.set("hard", level(score.hard, "hard"));
    object.set("medium", level(score.medium, "medium"));
    object.set("soft", level(score.soft, "soft"));
    return object;
}

// An answer of the module: its score and the Solution object types.ts describes for the module.
struct Answer {
    Score score;
    val solution;
};

inline val failure(const std::string& message) {
    val object = val::object();
    object.set("error", message);
    return object;
}

// Runs the body of an exported function. Whatever it throws comes back as { error: message }: no C++
// exception leaves the module.
template <typename Body>
val answer(Body&& body) {
    try {
        return body();
    } catch (const std::bad_alloc&) {
        return failure("the engine ran out of memory: the problem is too large for this device");
    } catch (const std::exception& error) {
        return failure(error.what());
    } catch (...) {
        return failure("the engine stopped with an error it could not describe");
    }
}

// What score() of a module returns.
inline val scored(const Score& score) {
    val object = val::object();
    object.set("score", toVal(score));
    return object;
}

// What version() of every module returns: what it was built from.
inline val version() {
    val object = val::object();
    object.set("module", std::string(PLAY_MODULE));
    object.set("engine", std::string(PLAY_ENGINE_VERSION));
    object.set("commit", std::string(PLAY_ENGINE_COMMIT));
    object.set("emscripten", std::string(PLAY_EMSCRIPTEN_VERSION));
    object.set("build", std::string(PLAY_BUILD_ID));
    return object;
}

// ---------------------------------------------------------------------------------------------------------
// Solve: the options, the clock and the reports of one solve

// One solve of a module, from the first line of its exported solve() to its return value:
//
//     val solve(val problemInput, val optionsInput, val hooks) {
//         return play::answer([&] {
//             play::Solve run(optionsInput, hooks);       // first: its clock is the solve's
//             ... read the problem, build the engine's model, read run.start() when run.hasStart() ...
//             Config config;
//             run.configure(config);                      // limits, seed, one start
//             config.on_new_best = [&](std::int64_t, const auto& score) {
//                 run.best(scoreOf(score), solutionOf(model));
//             };
//             run.search([&] { Solver(config).solve(model); });
//             return run.finish([&] { return play::Answer{scoreOf(model.score), solutionOf(model)}; });
//         });
//     }
//
// Options (SolveOptions in types.ts): timeLimitMs, stepLimit, seed, start. Hooks, both optional:
// onBest(event) for every new best and onProgress(steps, elapsedMs) about ten times a second; either one
// stops the solve by answering false.
//
// The limits. Without a step limit the engine's own time limit ends the search, counted from here. With a
// step limit the search must take the same steps on every device, so the engine's clock is taken out of it:
// the engine is told its time limit starts far in the future, which keeps its clock from firing and from
// feeding the search's progress (optimaru/stop/stop_condition.hpp: progress() is then the fraction of the
// steps alone), and the time limit is kept here instead, between steps. A time limit of 0 is passed on as
// it is: the engine then returns its construction, or a complete start unchanged.
class Solve {
public:
    Solve(const val& options, const val& hooks) : origin_(Clock::now()) {
        if (active_) refuse("this module is already solving: a solve cannot start from inside another");
        Reader in(options, "options");
        timeLimitMs_ = in.integer("timeLimitMs", 0, kMaxTimeLimitMs);
        stepLimit_ = in.integerOr("stepLimit", 0, kMaxExact, 0);
        seed_ = static_cast<std::uint64_t>(in.integerOr("seed", 0, kMaxExact, 0));
        start_ = in.raw("start");
        in.done();
        if (!hooks.isUndefined() && !hooks.isNull()) {
            Reader callbacks(hooks, "hooks");
            onBest_ = function(callbacks, "onBest");
            onProgress_ = function(callbacks, "onProgress");
            callbacks.done();
        }
        active_ = true;
    }
    ~Solve() {
        release();
        active_ = false;
    }
    Solve(const Solve&) = delete;
    Solve& operator=(const Solve&) = delete;

    std::int64_t timeLimitMs() const { return timeLimitMs_; }
    std::int64_t stepLimit() const { return stepLimit_; }
    std::uint64_t seed() const { return seed_; }
    // options.start: the wrapper reads it as the module's Solution.
    bool hasStart() const { return !start_.isUndefined(); }
    const val& start() const { return start_; }

    // Sets the limits, the seed and the single start on a use case's Solver::Config (any Config on
    // optimaru::SolverConfigBase). The wrapper sets on_new_best itself.
    template <typename Config>
    void configure(Config& config) const {
        config.seed = seed_;
        config.parallel_solver_count = 1;  // one start: no thread is ever created
        config.step_limit = stepLimit_;
        config.time_limit = std::chrono::milliseconds(timeLimitMs_);
        config.started_at = ownsTimeLimit() ? origin_ + kFarFuture : origin_;
    }

    // A new best: call it from the engine's on_new_best with the score and the solution of that best.
    void best(const Score& score, const val& solution) {
        last_ = Answer{score, solution};
        hasLast_ = true;
        if (onBest_.isUndefined()) return;
        val event = val::object();
        event.set("step", static_cast<double>(stepWatch.steps));
        event.set("elapsedMs", elapsedMs());
        event.set("score", toVal(score));
        event.set("solution", solution);
        if (onBest_(event).isFalse() && searching_) {
            stoppedByHook_ = true;
            throw Stop{};
        }
    }

    // Runs the engine's solve. It ends by itself, or because a hook answered false or the time limit of a
    // step-limited solve ran out; any other exception passes through.
    template <typename Run>
    void search(Run&& run) {
        stepWatch = StepWatch{};
        stepWatch.owner = this;
        stepWatch.look = [](void* self) { static_cast<Solve*>(self)->look(); };
        searching_ = true;
        try {
            run();
        } catch (const Stop&) {
            stopped_ = true;
        } catch (...) {
            release();
            throw;
        }
        release();
    }

    // The module's answer to solve(). `read` gives the engine's final answer and is called only when the
    // search ended by itself; a stopped solve answers with the last best it reported, as the engine's own
    // state is then in the middle of a step.
    template <typename Read>
    val finish(Read&& read) {
        if (!stopped_) {
            Answer final = read();
            // The last best is the result: report the final answer if nothing reported it yet.
            if (!hasLast_ || !(final.score == last_.score) || !sameValue(final.solution, last_.solution)) {
                best(final.score, final.solution);
            }
            last_ = std::move(final);
            hasLast_ = true;
        }
        if (!hasLast_) throw std::logic_error("the solve was stopped before its first answer");
        val result = val::object();
        result.set("solution", last_.solution);
        result.set("score", toVal(last_.score));
        result.set("steps", static_cast<double>(stepWatch.steps));
        result.set("elapsedMs", elapsedMs());
        // A hook answered false.
        result.set("stopped", stoppedByHook_);
        // The answer does not depend on how fast the device is: the search ended by itself, at its step
        // limit or with no search at all (time limit 0).
        result.set("reproducible", !stopped_ && (stepLimit_ > 0 || timeLimitMs_ == 0));
        return result;
    }

    double elapsedMs() const {
        return std::chrono::duration<double, std::milli>(Clock::now() - origin_).count();
    }

private:
    using Clock = std::chrono::steady_clock;
    struct Stop {};

    // About 24 days: what a 32-bit timer holds.
    static constexpr std::int64_t kMaxTimeLimitMs = 2147483647;
    // Where a step-limited solve tells the engine its time limit starts (see the class comment).
    static constexpr std::chrono::hours kFarFuture{24 * 365 * 30};
    static constexpr double kProgressEveryMs = 100.0;
    static constexpr std::int64_t kMaxLookInterval = 256;

    static val function(Reader& hooks, const char* name) {
        const val value = hooks.raw(name);
        if (value.isUndefined() || value.isNull()) return val::undefined();
        if (value.typeOf().as<std::string>() != "function") {
            refuse(hooks.nameOf(name) + " is " + describe(value) + ": it must be a function");
        }
        return value;
    }

    static bool sameValue(const val& a, const val& b) {
        const val json = val::global("JSON");
        return json.call<val>("stringify", a).strictlyEquals(json.call<val>("stringify", b));
    }

    bool ownsTimeLimit() const { return stepLimit_ > 0 && timeLimitMs_ > 0; }

    void release() {
        searching_ = false;
        if (stepWatch.owner == this) {
            stepWatch.look = nullptr;
            stepWatch.owner = nullptr;
        }
    }

    // Between two steps, every few of them (optimaru/ext/run.hpp): the clock. It reads the clock about once
    // a millisecond whatever a step costs, and nothing it does reaches the search but a stop.
    void look() {
        const double now = elapsedMs();
        const double since = now - lastLookMs_;
        lastLookMs_ = now;
        if (since < 0.25) {
            lookInterval_ = lookInterval_ * 2 > kMaxLookInterval ? kMaxLookInterval : lookInterval_ * 2;
        } else if (since > 2.0 && lookInterval_ > 1) {
            lookInterval_ /= 2;
        }
        stepWatch.countdown = lookInterval_ - 1;
        if (ownsTimeLimit() && now >= static_cast<double>(timeLimitMs_)) throw Stop{};
        if (!onProgress_.isUndefined() && now - lastProgressMs_ >= kProgressEveryMs) {
            lastProgressMs_ = now;
            if (onProgress_(static_cast<double>(stepWatch.steps), now).isFalse()) {
                stoppedByHook_ = true;
                throw Stop{};
            }
        }
    }

    static inline bool active_ = false;

    Clock::time_point origin_;
    std::int64_t timeLimitMs_ = 0;
    std::int64_t stepLimit_ = 0;
    std::uint64_t seed_ = 0;
    val start_ = val::undefined();
    val onBest_ = val::undefined();
    val onProgress_ = val::undefined();

    Answer last_{Score{}, val::undefined()};
    bool hasLast_ = false;
    bool searching_ = false;
    bool stopped_ = false;
    bool stoppedByHook_ = false;
    double lastLookMs_ = 0.0;
    double lastProgressMs_ = 0.0;
    std::int64_t lookInterval_ = 1;
};

}  // namespace play

#endif  // PLAY_COMMON_HPP
