import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect } from "bun:test";
import { Departure } from "./Departure";
import { LineRef } from "./LineRef";
import { LineId } from "@/core/domain/line/LineId";
import { LineColor } from "@/core/domain/line/LineColor";
import { TimeOfDay } from "@/core/domain/time/TimeOfDay";

const ref = (id: string) => new LineRef(LineId.of(TEST_NETWORK, id), new LineColor("FF0000"));
const make = (time: string, line: LineRef | null, headsign: string | null, now = "14:00:00") =>
  new Departure(new TimeOfDay(time), line, headsign, new TimeOfDay(now));

describe("Departure", () => {
  it("should calculate minutes remaining", () => {
    expect(make("14:30:00", ref("3"), "A").minutesRemaining).toBe(30);
  });

  it("should return zero when departure is now", () => {
    expect(make("14:30:00", ref("5"), null, "14:30:00").minutesRemaining).toBe(0);
  });

  it("should return negative when departure is in the past", () => {
    expect(make("14:00:00", ref("3"), "A", "14:30:00").minutesRemaining).toBe(-30);
  });

  it("should default durationMinutes to null and source to scheduled", () => {
    const d = make("14:30:00", ref("3"), null);
    expect(d.durationMinutes).toBeNull();
    expect(d.source).toBe("scheduled");
  });

  it("should be equal when time, line and headsign match", () => {
    expect(
      make("14:30:00", ref("3"), "A").equals(make("14:30:00", ref("3"), "A", "14:10:00")),
    ).toBe(true);
  });

  it("should not be equal when line differs", () => {
    expect(make("14:30:00", ref("3"), "A").equals(make("14:30:00", ref("5"), "A"))).toBe(false);
  });

  it("should not be equal when a line is missing on one side", () => {
    expect(make("14:30:00", ref("3"), "A").equals(make("14:30:00", null, "A"))).toBe(false);
    expect(make("14:30:00", null, "A").equals(make("14:30:00", null, "A"))).toBe(true);
  });

  it("should not be equal when headsign differs", () => {
    expect(make("14:30:00", ref("3"), "A").equals(make("14:30:00", ref("3"), "B"))).toBe(false);
    expect(make("14:30:00", ref("3"), null).equals(make("14:30:00", ref("3"), "A"))).toBe(false);
  });
});
