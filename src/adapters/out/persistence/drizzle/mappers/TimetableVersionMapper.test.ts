import { describe, it, expect } from "bun:test";
import { TimetableVersionMapper } from "./TimetableVersionMapper";

const row = {
  feedId: "metrovalencia",
  checksum: "abc123",
  validFrom: "2026-12-13",
  validTo: "2027-06-30",
  stations: 144,
  routes: 153,
  trips: 19004,
  importedAt: new Date("2026-12-17T03:30:00Z"),
};

describe("TimetableVersionMapper", () => {
  it("should map a row to a version and back", () => {
    const version = TimetableVersionMapper.toDomain(row);

    expect(version.network.value).toBe("metrovalencia");
    expect(version.servicePeriod.to.value).toBe("2027-06-30");
    expect(version.size).toEqual({ stations: 144, routes: 153, trips: 19004 });
    expect(TimetableVersionMapper.toPersistence(version)).toEqual(row);
  });
});
