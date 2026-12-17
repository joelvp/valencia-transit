import { describe, it, expect } from "bun:test";
import { nextDailyRun } from "./nextDailyRun";

const MADRID = "Europe/Madrid";

describe("nextDailyRun", () => {
  it("should pick today's run when it is still ahead", () => {
    // 02:00 in Madrid (winter, UTC+1)
    expect(nextDailyRun(new Date("2026-12-17T01:00:00Z"), "04:30", MADRID).toISOString()).toBe(
      "2026-12-17T03:30:00.000Z",
    );
  });

  it("should pick tomorrow's run once today's has passed", () => {
    expect(nextDailyRun(new Date("2026-12-17T03:30:00Z"), "04:30", MADRID).toISOString()).toBe(
      "2026-12-18T03:30:00.000Z",
    );
  });

  it("should use the summer offset", () => {
    expect(nextDailyRun(new Date("2026-07-01T12:00:00Z"), "04:30", MADRID).toISOString()).toBe(
      "2026-07-02T02:30:00.000Z",
    );
  });

  it("should land on the local time across the spring DST change", () => {
    // Clocks go 02:00 → 03:00 on 2026-03-29
    expect(nextDailyRun(new Date("2026-03-28T12:00:00Z"), "04:30", MADRID).toISOString()).toBe(
      "2026-03-29T02:30:00.000Z",
    );
  });

  it("should land on the local time across the autumn DST change", () => {
    // Clocks go 03:00 → 02:00 on 2026-10-25
    expect(nextDailyRun(new Date("2026-10-24T12:00:00Z"), "04:30", MADRID).toISOString()).toBe(
      "2026-10-25T03:30:00.000Z",
    );
  });

  it("should roll over when the local date is ahead of UTC", () => {
    // 00:30 on the 18th in Madrid is still the 17th in UTC
    expect(nextDailyRun(new Date("2026-12-17T23:30:00Z"), "04:30", MADRID).toISOString()).toBe(
      "2026-12-18T03:30:00.000Z",
    );
  });
});
