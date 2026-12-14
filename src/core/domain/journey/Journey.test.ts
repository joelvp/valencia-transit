import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { Journey } from "./Journey.ts";
import { StationId } from "@/core/domain/station/StationId.ts";
import { InvalidJourneyError } from "@/core/domain/error/InvalidJourneyError.ts";

describe("Journey", () => {
  it("should hold origin and destination", () => {
    const j = new Journey(StationId.of(TEST_NETWORK, "A"), StationId.of(TEST_NETWORK, "B"));
    expect(j.originId.code).toBe("A");
    expect(j.destinationId.code).toBe("B");
  });

  it("should throw when origin equals destination", () => {
    expect(
      () => new Journey(StationId.of(TEST_NETWORK, "A"), StationId.of(TEST_NETWORK, "A")),
    ).toThrow(InvalidJourneyError);
  });

  it("should be equal when both stations match", () => {
    const a = new Journey(StationId.of(TEST_NETWORK, "A"), StationId.of(TEST_NETWORK, "B"));
    expect(
      a.equals(new Journey(StationId.of(TEST_NETWORK, "A"), StationId.of(TEST_NETWORK, "B"))),
    ).toBe(true);
  });

  it("should not treat the reverse journey as equal", () => {
    const a = new Journey(StationId.of(TEST_NETWORK, "A"), StationId.of(TEST_NETWORK, "B"));
    expect(
      a.equals(new Journey(StationId.of(TEST_NETWORK, "B"), StationId.of(TEST_NETWORK, "A"))),
    ).toBe(false);
  });

  it("should parse serialised ids, returning null when malformed or equal", () => {
    expect(Journey.tryParse("test:A", "test:B")?.destinationId.code).toBe("B");
    expect(Journey.tryParse("A", "test:B")).toBeNull();
    expect(Journey.tryParse("test:A", "test:A")).toBeNull();
  });
});
