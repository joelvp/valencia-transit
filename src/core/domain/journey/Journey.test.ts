import { describe, it, expect } from "bun:test";
import { Journey } from "./Journey.ts";
import { StationId } from "@/core/domain/station/StationId.ts";
import { InvalidJourneyError } from "@/core/domain/error/InvalidJourneyError.ts";

describe("Journey", () => {
  it("should hold origin and destination", () => {
    const j = new Journey(new StationId("A"), new StationId("B"));
    expect(j.originId.value).toBe("A");
    expect(j.destinationId.value).toBe("B");
  });

  it("should throw when origin equals destination", () => {
    expect(() => new Journey(new StationId("A"), new StationId("A"))).toThrow(InvalidJourneyError);
  });

  it("should be equal when both stations match", () => {
    const a = new Journey(new StationId("A"), new StationId("B"));
    expect(a.equals(new Journey(new StationId("A"), new StationId("B")))).toBe(true);
  });

  it("should not treat the reverse journey as equal", () => {
    const a = new Journey(new StationId("A"), new StationId("B"));
    expect(a.equals(new Journey(new StationId("B"), new StationId("A")))).toBe(false);
  });
});
