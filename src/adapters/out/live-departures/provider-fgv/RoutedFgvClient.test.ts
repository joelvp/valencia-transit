import { describe, it, expect } from "bun:test";
import { RoutedFgvClient } from "./RoutedFgvClient";
import type { FgvOutcome } from "./FgvFailure";
import { FgvApiError } from "./FgvApiError";
import { LiveRouteSwitched } from "@/core/application/event/LiveRouteSwitched";
import { LiveSlowCheckCompleted } from "@/core/application/event/LiveSlowCheckCompleted";
import type { PublishableEvent } from "@/core/application/event/EventBus";
import type { FgvPrevisionResponse } from "./FgvApiClient";
import { LiveHealthMonitor } from "./LiveHealthMonitor";

const RESPONSE: FgvPrevisionResponse = { previsiones: [] };
const proxyRefused = () =>
  Object.assign(new Error("Proxy refused to open a tunnel: 502 Bad Gateway"), {
    code: "ERR_PROXY_TUNNEL",
  });

function fakeClient(behaviour: () => Promise<FgvPrevisionResponse>) {
  const signals: AbortSignal[] = [];
  return {
    signals,
    primeSession: async () => {},
    fetchPrevisiones: (_id: number, deadline?: AbortSignal) => {
      if (deadline) signals.push(deadline);
      return behaviour();
    },
  };
}

function setup(
  direct: ReturnType<typeof fakeClient>,
  proxy: ReturnType<typeof fakeClient> | undefined,
  startRoute: "direct" | "proxy" = "direct",
  timeoutMs = 1000,
) {
  const events: PublishableEvent[] = [];
  const eventBus = { publish: async (event: PublishableEvent) => void events.push(event) };
  const recorded: [string, FgvOutcome][] = [];
  const monitor = {
    record: (route: string, outcome: FgvOutcome) => void recorded.push([route, outcome]),
    viaOf: (route: string) => (route === "direct" ? "direct" : "relay"),
    snapshot: () => ({
      state: "ok" as const,
      failuresInWindow: 0,
      threshold: 5,
      lastSuccessAt: null,
      lastFailureAt: null,
      lastFailureReason: null,
    }),
  };
  const client = new RoutedFgvClient(
    {
      clients: { direct, ...(proxy ? { proxy } : {}) },
      startRoute,
      preferredRoute: "direct",
      timeoutMs,
    },
    monitor,
    eventBus,
  );
  return { client, events, recorded };
}

