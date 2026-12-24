// Stands in for OSRM's own util/mmap_file.hpp, which maps files into memory. In the browser the whole dataset is in
// memory already, and the one part OSRM insists on mapping, the leaves of its r-tree, is a stretch of it.
#pragma once
#include <boost/iostreams/device/mapped_file.hpp>

#include "util/exception.hpp"
#include "util/vector_view.hpp"

#include <cstddef>
#include <filesystem>

namespace play {
struct Leaves {
    const char* data = nullptr;
    std::size_t bytes = 0;
};
/** The leaves of the dataset that is being opened (osrm.cpp sets it). */
inline Leaves leaves;
}  // namespace play

namespace osrm::util {
template <typename T>
vector_view<const T> mmapFile(const std::filesystem::path&, boost::iostreams::mapped_file_source&) {
    return vector_view<const T>(reinterpret_cast<const T*>(play::leaves.data), play::leaves.bytes / sizeof(T));
}
template <typename T>
vector_view<T> mmapFile(const std::filesystem::path&, boost::iostreams::mapped_file&, std::size_t) {
    throw exception("no r-tree is built here");
}
}  // namespace osrm::util
