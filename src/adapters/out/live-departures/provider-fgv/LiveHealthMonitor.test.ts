import { describe, it, expect } from "bun:test";
import { LiveHealthMonitor } from "./LiveHealthMonitor";
import { LiveDeparturesUnavailable } from "@/core/application/event/LiveDeparturesUnavailable";
import { LiveDeparturesRecovered } from "@/core/application/event/LiveDeparturesRecovered";
import type { PublishableEvent } from "@/core/application/event/EventBus";

const FAIL = { ok: false, reason: "proxy_refused" } as const;
const OK = { ok: true } as const;

function setup() {
  const events: PublishableEvent[] = [];
  let now = Date.parse("2026-12-13T20:43:00Z");
  const monitor = new LiveHealthMonitor(
    { publish: async (event) => void events.push(event) },
    { windowMinutes: 10, minLookups: 5 },
    () => now,
  );
  return { monitor, events, advance: (minutes: number) => (now += minutes * 60_000) };
}

describe("LiveHealthMonitor", () => {
  it("should say how each route reaches FGV in its outage events", () => {
    const events: PublishableEvent[] = [];
    const monitor = new LiveHealthMonitor(
      { publish: async (event) => void events.push(event) },
      { windowMinutes: 10, minLookups: 1 },
      Date.now,
      { proxy: "relay" },
    );
    monitor.record("proxy", FAIL);
    monitor.record("direct", FAIL);

    expect(events.map((e) => (e as LiveDeparturesUnavailable).via)).toEqual(["relay", "direct"]);
    expect(monitor.viaOf("proxy")).toBe("relay");
  });

  it("should go down once the window has minLookups failures and no success", () => {
    const { monitor, events } = setup();
    for (let i = 0; i < 4; i++) monitor.record("proxy", FAIL);
    expect(events).toHaveLength(0);

    monitor.record("proxy", FAIL);

    expect(events).toHaveLength(1);
    const event = events[0] as LiveDeparturesUnavailable;
    expect(event).toBeInstanceOf(LiveDeparturesUnavailable);
    expect([event.route, event.reason, event.failures]).toEqual(["proxy", "proxy_refused", 5]);
    expect(event.since).toBe("2026-12-13T20:43:00.000Z");
    expect(monitor.isDown("proxy")).toBe(true);
  });

  it("should emit only on the transition, not on every further failure", () => {
    const { monitor, events } = setup();
    for (let i = 0; i < 12; i++) monitor.record("proxy", FAIL);
    expect(events).toHaveLength(1);
  });

  it("should not go down while the window holds a success", () => {
    const { monitor, events } = setup();
    monitor.record("proxy", OK);
    for (let i = 0; i < 10; i++) monitor.record("proxy", FAIL);
    expect(events).toHaveLength(0);
  });

  it("should recover on the first success and report how long it was down", () => {
    const { monitor, events, advance } = setup();
    for (let i = 0; i < 5; i++) monitor.record("proxy", FAIL);
    advance(14);
    monitor.record("proxy", OK);

    const recovered = events[1] as LiveDeparturesRecovered;
    expect(recovered).toBeInstanceOf(LiveDeparturesRecovered);
    expect([recovered.route, recovered.downForMinutes]).toEqual(["proxy", 14]);
    expect(monitor.isDown("proxy")).toBe(false);
  });

  it("should ignore failures older than the window", () => {
    const { monitor, events, advance } = setup();
    for (let i = 0; i < 4; i++) monitor.record("direct", FAIL);
    advance(11);
    monitor.record("direct", FAIL);
    expect(events).toHaveLength(0);
  });

  it("should track each route independently", () => {
    const { monitor, events } = setup();
    for (let i = 0; i < 5; i++) monitor.record("proxy", FAIL);
    monitor.record("direct", OK);
    expect(monitor.isDown("proxy")).toBe(true);
    expect(monitor.isDown("direct")).toBe(false);
    expect(events).toHaveLength(1);
  });

  it("should not emit recovery for a success on a route that was never down", () => {
    const { monitor, events } = setup();
    monitor.record("direct", OK);
    monitor.record("direct", FAIL);
    monitor.record("direct", OK);
    expect(events).toHaveLength(0);
  });

  it("should not emit a second recovery for further successes", () => {
    const { monitor, events } = setup();
    for (let i = 0; i < 5; i++) monitor.record("proxy", FAIL);
    monitor.record("proxy", OK);
    monitor.record("proxy", OK);
    expect(events).toHaveLength(2);
  });

  it("should be able to go down again after recovering", () => {
    const { monitor, events, advance } = setup();
    for (let i = 0; i < 5; i++) monitor.record("proxy", FAIL);
    monitor.record("proxy", OK);
    advance(11);
    for (let i = 0; i < 5; i++) monitor.record("proxy", FAIL);

    expect(events.map((e) => e.constructor)).toEqual([
      LiveDeparturesUnavailable,
      LiveDeparturesRecovered,
      LiveDeparturesUnavailable,
    ]);
    expect(monitor.isDown("proxy")).toBe(true);
  });

  it("should report the reason of the latest failure and count only in-window failures", () => {
    const { monitor, events, advance } = setup();
    monitor.record("proxy", { ok: false, reason: "network" });
    advance(11);
    for (let i = 0; i < 4; i++) monitor.record("proxy", { ok: false, reason: "network" });
    monitor.record("proxy", { ok: false, reason: "timeout" });

    const event = events[0] as LiveDeparturesUnavailable;
    expect([event.reason, event.failures]).toEqual(["timeout", 5]);
    expect(event.since).toBe("2026-12-13T20:54:00.000Z");
  });

  it("should go down when failures are spread across the window", () => {
    const { monitor, events, advance } = setup();
    for (let i = 0; i < 5; i++) {
      monitor.record("proxy", FAIL);
      advance(2);
    }
    expect(events).toHaveLength(1);
  });

  it("should let a success leave the window and then allow going down", () => {
    const { monitor, events, advance } = setup();
    monitor.record("proxy", OK);
    advance(11);
    for (let i = 0; i < 5; i++) monitor.record("proxy", FAIL);
    expect(events).toHaveLength(1);
  });

  it("should treat an outcome exactly windowMinutes old as expired", () => {
    const { monitor, events, advance } = setup();
    monitor.record("proxy", OK);
    advance(10);
    for (let i = 0; i < 5; i++) monitor.record("proxy", FAIL);
    expect(events).toHaveLength(1);
  });

  it("should report isDown false for an unknown route", () => {
    expect(setup().monitor.isDown("direct")).toBe(false);
  });

  describe("snapshot", () => {
    it("should have no data for an unseen route", () => {
      const { monitor } = setup();
      expect(monitor.snapshot("direct")).toEqual({
        state: "no_data",
        failuresInWindow: 0,
        threshold: 5,
        lastSuccessAt: null,
        lastFailureAt: null,
        lastFailureReason: null,
      });
    });

    it("should report the last success, last failure and down state", () => {
      const { monitor, advance } = setup();
      const start = Date.parse("2026-12-13T20:43:00Z");
      monitor.record("proxy", OK);
      advance(11);
      for (let i = 0; i < 5; i++) monitor.record("proxy", FAIL);

      expect(monitor.snapshot("proxy")).toEqual({
        state: "down",
        failuresInWindow: 5,
        threshold: 5,
        lastSuccessAt: new Date(start),
        lastFailureAt: new Date(start + 11 * 60_000),
        lastFailureReason: "proxy_refused",
      });
    });

    it("should be ok after a success", () => {
      const { monitor } = setup();
      monitor.record("proxy", OK);
      expect(monitor.snapshot("proxy").state).toBe("ok");
    });

    it("should be failing with the window count until the threshold is reached", () => {
      const { monitor } = setup();
      monitor.record("proxy", OK);
      for (let i = 0; i < 3; i++) monitor.record("proxy", FAIL);
      expect(monitor.snapshot("proxy")).toMatchObject({
        state: "failing",
        failuresInWindow: 3,
        threshold: 5,
      });
    });

    it("should be failing on a first-ever failure", () => {
      const { monitor } = setup();
      monitor.record("proxy", FAIL);
      expect(monitor.snapshot("proxy")).toMatchObject({ state: "failing", failuresInWindow: 1 });
    });

    it("should stay down on a failure after being declared down", () => {
      const { monitor } = setup();
      for (let i = 0; i < 6; i++) monitor.record("proxy", FAIL);
      expect(monitor.snapshot("proxy")).toMatchObject({ state: "down", failuresInWindow: 6 });
    });

    it("should not count failures that left the window", () => {
      const { monitor, advance } = setup();
      for (let i = 0; i < 3; i++) monitor.record("proxy", FAIL);
      advance(11);
      expect(monitor.snapshot("proxy").failuresInWindow).toBe(0);
    });

    it("should keep last times after the window expires and come back up on success", () => {
      const { monitor, advance } = setup();
      for (let i = 0; i < 5; i++) monitor.record("proxy", FAIL);
      advance(30);
      monitor.record("proxy", OK);

      const snap = monitor.snapshot("proxy");
      expect(snap.state).toBe("ok");
      expect(snap.lastFailureReason).toBe("proxy_refused");
    });
  });

  describe("restoreDown", () => {
    const restored = (now: number) => ({
      since: new Date(now - 30 * 60_000),
      reason: "proxy_refused" as const,
      at: new Date(now - 60_000),
    });

    it("should mark the route down without publishing", () => {
      const { monitor, events } = setup();
      monitor.restoreDown("proxy", restored(Date.parse("2026-12-13T20:43:00Z")));

      expect(monitor.snapshot("proxy").state).toBe("down");
      expect(monitor.snapshot("proxy").lastFailureReason).toBe("proxy_refused");
      expect(events).toHaveLength(0);
    });

    it("should publish Recovered with downForMinutes counted from the restored since", () => {
      const { monitor, events } = setup();
      monitor.restoreDown("proxy", restored(Date.parse("2026-12-13T20:43:00Z")));

      monitor.record("proxy", OK);

      expect(events).toHaveLength(1);
      expect((events[0] as LiveDeparturesRecovered).downForMinutes).toBe(30);
      expect(monitor.snapshot("proxy").state).toBe("ok");
    });

    it("should not publish Unavailable again on further failures", () => {
      const { monitor, events } = setup();
      monitor.restoreDown("proxy", restored(Date.parse("2026-12-13T20:43:00Z")));

      for (let i = 0; i < 6; i++) monitor.record("proxy", FAIL);

      expect(events).toHaveLength(0);
      expect(monitor.isDown("proxy")).toBe(true);
    });
  });

  describe("restoreLastFailure", () => {
    const failure = { at: new Date("2026-01-01T14:19:00Z"), reason: "timeout" as const };

    it("should show the restored failure without changing the route's health", () => {
      const { monitor, events } = setup();

      monitor.restoreLastFailure("direct", failure);

      const snap = monitor.snapshot("direct");
      expect(snap.state).toBe("no_data");
      expect(snap.lastFailureAt).toEqual(failure.at);
      expect(snap.lastFailureReason).toBe("timeout");
      expect(monitor.isDown("direct")).toBe(false);
      expect(events).toHaveLength(0);
    });

    it("should not replace a newer failure", () => {
      const { monitor } = setup();
      monitor.record("direct", FAIL);

      monitor.restoreLastFailure("direct", failure);

      expect(monitor.snapshot("direct").lastFailureAt).not.toEqual(failure.at);
    });
  });
});
