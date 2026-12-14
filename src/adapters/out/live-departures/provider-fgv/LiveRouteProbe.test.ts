import { describe, it, expect } from "bun:test";
import { LiveRouteProbe, type Timers } from "./LiveRouteProbe";
import type { LiveRoute } from "@/config/environments";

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

function fakeRouter(
  results: Partial<Record<LiveRoute, () => Promise<boolean>>>,
  current: LiveRoute,
) {
  const calls: [LiveRoute, number][] = [];
  let restored = 0;
  const router = {
    routes: Object.keys(results) as LiveRoute[],
    preferredRoute: "direct" as LiveRoute,
    currentRoute: current,
    probe: (route: LiveRoute, id: number) => {
      calls.push([route, id]);
      return results[route]!();
    },
    restorePreferredRoute: () => void restored++,
  };
  return { router, calls, restored: () => restored };
}

const config = { intervalMinutes: 5, fgvStationId: 13 };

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
    let release!: (ok: boolean) => void;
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
});
