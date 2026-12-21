import { describe, it, expect } from "bun:test";
import { LiveRouteProbe, type Timers } from "./LiveRouteProbe";
import type { LiveRoute } from "@/config/environments";
import type { FgvOutcome } from "./FgvFailure";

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

/** A probe result: true / false (timeout), or a specific outcome. */
type ProbeResult = boolean | FgvOutcome;

function fakeRouter(
  results: Partial<Record<LiveRoute, () => Promise<ProbeResult>>>,
  current: LiveRoute,
  down = false,
) {
  const calls: [LiveRoute, number][] = [];
  const slowChecks: [LiveRoute, number, number][] = [];
  const switchedTo: LiveRoute[] = [];
  let restored = 0;
  const router = {
    routes: Object.keys(results) as LiveRoute[],
    preferredRoute: "direct" as LiveRoute,
    currentRoute: current,
    isDown: () => down,
    probe: async (route: LiveRoute, id: number): Promise<FgvOutcome> => {
      calls.push([route, id]);
      const result = await results[route]!();
      if (typeof result !== "boolean") return result;
      return result ? { ok: true } : { ok: false, reason: "timeout" };
    },
    slowCheck: async (route: LiveRoute, id: number, timeoutMs: number) =>
      void slowChecks.push([route, id, timeoutMs]),
    restorePreferredRoute: () => void restored++,
    useHealthyRoute: (route: LiveRoute) => void switchedTo.push(route),
  };
  return { router, calls, slowChecks, switchedTo, restored: () => restored };
}

const config = { intervalMinutes: 5, fgvStationId: 13, slowCheckTimeoutMs: 10_000 };

describe("LiveRouteProbe", () => {
  it("should probe every route each tick after one interval", async () => {
    const t = fakeTimers();
    const { router, calls } = fakeRouter(
      { direct: async () => true, proxy: async () => true },
      "direct",
    );
    new LiveRouteProbe(router, config, t.timers).start();

    expect(calls).toHaveLength(0);
    expect(t.delays).toEqual([300_000]);
    await t.fire();

    expect(calls).toEqual([
      ["direct", 13],
      ["proxy", 13],
    ]);
    expect(t.delays).toEqual([300_000, 300_000]);
  });

  it("should restore the preferred route when it succeeds and current differs", async () => {
    const t = fakeTimers();
    const { router, restored } = fakeRouter(
      { direct: async () => true, proxy: async () => true },
      "proxy",
    );
    new LiveRouteProbe(router, config, t.timers).start();
    await t.fire();
    expect(restored()).toBe(1);
  });

  it("should not restore when the preferred route fails or is already current", async () => {
    const t = fakeTimers();
    const failing = fakeRouter({ direct: async () => false, proxy: async () => true }, "proxy");
    new LiveRouteProbe(failing.router, config, t.timers).start();
    await t.fire();
    expect(failing.restored()).toBe(0);

    const t2 = fakeTimers();
    const current = fakeRouter({ direct: async () => true }, "direct");
    new LiveRouteProbe(current.router, config, t2.timers).start();
    await t2.fire();
    expect(current.restored()).toBe(0);
  });

  it("should not schedule the next tick until the running one finishes", async () => {
    const t = fakeTimers();
    let release!: (ok: ProbeResult) => void;
    const { router } = fakeRouter({ direct: () => new Promise((r) => (release = r)) }, "direct");
    new LiveRouteProbe(router, config, t.timers).start();

    const tick = t.fire();
    expect(t.isPending()).toBe(false);
    release(true);
    await tick;
    expect(t.isPending()).toBe(true);
  });

  it("should cancel the pending tick on stop and not reschedule after a running tick", async () => {
    const t = fakeTimers();
    const { router } = fakeRouter({ direct: async () => true }, "direct");
    const probe = new LiveRouteProbe(router, config, t.timers);
    probe.start();
    probe.stop();
    expect(t.isPending()).toBe(false);

    probe.start();
    const tick = t.fire();
    probe.stop();
    await tick;
    expect(t.isPending()).toBe(false);
  });

  it("should survive a probe that throws and keep ticking", async () => {
    const t = fakeTimers();
    const { router } = fakeRouter({ direct: () => Promise.reject(new Error("boom")) }, "direct");
    new LiveRouteProbe(router, config, t.timers).start();
    await t.fire();
    expect(t.isPending()).toBe(true);
  });

  it("should move traffic to a route that answers when the current one is declared down", async () => {
    const t = fakeTimers();
    const { router, switchedTo, restored } = fakeRouter(
      { direct: async () => false, proxy: async () => true },
      "direct",
      true,
    );
    new LiveRouteProbe(router, config, t.timers).start();
    await t.fire();
    expect(switchedTo).toEqual(["proxy"]);
    expect(restored()).toBe(0);
  });

  it("should keep the current route while it is only failing, not declared down", async () => {
    const t = fakeTimers();
    const { router, switchedTo } = fakeRouter(
      { direct: async () => false, proxy: async () => true },
      "direct",
      false,
    );
    new LiveRouteProbe(router, config, t.timers).start();
    await t.fire();
    expect(switchedTo).toEqual([]);
  });

  it("should not switch when no other route answers", async () => {
    const t = fakeTimers();
    const { router, switchedTo } = fakeRouter(
      { direct: async () => false, proxy: async () => false },
      "direct",
      true,
    );
    new LiveRouteProbe(router, config, t.timers).start();
    await t.fire();
    expect(switchedTo).toEqual([]);
  });

  it("should run a slow check after a timed-out probe only", async () => {
    const t = fakeTimers();
    const { router, slowChecks } = fakeRouter(
      {
        direct: async () => false,
        proxy: async () => ({ ok: false, reason: "http_503" }),
      },
      "direct",
    );
    new LiveRouteProbe(router, config, t.timers).start();
    await t.fire();
    expect(slowChecks).toEqual([["direct", 13, 10_000]]);
  });
});