describe("RoutedFgvClient", () => {
  it("should use the caller's deadline instead of its own when given", async () => {
    const direct = fakeClient(async () => RESPONSE);
    const { client } = setup(direct, undefined);
    const deadline = AbortSignal.timeout(5000);

    await client.fetchPrevisiones(78, deadline);

    expect(direct.signals).toEqual([deadline]);
  });

  it("should use the start route and not switch while it answers", async () => {
    const direct = fakeClient(async () => RESPONSE);
    const proxy = fakeClient(async () => RESPONSE);
    const { client, events } = setup(direct, proxy);

    await client.fetchPrevisiones(78);

    expect(direct.signals).toHaveLength(1);
    expect(proxy.signals).toHaveLength(0);
    expect(events).toHaveLength(0);
  });

  it("should retry on the other route with the same deadline, stick to it and emit a switch", async () => {
    const direct = fakeClient(async () => RESPONSE);
    const proxy = fakeClient(async () => Promise.reject(proxyRefused()));
    const { client, events } = setup(direct, proxy, "proxy");

    await client.fetchPrevisiones(78);

    expect(client.currentRoute).toBe("direct");
    expect(proxy.signals[0]).toBe(direct.signals[0]!);
    const event = events[0] as LiveRouteSwitched;
    expect(event).toBeInstanceOf(LiveRouteSwitched);
    expect([event.from, event.to, event.reason]).toEqual(["proxy", "direct", "proxy_refused"]);

    await client.fetchPrevisiones(78);
    expect(proxy.signals).toHaveLength(1);
    expect(events).toHaveLength(1);
  });

  it("should not switch on FGV http errors or timeouts", async () => {
    for (const error of [new FgvApiError("x", 500), new DOMException("t", "TimeoutError")]) {
      const direct = fakeClient(() => Promise.reject(error));
      const proxy = fakeClient(async () => RESPONSE);
      const { client, events } = setup(direct, proxy);

      await expect(client.fetchPrevisiones(78)).rejects.toBe(error);
      expect(proxy.signals).toHaveLength(0);
      expect(events).toHaveLength(0);
    }
  });

  it("should not fail over when only one route is configured", async () => {
    const direct = fakeClient(() => Promise.reject(proxyRefused()));
    const { client, events } = setup(direct, undefined);
    await expect(client.fetchPrevisiones(78)).rejects.toThrow("Proxy refused");
    expect(events).toHaveLength(0);
  });

  it("should report each outcome to the monitor under its route", async () => {
    const direct = fakeClient(async () => RESPONSE);
    const proxy = fakeClient(() => Promise.reject(proxyRefused()));
    const { client, recorded } = setup(direct, proxy, "proxy");

    await client.fetchPrevisiones(78);

    expect(recorded).toEqual([
      ["proxy", { ok: false, reason: "proxy_refused" }],
      ["direct", { ok: true }],
    ]);
  });

  it("should return to the preferred route on request", async () => {
    const direct = fakeClient(async () => RESPONSE);
    const proxy = fakeClient(async () => RESPONSE);
    const { client, events } = setup(direct, proxy, "proxy");

    client.restorePreferredRoute();

    expect(client.currentRoute).toBe("direct");
    expect((events[0] as LiveRouteSwitched).reason).toBe("preferred_restored");
  });

  it("should fail over from direct to proxy on a network error", async () => {
    const direct = fakeClient(() =>
      Promise.reject(Object.assign(new Error("refused"), { code: "ECONNREFUSED" })),
    );
    const proxy = fakeClient(async () => RESPONSE);
    const { client, events } = setup(direct, proxy);

    await expect(client.fetchPrevisiones(78)).resolves.toBe(RESPONSE);

    expect(client.currentRoute).toBe("proxy");
    const event = events[0] as LiveRouteSwitched;
    expect([event.from, event.to, event.reason]).toEqual(["direct", "proxy", "network"]);
  });

  it("should throw the original error and not switch when the failover also fails", async () => {
    const direct = fakeClient(() => Promise.reject(proxyRefused()));
    const second = new FgvApiError("x", 500);
    const proxy = fakeClient(() => Promise.reject(second));
    const { client, events, recorded } = setup(direct, proxy);

    await expect(client.fetchPrevisiones(78)).rejects.toBe(second);

    expect(client.currentRoute).toBe("direct");
    expect(events).toHaveLength(0);
    expect(recorded).toEqual([
      ["direct", { ok: false, reason: "proxy_refused" }],
      ["proxy", { ok: false, reason: "http_500" }],
    ]);
  });

  it("should not retry when the shared deadline has already aborted", async () => {
    const direct = fakeClient(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      throw proxyRefused();
    });
    const proxy = fakeClient(async () => RESPONSE);
    const { client, events } = setup(direct, proxy, "direct", 5);

    await expect(client.fetchPrevisiones(78)).rejects.toThrow("Proxy refused");

    expect(proxy.signals).toHaveLength(0);
    expect(events).toHaveLength(0);
    expect(client.currentRoute).toBe("direct");
  });

  it("should not fail over on a non-connection error from the second route either", async () => {
    const direct = fakeClient(async () => RESPONSE);
    const proxy = fakeClient(() => Promise.reject(new FgvApiError("x", 503)));
    const { client, events } = setup(direct, proxy, "proxy");

    await expect(client.fetchPrevisiones(78)).rejects.toBeInstanceOf(FgvApiError);
    expect(direct.signals).toHaveLength(0);
    expect(events).toHaveLength(0);
  });

  it("should record a timeout under its route without switching", async () => {
    const direct = fakeClient(() => Promise.reject(new DOMException("t", "TimeoutError")));
    const { client, recorded } = setup(
      direct,
      fakeClient(async () => RESPONSE),
    );
    await expect(client.fetchPrevisiones(78)).rejects.toBeDefined();
    expect(recorded).toEqual([["direct", { ok: false, reason: "timeout" }]]);
  });

  it("should do nothing when restoring the preferred route while already on it", () => {
    const { client, events } = setup(
      fakeClient(async () => RESPONSE),
      fakeClient(async () => RESPONSE),
    );
    client.restorePreferredRoute();
    expect(client.currentRoute).toBe("direct");
    expect(events).toHaveLength(0);
  });

  it("should not switch to a preferred route that has no client", () => {
    const events: PublishableEvent[] = [];
    const client = new RoutedFgvClient(
      {
        clients: { proxy: fakeClient(async () => RESPONSE) },
        startRoute: "proxy",
        preferredRoute: "direct",
        timeoutMs: 1000,
      },
      {
        record: () => {},
        viaOf: () => "relay" as const,
        snapshot: () => ({
          state: "ok" as const,
          failuresInWindow: 0,
          threshold: 5,
          lastSuccessAt: null,
          lastFailureAt: null,
          lastFailureReason: null,
        }),
      },
      { publish: async (event) => void events.push(event) },
    );
    client.restorePreferredRoute();
    expect(client.currentRoute).toBe("proxy");
    expect(events).toHaveLength(0);
  });

  it("should send traffic through the restored route afterwards", async () => {
    const direct = fakeClient(async () => RESPONSE);
    const proxy = fakeClient(async () => RESPONSE);
    const { client } = setup(direct, proxy, "proxy");
    client.restorePreferredRoute();

    await client.fetchPrevisiones(78);

    expect(direct.signals).toHaveLength(1);
    expect(proxy.signals).toHaveLength(0);
  });

  it("should fail over session priming the same way as lookups", async () => {
    const primed: string[] = [];
    const direct = {
      ...fakeClient(async () => RESPONSE),
      primeSession: async () => void primed.push("direct"),
    };
    const proxy = {
      ...fakeClient(async () => RESPONSE),
      primeSession: async () => {
        primed.push("proxy");
        throw proxyRefused();
      },
    };
    const { client, events, recorded } = setup(direct, proxy, "proxy");

    await client.primeSession();

    expect(primed).toEqual(["proxy", "direct"]);
    expect(client.currentRoute).toBe("direct");
    expect((events[0] as LiveRouteSwitched).reason).toBe("proxy_refused");
    expect(recorded).toEqual([
      ["proxy", { ok: false, reason: "proxy_refused" }],
      ["direct", { ok: true }],
    ]);
  });

  it("should probe one route without failover, recording the outcome", async () => {
    const direct = fakeClient(async () => {
      throw proxyRefused();
    });
    const proxy = fakeClient(async () => RESPONSE);
    const { client, events, recorded } = setup(direct, proxy);

    expect(await client.probe("direct", 13)).toEqual({ ok: false, reason: "proxy_refused" });
    expect(await client.probe("proxy", 13)).toEqual({ ok: true });

    expect(direct.signals).toHaveLength(1);
    expect(proxy.signals).toHaveLength(1);
    expect(client.currentRoute).toBe("direct");
    expect(events).toHaveLength(0);
    expect(recorded).toEqual([
      ["direct", { ok: false, reason: "proxy_refused" }],
      ["proxy", { ok: true }],
    ]);
  });

  it("should list configured routes and restore the preferred one", async () => {
    const { client, events } = setup(
      fakeClient(async () => RESPONSE),
      fakeClient(async () => RESPONSE),
      "proxy",
    );
    expect(client.routes.sort()).toEqual(["direct", "proxy"]);
    client.restorePreferredRoute();
    expect(client.currentRoute).toBe("direct");
    expect((events[0] as LiveRouteSwitched).reason).toBe("preferred_restored");
  });

  it("should move to a healthy route unless one is forced", async () => {
    const { client, events } = setup(
      fakeClient(async () => RESPONSE),
      fakeClient(async () => RESPONSE),
    );
    client.useHealthyRoute("proxy");
    expect(client.currentRoute).toBe("proxy");
    expect((events[0] as LiveRouteSwitched).reason).toBe("current_down");

    client.setMode("direct");
    client.useHealthyRoute("proxy");
    expect(client.currentRoute).toBe("direct");
  });

  it("should publish how long a slow check took, without touching route health", async () => {
    const { client, events, recorded } = setup(
      fakeClient(async () => RESPONSE),
      fakeClient(async () => {
        throw new DOMException("timed out", "TimeoutError");
      }),
    );
    await client.slowCheck("direct", 13, 10_000);
    await client.slowCheck("proxy", 13, 10_000);

    const [answered, silent] = events as LiveSlowCheckCompleted[];
    expect(answered!.route).toBe("direct");
    expect(answered!.answeredInMs).toBeGreaterThanOrEqual(0);
    expect(answered!.timeoutMs).toBe(10_000);
    expect(silent!.route).toBe("proxy");
    expect(silent!.answeredInMs).toBeNull();
    expect(recorded).toEqual([]);
  });

  describe("setMode", () => {
    const ok = () => fakeClient(async () => RESPONSE);

    it("should force a route, publish one manual switch and report the mode", () => {
      const { client, events } = setup(ok(), ok());

      expect(client.setMode("proxy")).toEqual({ ok: true });
      expect(client.setMode("proxy")).toEqual({ ok: true });

      expect(client.currentRoute).toBe("proxy");
      expect(client.status()).toMatchObject({
        current: "proxy",
        preferred: "direct",
        mode: "proxy",
      });
      expect(events).toHaveLength(1);
      const event = events[0] as LiveRouteSwitched;
      expect([event.from, event.to, event.reason]).toEqual(["direct", "proxy", "manual"]);
    });

    it("should refuse a route that has no client and keep the current state", () => {
      const { client, events } = setup(ok(), undefined);

      expect(client.setMode("proxy")).toEqual({ ok: false, reason: "route_unavailable" });

      expect(client.status().mode).toBe("auto");
      expect(events).toHaveLength(0);
    });

    it("should not fail over while forced", async () => {
      const direct = fakeClient(() => Promise.reject(proxyRefused()));
      const proxy = ok();
      const { client, events } = setup(direct, proxy);
      client.setMode("direct");

      await expect(client.fetchPrevisiones(78)).rejects.toThrow("Proxy refused");

      expect(proxy.signals).toHaveLength(0);
      expect(events).toHaveLength(0);
    });

    it("should not restore the preferred route while forced", () => {
      const { client } = setup(ok(), ok(), "proxy");
      client.setMode("proxy");

      client.restorePreferredRoute();

      expect(client.currentRoute).toBe("proxy");
    });

    it("should re-enable failover and restore on auto without switching by itself", async () => {
      const direct = ok();
      const proxy = fakeClient(() => Promise.reject(proxyRefused()));
      const { client, events } = setup(direct, proxy);
      client.setMode("proxy");
      client.setMode("auto");

      expect(client.status().mode).toBe("auto");
      expect(client.currentRoute).toBe("proxy");
      await client.fetchPrevisiones(78);
      expect(client.currentRoute).toBe("direct");
      expect((events.at(-1) as LiveRouteSwitched).reason).toBe("proxy_refused");
    });
  });

  it("should pass the monitor snapshot through in the status", () => {
    const { client } = setup(
      fakeClient(async () => RESPONSE),
      fakeClient(async () => RESPONSE),
    );
    expect(client.status().routes[0]).toMatchObject({
      route: "direct",
      via: "direct",
      state: "ok",
      failuresInWindow: 0,
      threshold: 5,
    });
  });

  it("should list each configured route with its monitor snapshot in the status", () => {
    const { client } = setup(
      fakeClient(async () => RESPONSE),
      fakeClient(async () => RESPONSE),
    );
    expect(
      client
        .status()
        .routes.map((r) => r.route)
        .sort(),
    ).toEqual(["direct", "proxy"]);
  });

  it("should report down only after the monitor confirms the outage, and up after a success", async () => {
    let fail = true;
    const direct = fakeClient(async () => {
      if (fail) throw new FgvApiError("timeout", 0);
      return RESPONSE;
    });
    const eventBus = { publish: async () => {} };
    const monitor = new LiveHealthMonitor(eventBus, { windowMinutes: 15, minLookups: 3 });
    const client = new RoutedFgvClient(
      { clients: { direct }, startRoute: "direct", preferredRoute: "direct", timeoutMs: 1000 },
      monitor,
      eventBus,
    );

    const downAfter: boolean[] = [];
    for (let i = 0; i < 3; i++) {
      await client.fetchPrevisiones(78).catch(() => {});
      downAfter.push(client.isDown());
    }
    fail = false;
    await client.fetchPrevisiones(78);

    expect(downAfter).toEqual([false, false, true]);
    expect(client.isDown()).toBe(false);
  });
});
