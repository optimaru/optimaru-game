// OSRM's query side as a WebAssembly module: a road network that is opened from one packed file (osrm/map.py writes
// it), a table of travel times between places, and the way along the roads from one place to the next.
//
// Everything that answers a question is OSRM's own code, unmodified: finding the road beside a place, the table and
// the route on the contraction hierarchy, the side of the road a car has to arrive on. What is not used is left out:
// reading files, shared memory, matching, tiles, the server. The places of a call are given as longitude, latitude in
// millionths of a degree (OSRM's own fixed point), so no rounding happens on the way in.
#include "engine/algorithm.hpp"
#include "engine/api/route_parameters.hpp"
#include "engine/api/table_parameters.hpp"
#include "engine/datafacade.hpp"
#include "engine/datafacade/contiguous_block_allocator.hpp"
#include "engine/datafacade/contiguous_internalmem_datafacade.hpp"
#include "engine/datafacade_factory.hpp"
#include "engine/plugins/table.hpp"
#include "engine/plugins/viaroute.hpp"
#include "engine/routing_algorithms.hpp"
#include "engine/search_engine_data.hpp"
#include "engine/status.hpp"
#include "storage/shared_data_index.hpp"
#include "util/json_container.hpp"
#include "util/mmap_file.hpp"

#include <emscripten/bind.h>
#include <emscripten/val.h>

#include <cstdint>
#include <cstring>
#include <memory>
#include <optional>
#include <sstream>
#include <stdexcept>
#include <string>
#include <utility>
#include <variant>
#include <vector>

namespace {

using emscripten::val;
namespace engine = osrm::engine;
namespace json = osrm::util::json;
using CH = engine::routing_algorithms::ch::Algorithm;

/** The first line of a packed file: the OSRM release that prepared it. */
constexpr const char* kFormat = "osrm-play 1 " PLAY_OSRM_VERSION;
constexpr const char* kLeaves = "leaves";
constexpr const char* kLeafPath = "/common/rtree/file_index_path";

/** The blocks of a dataset, all in one stretch of memory. */
class Dataset final : public engine::datafacade::ContiguousBlockAllocator {
  public:
    explicit Dataset(std::vector<std::uint64_t> memory_, std::size_t bytes) : memory(std::move(memory_)) {
        char* base = reinterpret_cast<char*>(memory.data());
        // The head: the format, the number of bytes of the head, then "name entries bytes offset" per block.
        const std::string_view all(base, bytes);
        const auto end = all.find("\n\n");
        if (end == std::string_view::npos) throw std::runtime_error("this is no packed road network");
        std::istringstream head(std::string(all.substr(0, end)));
        std::string line;
        std::getline(head, line);
        if (line != kFormat) throw std::runtime_error("the road network was packed for another release: " + line);

        auto layout = std::make_unique<osrm::storage::TarDataLayout>();
        std::string name;
        std::uint64_t entries = 0, size = 0, offset = 0;
        while (head >> name >> entries >> size >> offset) {
            if (offset % 64 != 0 || offset + size > bytes) throw std::runtime_error("a block lies outside: " + name);
            if (name == kLeaves) {
                play::leaves = {base + offset, static_cast<std::size_t>(size)};
            } else {
                layout->SetBlock(name, osrm::storage::Block{entries, size, offset});
            }
        }
        // OSRM asks for the path of the leaves; what it opens is play::leaves whatever the path says.
        layout->SetBlock(kLeafPath, osrm::storage::Block{1, 1, end});
        base[end] = '\0';

        std::vector<osrm::storage::SharedDataIndex::AllocatedRegion> regions;
        regions.push_back({base, std::move(layout)});
        index = osrm::storage::SharedDataIndex{std::move(regions)};
    }
    const osrm::storage::SharedDataIndex& GetIndex() override { return index; }

  private:
    std::vector<std::uint64_t> memory;
    osrm::storage::SharedDataIndex index;
};

const json::Value& field(const json::Object& object, const char* name) {
    const auto found = object.values.find(name);
    if (found == object.values.end()) throw std::runtime_error(std::string("no ") + name + " in the answer");
    return found->second;
}
const json::Array& array(const json::Value& value) { return std::get<json::Array>(value); }
double number(const json::Value& value) { return std::get<json::Number>(value).value; }

/** Runs a call; what goes wrong in it arrives in JavaScript as an Error with the message, not as a bare exception. */
template <typename Call>
auto guarded(Call&& call) -> decltype(call()) {
    std::string message;
    try {
        return call();
    } catch (const std::exception& problem) {
        message = problem.what();
    }
    val::global("Error").new_(message).throw_();
}

class Roads {
  public:
    explicit Roads(const val& packed) {
        guarded([&] { open(packed); });
    }

    void open(const val& packed) {
        const auto bytes = packed["length"].as<std::size_t>();
        std::vector<std::uint64_t> memory(bytes / 8 + 1);
        val view(emscripten::typed_memory_view(bytes, reinterpret_cast<std::uint8_t*>(memory.data())));
        view.call<void>("set", packed);
        facades = engine::DataFacadeFactory<engine::DataFacade, CH>(
            std::make_shared<Dataset>(std::move(memory), bytes));
    }

