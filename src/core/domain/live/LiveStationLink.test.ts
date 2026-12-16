import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { StationId } from "@/core/domain/station/StationId";
import { LiveStationLink } from "./LiveStationLink";

describe("LiveStationLink", () => {
  it("should create with a station id and live id", () => {
    const link = new LiveStationLink(StationId.of(TEST_NETWORK, "S1"), "10");

    expect(link.stationId.code).toBe("S1");
    expect(link.liveId).toBe("10");
  });

  it("should throw on empty liveId", () => {
    expect(() => new LiveStationLink(StationId.of(TEST_NETWORK, "S1"), "  ")).toThrow(
      InvalidArgumentError,
    );
  });

  it("should reject links whose station belongs to another network", () => {
    const links = [new LiveStationLink(StationId.of(TEST_NETWORK, "S1"), "10")];

    expect(() => LiveStationLink.assertAllIn(TEST_NETWORK, links)).not.toThrow();
    expect(() => LiveStationLink.assertAllIn(new NetworkId("other"), links)).toThrow(
      InvalidArgumentError,
    );
  });
});
