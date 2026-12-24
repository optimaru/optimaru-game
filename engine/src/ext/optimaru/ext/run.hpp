// This build's use of the engine's extension point for run settings and search hooks (optimaru
// docs/extending.md, "A build's own run settings and search hooks"). core/optimaru/settings.hpp includes
// "optimaru/ext/run.hpp" when it is on the include path, and engine/build.mjs puts this folder there for every
// module. No engine file is changed.
//
// What it adds: the search counts its steps, and every so often it lets the wrapper's solve look at the
// clock (common.hpp, play::Solve::look). What it never does: hand the search another best. due() always
// answers false, so exchange() is never called and the search takes exactly the steps it takes without
// this header.
#ifndef PLAY_OPTIMARU_EXT_RUN_HPP
#define PLAY_OPTIMARU_EXT_RUN_HPP

#include <cstdint>

namespace play {

// What the step hook writes and the wrapper's solve reads. A module solves one problem at a time on one
// thread, so there is one of these per module.
struct StepWatch {
    // Search steps done since the solve began, over every search the solve runs.
    std::int64_t steps = 0;
    // Steps until the next look.
    std::int64_t countdown = 0;
    // Called at the head of a step once the countdown has run out; it sets the next countdown. It may
    // throw to end the solve: the step it was called for is then not taken and not counted.
    void (*look)(void* owner) = nullptr;
    void* owner = nullptr;
};

inline StepWatch stepWatch;

}  // namespace play

namespace optimaru::ext {

// No settings of this build travel with a solve: the hook reads play::stepWatch.
struct RunExtension {};

// Called by the multi-start pools only. A module runs one start, so nothing meets here.
struct StartGroup {
    StartGroup(const RunExtension&, int) {}
    void enter(RunExtension&, int) {}
    void leave(int) {}
};

template <typename Snapshot>
class StepHook {
public:
    explicit StepHook(const RunExtension&) {}

    // At the head of every step, after the stop condition let it start.
    bool due(std::int64_t) {
        play::StepWatch& watch = play::stepWatch;
        if (--watch.countdown < 0 && watch.look != nullptr) watch.look(watch.owner);
        ++watch.steps;
        return false;
    }

    // Never called: due() answers false.
    template <typename ScoreT, typename Interrupted>
    bool exchange(Snapshot&, ScoreT&, const Interrupted&) {
        return false;
    }

    void on_new_best() {}

    template <typename ScoreT>
    void finish(const Snapshot&, const ScoreT&) {}
};

}  // namespace optimaru::ext

#endif  // PLAY_OPTIMARU_EXT_RUN_HPP
