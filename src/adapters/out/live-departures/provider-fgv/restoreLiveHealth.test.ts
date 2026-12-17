import { describe, it, expect } from "bun:test";
import { restoreLiveHealth } from "./restoreLiveHealth";
import { LiveHealthMonitor } from "./LiveHealthMonitor";
import type { PublishableEvent } from "@/core/application/event/EventBus";
import type { SystemEventRepository } from "@/core/application/event/SystemEventRepository";
import { StoredSystemEvent } from "@/core/application/event/StoredSystemEvent";
import { ApplicationEventType } from "@/core/application/event/ApplicationEventType";
import type { LiveRoute } from "@/config/environments";
import type { LiveRouteVia } from "./LiveRouteControl";

function stored(type: ApplicationEventType, body: Record<string, unknown>) {
  return new StoredSystemEvent(
    1,
    type,
    new Date("2026-12-14T11:20:19Z"),
    body,
    "proxy",
    "live_route",
    null,
  );
}

const UNAVAILABLE = stored(ApplicationEventType.LIVE_DEPARTURES_UNAVAILABLE, {
  route: "proxy",
  since: "2026-12-14T11:20:18.764Z",
  reason: "proxy_refused",
  failures: 3,
});

function setup(
  latestFor: (route: string) => StoredSystemEvent | null | Error,
  vias: Partial<Record<LiveRoute, LiveRouteVia>> = {},
) {
  const published: PublishableEvent[] = [];
  const monitor = new LiveHealthMonitor(
    { publish: async (e) => void published.push(e) },
    { windowMinutes: 10, minLookups: 3 },
    Date.now,
    vias,
  );
  const repo = {
    findLatestBySubjectId: async (id: string) => {
      const r = latestFor(id);
      if (r instanceof Error) throw r;
      return r;
    },
  } as unknown as SystemEventRepository;
  return { monitor, repo, published };
}

describe("restoreLiveHealth", () => {
  it("should restore a route whose latest event is unavailable, silently", async () => {
    const { monitor, repo, published } = setup((r) => (r === "proxy" ? UNAVAILABLE : null));

    await restoreLiveHealth(monitor, repo, ["direct", "proxy"]);

    expect(monitor.snapshot("proxy").state).toBe("down");
    expect(monitor.snapshot("proxy").lastFailureReason).toBe("proxy_refused");
    expect(monitor.isDown("direct")).toBe(false);
    expect(published).toHaveLength(0);
  });

  it("should keep the last outage as last failure when the route has since recovered", async () => {
    const published: PublishableEvent[] = [];
    const monitor = new LiveHealthMonitor(
      { publish: async (e) => void published.push(e) },
      { windowMinutes: 10, minLookups: 3 },
    );
    const recovered = stored(ApplicationEventType.LIVE_DEPARTURES_RECOVERED, {
      route: "proxy",
      downForMinutes: 5,
    });
    const repo = {
      findLatestBySubjectId: async (_id: string, types: ApplicationEventType[]) =>
        types.includes(ApplicationEventType.LIVE_DEPARTURES_RECOVERED) ? recovered : UNAVAILABLE,
    } as unknown as SystemEventRepository;

    await restoreLiveHealth(monitor, repo, ["proxy"]);

    const snap = monitor.snapshot("proxy");
    expect(monitor.isDown("proxy")).toBe(false);
    expect(snap.lastFailureAt).toEqual(UNAVAILABLE.occurredOn);
    expect(snap.lastFailureReason).toBe("proxy_refused");
    expect(published).toHaveLength(0);
  });

  it("should ignore an outage recorded while the route reached FGV another way", async () => {
    const { monitor, repo } = setup(() => UNAVAILABLE, { proxy: "relay" });

    await restoreLiveHealth(monitor, repo, ["proxy"]);

    expect(monitor.snapshot("proxy").state).toBe("no_data");
    expect(monitor.snapshot("proxy").lastFailureAt).toBeNull();
  });

  it("should restore an outage recorded through the same way", async () => {
    const viaRelay = stored(ApplicationEventType.LIVE_DEPARTURES_UNAVAILABLE, {
      ...UNAVAILABLE.body,
      via: "relay",
    });
    const { monitor, repo } = setup(() => viaRelay, { proxy: "relay" });

    await restoreLiveHealth(monitor, repo, ["proxy"]);

    expect(monitor.isDown("proxy")).toBe(true);
  });

  it("should not restore a route whose latest event is recovered", async () => {
    const { monitor, repo } = setup(() =>
      stored(ApplicationEventType.LIVE_DEPARTURES_RECOVERED, { route: "proxy", downForMinutes: 5 }),
    );

    await restoreLiveHealth(monitor, repo, ["proxy"]);

    expect(monitor.isDown("proxy")).toBe(false);
  });

  it("should not restore a route with no events", async () => {
    const { monitor, repo } = setup(() => null);

    await restoreLiveHealth(monitor, repo, ["proxy"]);

    expect(monitor.snapshot("proxy").state).toBe("no_data");
  });

  it("should ignore routes that are not configured", async () => {
    const { monitor, repo } = setup(() => UNAVAILABLE);

    await restoreLiveHealth(monitor, repo, ["direct"]);

    expect(monitor.isDown("proxy")).toBe(false);
  });

  it("should not throw when the repository fails", async () => {
    const { monitor, repo } = setup(() => new Error("db down"));

    await restoreLiveHealth(monitor, repo, ["proxy"]);

    expect(monitor.isDown("proxy")).toBe(false);
  });
});