    /**
     * Seconds from every place to every place, row by row; -1 where there is no way. `places` is longitude, latitude
     * per place, in millionths of a degree. With `curb` a car leaves and arrives on the side of the road the place is on.
     */
    val table(const val& places, bool curb) {
        return guarded([&] { return askTable(places, curb); });
    }

    val askTable(const val& places, bool curb) {
        engine::api::TableParameters parameters;
        fill(parameters, places, curb);
        const json::Object answer = ask(tables, parameters);
        const auto& rows = array(field(answer, "durations")).values;
        std::vector<double> seconds;
        seconds.reserve(rows.size() * rows.size());
        for (const auto& row : rows) {
            for (const auto& cell : array(row).values) {
                seconds.push_back(std::holds_alternative<json::Null>(cell) ? -1 : number(cell));
            }
        }
        return val::global("Float64Array").new_(val(emscripten::typed_memory_view(seconds.size(), seconds.data())));
    }

    /**
     * The way through the places in their order: { seconds, metres, line }, with `line` longitude, latitude per point of
     * the road, in degrees. Null when there is none.
     */
    val route(const val& places, bool curb) {
        return guarded([&] { return askRoute(places, curb); });
    }

    val askRoute(const val& places, bool curb) {
        engine::api::RouteParameters parameters;
        fill(parameters, places, curb);
        parameters.geometries = engine::api::RouteParameters::GeometriesType::GeoJSON;
        parameters.overview = engine::api::RouteParameters::OverviewType::Full;
        engine::api::ResultT result = json::Object();
        if (routes.HandleRequest(algorithms(parameters), parameters, result) != engine::Status::Ok) return val::null();
        const auto& found = std::get<json::Object>(array(field(std::get<json::Object>(result), "routes")).values.at(0));
        std::vector<double> line;
        for (const auto& point : array(field(std::get<json::Object>(field(found, "geometry")), "coordinates")).values) {
            for (const auto& part : array(point).values) line.push_back(number(part));
        }
        val answer = val::object();
        answer.set("seconds", number(field(found, "duration")));
        answer.set("metres", number(field(found, "distance")));
        answer.set("line", val::global("Float64Array").new_(val(emscripten::typed_memory_view(line.size(), line.data()))));
        return answer;
    }

    /** Where on its road each place lies, as the table takes it: longitude, latitude in degrees, metres away. */
    val nearest(const val& places, bool curb) {
        return guarded([&] { return askNearest(places, curb); });
    }

    val askNearest(const val& places, bool curb) {
        engine::api::TableParameters parameters;
        fill(parameters, places, curb);
        const json::Object answer = ask(tables, parameters);
        std::vector<double> found;
        for (const auto& value : array(field(answer, "sources")).values) {
            const auto& waypoint = std::get<json::Object>(value);
            for (const auto& part : array(field(waypoint, "location")).values) found.push_back(number(part));
            found.push_back(number(field(waypoint, "distance")));
        }
        return val::global("Float64Array").new_(val(emscripten::typed_memory_view(found.size(), found.data())));
    }

  private:
    static void fill(engine::api::BaseParameters& parameters, const val& places, bool curb) {
        const auto numbers = emscripten::convertJSArrayToNumberVector<std::int32_t>(places);
        if (numbers.size() < 4 || numbers.size() % 2 != 0) throw std::runtime_error("two places at least");
        for (std::size_t i = 0; i < numbers.size(); i += 2) {
            parameters.coordinates.emplace_back(osrm::util::FixedLongitude{numbers[i]},
                                                osrm::util::FixedLatitude{numbers[i + 1]});
        }
        if (curb) parameters.approaches.assign(parameters.coordinates.size(), engine::Approach::CURB);
        parameters.generate_hints = false;
    }
    engine::RoutingAlgorithms<CH> algorithms(const engine::api::BaseParameters& parameters) {
        return engine::RoutingAlgorithms<CH>{heaps, facades.Get(parameters)};
    }
    template <typename Plugin, typename Parameters>
    json::Object ask(const Plugin& plugin, const Parameters& parameters) {
        engine::api::ResultT result = json::Object();
        const auto status = plugin.HandleRequest(algorithms(parameters), parameters, result);
        auto& answer = std::get<json::Object>(result);
        if (status != engine::Status::Ok) {
            const auto message = answer.values.find("message");
            throw std::runtime_error(message == answer.values.end() ? "no answer"
                                                                    : std::get<json::String>(message->second).value);
        }
        return std::move(answer);
    }

    engine::DataFacadeFactory<engine::DataFacade, CH> facades;
    engine::SearchEngineData<CH> heaps;
    engine::plugins::TablePlugin tables{-1, std::nullopt};
    engine::plugins::ViaRoutePlugin routes{-1, 0, std::nullopt};
};

}  // namespace

EMSCRIPTEN_BINDINGS(osrm) {
    emscripten::class_<Roads>("Roads")
        .constructor<const val&>()
        .function("table", &Roads::table)
        .function("route", &Roads::route)
        .function("nearest", &Roads::nearest);
}
