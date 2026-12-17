import { describe, it, expect } from "bun:test";
import { TimetableVersion } from "./TimetableVersion";
import { ServicePeriod } from "./ServicePeriod";
import { ServiceDate } from "@/core/domain/time/ServiceDate";
import { NetworkId } from "@/core/domain/network/NetworkId";

const version = new TimetableVersion(
  new NetworkId("metrovalencia"),
  "abc123",
  new ServicePeriod(new ServiceDate("2026-12-13"), new ServiceDate("2026-12-31")),
  { stations: 144, routes: 153, trips: 19_004 },
  new Date("2026-12-17T03:30:00Z"),
);

describe("TimetableVersion", () => {
  it("should recognise its own source file by checksum", () => {
    expect(version.isSameSourceAs("abc123")).toBe(true);
    expect(version.isSameSourceAs("def456")).toBe(false);
  });

  it("should expire within the warning window only when few service days are left", () => {
    const today = new ServiceDate("2026-12-17"); // 14 days left

    expect(version.expiresWithin(today, 14)).toBe(false);
    expect(version.expiresWithin(today, 15)).toBe(true);
  });
});
