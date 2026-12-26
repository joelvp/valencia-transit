import { describe, it, expect, mock } from "bun:test";
import {
  LiveRetryScheduler,
  type RetryAttempt,
  type RetryAttemptInfo,
  type RetryOutcome,
  type Timers,
} from "./LiveRetryScheduler";

const CONFIG = {
  firstIntervalSeconds: 10,
  intervalSeconds: 30,
  maxAttempts: 3,
  notYetIntervalSeconds: 60,
  notYetMaxAttempts: 4,
  maxConcurrent: 2,
};

function makeTimers() {
  const pending = new Map<number, { fn: () => Promise<void>; ms: number }>();
  let nextId = 1;
  const timers: Timers = {
    setTimeout: (fn, ms) => {
      const id = nextId++;
      pending.set(id, { fn, ms });
      return id;
    },
    clearTimeout: (handle) => void pending.delete(handle as number),
  };
  return {
    timers,
    pending,
    /** Fires the earliest scheduled timer and waits for its attempt to finish. */
    async fire() {
      const [id, timer] = [...pending.entries()][0]!;
      pending.delete(id);
      await timer.fn();
    },
  };
}

function makeScheduler(isLive: (id: string) => Promise<boolean> = async () => true) {
  const clock = makeTimers();
  const scheduler = new LiveRetryScheduler(CONFIG, isLive, clock.timers);
  return { scheduler, clock };
}

describe("LiveRetryScheduler", () => {
  it("should schedule the first attempt soon after a failed lookup", () => {
    const { scheduler, clock } = makeScheduler();

    scheduler.start(1, async () => "pending");

    expect([...clock.pending.values()].map((t) => t.ms)).toEqual([10_000]);
  });

  it("should stop retrying once an attempt reports done", async () => {
    const { scheduler, clock } = makeScheduler();
    const attempt = mock<RetryAttempt>(async () => "done");

    scheduler.start(1, attempt);
    await clock.fire();

    expect(attempt).toHaveBeenCalledTimes(1);
    expect(clock.pending.size).toBe(0);
  });

  it("should keep retrying while pending, numbering attempts and flagging the last one", async () => {
    const { scheduler, clock } = makeScheduler();
    const seen: [number, boolean][] = [];

    scheduler.start(1, async ({ attempt, isLast }) => {
      seen.push([attempt, isLast("pending")]);
      return "pending";
    });
    await clock.fire();
    await clock.fire();
    await clock.fire();

    expect(seen).toEqual([
      [1, false],
      [2, false],
      [3, true],
    ]);
    expect(clock.pending.size).toBe(0);
  });

  it("should check again soon and then less often when the source answered without the trains", async () => {
    const { scheduler, clock } = makeScheduler();
    const outcomes: RetryOutcome[] = ["not_yet", "pending", "done"];
    const waits = () => [...clock.pending.values()].map((t) => t.ms);

    scheduler.start(1, async () => outcomes.shift()!, "not_yet");
    expect(waits()).toEqual([30_000]);
    await clock.fire();
    expect(waits()).toEqual([60_000]);
    await clock.fire();
    expect(waits()).toEqual([30_000]);
  });

  it("should count failures and answers without the trains against separate limits", async () => {
    const { scheduler, clock } = makeScheduler();
    const outcomes: RetryOutcome[] = [
      "pending",
      "not_yet",
      "not_yet",
      "not_yet",
      "pending",
      "not_yet",
    ];
    const attempt = mock<RetryAttempt>(async () => outcomes.shift()!);

    scheduler.start(1, attempt);
    while (clock.pending.size > 0) await clock.fire();

    expect(attempt).toHaveBeenCalledTimes(6);
  });

  it("should cancel the previous retry of a chat when a new one starts", async () => {
    const { scheduler, clock } = makeScheduler();
    const first = mock<RetryAttempt>(async () => "pending");
    const second = mock<RetryAttempt>(async () => "done");

    scheduler.start(1, first);
    scheduler.start(1, second);
    await clock.fire();

    expect(clock.pending.size).toBe(0);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("should cancel a retry explicitly", () => {
    const { scheduler, clock } = makeScheduler();

    scheduler.start(1, async () => "pending");
    scheduler.cancel(1);

    expect(clock.pending.size).toBe(0);
  });

  it("should ignore cancelling a chat without a retry", () => {
    const { scheduler } = makeScheduler();

    expect(() => scheduler.cancel(99)).not.toThrow();
  });

  it("should tell an in-flight attempt that it was cancelled and not reschedule", async () => {
    const { scheduler, clock } = makeScheduler();
    let info: RetryAttemptInfo | undefined;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));

    scheduler.start(1, async (i) => {
      info = i;
      await gate;
      return "pending";
    });
    const firing = clock.fire();
    scheduler.cancel(1);
    release();
    await firing;

    expect(info!.isCancelled()).toBe(true);
    expect(clock.pending.size).toBe(0);
  });

  it("should not start beyond maxConcurrent", async () => {
    const { scheduler, clock } = makeScheduler();

    scheduler.start(1, async () => "pending");
    scheduler.start(2, async () => "pending");
    expect(await scheduler.canStart("S1")).toBe(false);
    scheduler.start(3, async () => "pending");

    expect(clock.pending.size).toBe(2);
  });

  it("should free its slot when a retry finishes", async () => {
    const { scheduler, clock } = makeScheduler();
    scheduler.start(1, async () => "done");
    scheduler.start(2, async () => "pending");

    await clock.fire();

    expect(await scheduler.canStart("S1")).toBe(true);
  });

  it("should not allow retrying when live is unavailable for the origin", async () => {
    const { scheduler } = makeScheduler(async (id) => id === "LINKED");

    expect(await scheduler.canStart("LINKED")).toBe(true);
    expect(await scheduler.canStart("OTHER")).toBe(false);
  });

  it("should not allow retrying when the availability check fails", async () => {
    const { scheduler } = makeScheduler(async () => {
      throw new Error("db down");
    });

    expect(await scheduler.canStart("S1")).toBe(false);
  });

  it("should stop and free the slot when an attempt throws", async () => {
    const { scheduler, clock } = makeScheduler();

    scheduler.start(1, async () => {
      throw new Error("message deleted");
    });
    await clock.fire();

    expect(clock.pending.size).toBe(0);
    expect(await scheduler.canStart("S1")).toBe(true);
  });

  it("should clear every pending timer on stop", () => {
    const { scheduler, clock } = makeScheduler();
    scheduler.start(1, async () => "pending");
    scheduler.start(2, async () => "pending");

    scheduler.stop();

    expect(clock.pending.size).toBe(0);
  });

  it("should use the real timers by default", () => {
    const scheduler = new LiveRetryScheduler(CONFIG, async () => true);

    scheduler.start(1, async () => "done");
    scheduler.stop();
  });
});
