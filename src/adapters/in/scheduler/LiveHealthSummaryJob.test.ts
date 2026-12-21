import { describe, it, expect } from "bun:test";
import { LiveHealthSummaryJob } from "./LiveHealthSummaryJob";
import type { Timers } from "./TimetableUpdateJob";

function fakeTimers() {
  let pending: (() => Promise<void>) | undefined;
  const delays: number[] = [];
  const timers: Timers = {
    setTimeout: (fn, ms) => {
      pending = fn;
      delays.push(ms);
      return fn;
    },
    clearTimeout: () => {
      pending = undefined;
    },
  };
  return {
    timers,
    delays,
    fire: () => {
      const fn = pending;
      pending = undefined;
      return fn?.();
    },
    isPending: () => pending !== undefined,
  };
}

const schedule = { dailyAt: "23:00", timezone: "Europe/Madrid" };

describe("LiveHealthSummaryJob", () => {
  it("should run the summary at the next daily time and then every day", async () => {
    const t = fakeTimers();
    let now = new Date("2026-12-21T11:00:00Z"); // 12:00 in Madrid
    const runs: Date[] = [];
    const job = new LiveHealthSummaryJob({
      summary: { execute: async (at) => (runs.push(at), { type: "sent" }) },
      schedule,
      clock: () => now,
      timers: t.timers,
    });
    job.start();
    expect(t.delays).toEqual([11 * 3_600_000]);

    now = new Date("2026-12-21T22:00:00Z");
    await t.fire();
    expect(runs).toEqual([now]);
    expect(t.delays[1]).toBe(24 * 3_600_000);
  });

  it("should keep its schedule when the summary throws, and stop cleanly", async () => {
    const t = fakeTimers();
    const job = new LiveHealthSummaryJob({
      summary: {
        execute: async () => {
          throw new Error("db down");
        },
      },
      schedule,
      timers: t.timers,
    });
    job.start();
    await t.fire();
    expect(t.isPending()).toBe(true);
    job.stop();
    expect(t.isPending()).toBe(false);
  });
});
