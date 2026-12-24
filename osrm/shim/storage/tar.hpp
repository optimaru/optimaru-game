// Stands in for OSRM's own storage/tar.hpp, which reads and writes its files through libarchive. Nothing here does:
// the declarations are for the headers that mention it.
#pragma once
#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <string>

namespace osrm::storage::tar {
class FileReader {
  public:
    enum FingerprintFlag { VerifyFingerprint, HasNoFingerprint };
    FileReader(const std::filesystem::path&, FingerprintFlag);
    std::uint64_t ReadElementCount64(const std::string&);
    template <typename T>
    void ReadInto(const std::string&, T&);
    template <typename T>
    void ReadInto(const std::string&, T*, std::size_t);
    template <typename T, typename Out>
    void ReadStreaming(const std::string&, Out);
};
class FileWriter {
  public:
    enum FingerprintFlag { GenerateFingerprint, HasNoFingerprint };
    FileWriter(const std::filesystem::path&, FingerprintFlag);
    void WriteElementCount64(const std::string&, std::uint64_t);
    template <typename T>
    void WriteFrom(const std::string&, const T&);
    template <typename T>
    void WriteFrom(const std::string&, const T*, std::size_t);
    template <typename T, typename In>
    void WriteStreaming(const std::string&, In, std::uint64_t);
};
}  // namespace osrm::storage::tar
