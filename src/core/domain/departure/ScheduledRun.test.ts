import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { ScheduledRun } from "./ScheduledRun";
import { LineRef } from "./LineRef";
import { LineId } from "@/core/domain/line/LineId";
import { TimeOfDay } from "@/core/domain/time/TimeOfDay";
import type { TimetableRun } from "@/core/domain/timetable/TimetableRun";

const tod = (hhmm: string) => new TimeOfDay(`${hhmm}:00`);
const run: TimetableRun = {
  departsAt: tod("10:00"),
  arrivesAt: tod("10:12"),
  routeLineId: LineId.of(TEST_NETWORK, "1"),
  headsign: "Dir",
};
const line = new LineRef(LineId.of(TEST_NETWORK, "1"));

describe("ScheduledRun", () => {
  it("should build from a timetable run and the attributed line", () => {
    const scheduled = ScheduledRun.fromTimetableRun(run, line);
    expect(scheduled.departsAt.value).toBe("10:00:00");
    expect(scheduled.arrivesAt?.value).toBe("10:12:00");
    expect(scheduled.line).toBe(line);
    expect(scheduled.headsign).toBe("Dir");
    expect(scheduled.durationMinutes()).toBe(12);
  });

  it("should carry no line when none is attributed", () => {
    expect(ScheduledRun.fromTimetableRun(run, null).line).toBeNull();
  });
});
