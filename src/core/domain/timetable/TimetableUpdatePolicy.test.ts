import { describe, it, expect } from "bun:test";
import { TimetableUpdatePolicy } from "./TimetableUpdatePolicy";
import { ServicePeriod } from "./ServicePeriod";
import { TimetableVersion } from "./TimetableVersion";
import { ServiceDate } from "@/core/domain/time/ServiceDate";
import { NetworkId } from "@/core/domain/network/NetworkId";

const today = new ServiceDate("2026-12-17");
const period = (from: string, to: string) =>
  new ServicePeriod(new ServiceDate(from), new ServiceDate(to));
const current = new TimetableVersion(
  new NetworkId("metrovalencia"),
  "old",
  period("2026-06-01", "2026-12-31"),
  { stations: 140, routes: 150, trips: 19_000 },
  new Date("2026-06-01T03:30:00Z"),
);
const policy = new TimetableUpdatePolicy(0.5);

describe("TimetableUpdatePolicy", () => {
  it("should accept a timetable that runs today and keeps its size", () => {
    const incoming = {
      servicePeriod: period("2026-12-13", "2027-06-30"),
      size: { stations: 144, routes: 153, trips: 18_500 },
    };

    expect(policy.problemsWith(incoming, current, today)).toEqual([]);
  });

  it("should accept a first timetable when nothing was imported yet", () => {
    const incoming = {
      servicePeriod: period("2026-12-13", "2027-06-30"),
      size: { stations: 1, routes: 1, trips: 1 },
    };

    expect(policy.problemsWith(incoming, null, today)).toEqual([]);
  });

  it("should reject a timetable that doesn't run today", () => {
    const incoming = {
      servicePeriod: period("2027-01-07", "2027-06-30"),
      size: current.size,
    };

    expect(policy.problemsWith(incoming, current, today)).toEqual([
      { type: "not_running_today", from: "2027-01-07", to: "2027-06-30" },
    ]);
  });

  it("should reject a timetable with no service at all", () => {
    expect(policy.problemsWith({ servicePeriod: null, size: current.size }, null, today)).toEqual([
      { type: "no_service" },
    ]);
  });

  it("should reject a part that dropped below the retained share", () => {
    const incoming = {
      servicePeriod: period("2026-12-13", "2027-06-30"),
      size: { stations: 140, routes: 150, trips: 9_000 },
    };

    expect(policy.problemsWith(incoming, current, today)).toEqual([
      { type: "shrunk", part: "trips", previous: 19_000, incoming: 9_000 },
    ]);
  });

  it("should reject an empty part even without a current version", () => {
    const incoming = {
      servicePeriod: period("2026-12-13", "2027-06-30"),
      size: { stations: 0, routes: 1, trips: 1 },
    };

    expect(policy.problemsWith(incoming, null, today)).toEqual([
      { type: "empty", part: "stations" },
    ]);
  });
});
