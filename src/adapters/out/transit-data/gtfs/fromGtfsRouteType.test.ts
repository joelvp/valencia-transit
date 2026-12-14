import { describe, it, expect } from "bun:test";
import { fromGtfsRouteType } from "./fromGtfsRouteType";
import { TransportType } from "@/core/domain/network/TransportType";

describe("fromGtfsRouteType", () => {
  it("should map 0 to tram", () => {
    expect(fromGtfsRouteType("0").equals(TransportType.TRAM)).toBe(true);
  });

  it("should map 1 to metro", () => {
    expect(fromGtfsRouteType("1").equals(TransportType.METRO)).toBe(true);
  });

  it("should map 2 to train", () => {
    expect(fromGtfsRouteType("2").equals(TransportType.TRAIN)).toBe(true);
  });

  it("should map 3 to bus", () => {
    expect(fromGtfsRouteType("3").equals(TransportType.BUS)).toBe(true);
  });

  it("should default unknown types to metro", () => {
    expect(fromGtfsRouteType("99").equals(TransportType.METRO)).toBe(true);
  });
});
