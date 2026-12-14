import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { Route } from "./Route";
import { RouteId } from "./RouteId";
import { RouteStation } from "./RouteStation";
import { LineId } from "@/core/domain/line/LineId";
import { StationId } from "@/core/domain/station/StationId";
import { TransportType } from "@/core/domain/network/TransportType";

function makeRoute(routeId = "V4-114-98", lineId = "4"): Route {
  return new Route(
    new RouteId(routeId),
    LineId.of(TEST_NETWORK, lineId),
    [
      new RouteStation(StationId.of(TEST_NETWORK, "S1")),
      new RouteStation(StationId.of(TEST_NETWORK, "S2")),
    ],
    TransportType.METRO,
  );
}

describe("Route", () => {
  it("should construct with id, lineId, and stations", () => {
    const route = makeRoute();
    expect(route.id.value).toBe("V4-114-98");
    expect(route.lineId.code).toBe("4");
    expect(route.stations).toHaveLength(2);
  });

  it("should be equal to another route with the same id", () => {
    const a = makeRoute("V4-114-98", "4");
    const b = makeRoute("V4-114-98", "5");
    expect(a.equals(b)).toBe(true);
  });

  it("should not be equal to a route with a different id", () => {
    const a = makeRoute("V4-114-98");
    const b = makeRoute("V4-115-99");
    expect(a.equals(b)).toBe(false);
  });

  it("should allow an empty stations list", () => {
    const route = new Route(
      new RouteId("R1"),
      LineId.of(TEST_NETWORK, "1"),
      [],
      TransportType.METRO,
    );
    expect(route.stations).toHaveLength(0);
  });
});

describe("RouteStation", () => {
  it("should be equal to another RouteStation with the same stationId", () => {
    const a = new RouteStation(StationId.of(TEST_NETWORK, "S1"));
    const b = new RouteStation(StationId.of(TEST_NETWORK, "S1"));
    expect(a.equals(b)).toBe(true);
  });

  it("should not be equal to a RouteStation with a different stationId", () => {
    const a = new RouteStation(StationId.of(TEST_NETWORK, "S1"));
    const b = new RouteStation(StationId.of(TEST_NETWORK, "S2"));
    expect(a.equals(b)).toBe(false);
  });
});
