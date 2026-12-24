// OSRM's r-tree holds one of these for its leaf file. There is no file here (util/mmap_file.hpp): it holds nothing.
#pragma once
namespace boost::iostreams {
struct mapped_file_source {};
struct mapped_file {};
}  // namespace boost::iostreams
