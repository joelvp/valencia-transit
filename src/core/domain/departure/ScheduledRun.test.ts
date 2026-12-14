import { describe, it, expect } from "bun:test";
import { ScheduledRun } from "./ScheduledRun";
import { LineRef } from "./LineRef";
import { LineId } from "@/core/domain/line/LineId";
import { StationId } from "@/core/domain/station/StationId";
import { Trip } from "@/core/domain/trip/Trip";
import { TripId } from "@/core/domain/trip/TripId";
import { RouteId } from "@/core/domain/route/RouteId";
import { ScheduleId } from "@/core/domain/schedule/ScheduleId";
import { PassingTime } from "@/core/domain/trip/PassingTime";
import { TimeOfDay } from "@/core/domain/shared/TimeOfDay";

const A = new StationId("A");
const B = new StationId("B");
const C = new StationId("C");
const tod = (hhmm: string) => new TimeOfDay(`${hhmm}:00`);
const trip = new Trip(
  new TripId("T"),
  new RouteId("R"),
  new ScheduleId("S"),
  [
    new PassingTime(A, tod("10:00"), tod("10:00"), 1),
    new PassingTime(B, tod("10:12"), tod("10:12"), 2),
  ],
  "Dir",
);
const line = new LineRef(new LineId("1"));

describe("ScheduledRun", () => {
  it("should build from a trip with origin and destination times", () => {
    const run = ScheduledRun.fromTrip(trip, A, B, line)!;
    expect(run.departsAt.value).toBe("10:00:00");
    expect(run.arrivesAt?.value).toBe("10:12:00");
    expect(run.line).toBe(line);
    expect(run.headsign).toBe("Dir");
    expect(run.durationMinutes()).toBe(12);
  });

  it("should have null arrival and duration when the trip misses the destination", () => {
    const run = ScheduledRun.fromTrip(trip, A, C, null)!;
    expect(run.arrivesAt).toBeNull();
    expect(run.durationMinutes()).toBeNull();
    expect(run.line).toBeNull();
  });

  it("should return null when the trip has no time at the origin", () => {
    expect(ScheduledRun.fromTrip(trip, C, B, line)).toBeNull();
  });
});
