// The few names of oneTBB that OSRM's headers use, one after the other on the only thread there is.
#pragma once
#include <algorithm>
#include <cstddef>
#include <functional>
#include <iterator>
#include <utility>
#include <vector>
namespace tbb {
struct split {};
template <typename T> class blocked_range {
    T b, e; std::size_t g;
  public:
    using const_iterator = T;
    blocked_range(T begin, T end, std::size_t grain = 1) : b(begin), e(end), g(grain) {}
    T begin() const { return b; }
    T end() const { return e; }
    bool empty() const { return !(b < e); }
    std::size_t size() const { return static_cast<std::size_t>(e - b); }
    std::size_t grainsize() const { return g; }
};
template <typename Range, typename Body> void parallel_for(const Range &range, const Body &body) { if (!range.empty()) body(range); }
template <typename I, typename F> void parallel_for(I first, I last, const F &f) { for (I i = first; i < last; ++i) f(i); }
template <typename Range, typename V, typename Body, typename Join> V parallel_reduce(const Range &range, const V &identity, const Body &body, const Join &) { return range.empty() ? identity : body(range, identity); }
template <typename It> void parallel_sort(It a, It b) { std::sort(a, b); }
template <typename It, typename C> void parallel_sort(It a, It b, const C &c) { std::sort(a, b, c); }
template <typename R> void parallel_sort(R &r) { std::sort(std::begin(r), std::end(r)); }
template <typename T> class enumerable_thread_specific {
    std::function<T()> make; std::vector<T> one;
  public:
    template <typename F> explicit enumerable_thread_specific(F f) : make(f) {}
    enumerable_thread_specific() : make([] { return T(); }) {}
    T &local() { if (one.empty()) one.push_back(make()); return one.front(); }
    auto begin() { return one.begin(); }
    auto end() { return one.end(); }
};
}
