import { describe, it, expect } from "bun:test";
import { SendLiveHealthSummary } from "./SendLiveHealthSummary";
import { ApplicationEventType } from "./ApplicationEventType";
import { StoredSystemEvent } from "./StoredSystemEvent";
import type { SystemEventRepository } from "./SystemEventRepository";

const NOW = new Date("2026-12-20T22:00:00Z"); // 23:00 in Madrid
let nextId = 0;

const stored = (type: ApplicationEventType, route: string, body: Record<string, unknown>) =>
  new StoredSystemEvent(++nextId, type, NOW, { route, ...body }, route, "live_route", null);
const down = (route: string, since: string) =>
  stored(ApplicationEventType.LIVE_DEPARTURES_UNAVAILABLE, route, { since, reason: "timeout" });
const up = (route: string, downForMinutes: number) =>
  stored(ApplicationEventType.LIVE_DEPARTURES_RECOVERED, route, { downForMinutes });
const switched = () =>
  stored(ApplicationEventType.LIVE_ROUTE_SWITCHED, "proxy", { from: "direct", to: "proxy" });
const slow = (answeredInMs: number | null) =>
  stored(ApplicationEventType.LIVE_SLOW_CHECK_COMPLETED, "direct", {
    answeredInMs,
    timeoutMs: 10_000,
  });

function setup(events: StoredSystemEvent[], fail = false) {
  const sent: string[] = [];
  const queries: { types: ApplicationEventType[]; since: Date }[] = [];
  const repo = {
    findByTypesSince: async (types: ApplicationEventType[], since: Date) => {
      queries.push({ types, since });
      return events;
    },
  } as unknown as SystemEventRepository;
  const notifier = {
    notify: async (message: string) => {
      if (fail) throw new Error("telegram down");
      sent.push(message);
    },
  };
  return {
    sent,
    queries,
    useCase: new SendLiveHealthSummary(repo, notifier, "dev", "Europe/Madrid"),
  };
}

describe("SendLiveHealthSummary", () => {
  it("should summarise each route's outages, switches and slow checks of the last 24 h", async () => {
    const { sent, queries, useCase } = setup([
      down("direct", "2026-12-20T17:42:00Z"),
      down("proxy", "2026-12-20T17:47:00Z"),
      up("proxy", 25),
      up("direct", 35),
      switched(),
      down("proxy", "2026-12-20T18:58:00Z"),
      up("proxy", 15),
      slow(4_200),
      slow(null),
      slow(6_100),
      down("direct", "2026-12-20T21:40:00Z"),
    ]);

    expect(await useCase.execute(NOW)).toEqual({ type: "sent" });

    expect(queries[0]!.since).toEqual(new Date("2026-12-19T22:00:00Z"));
    expect(sent).toEqual([
      [
        "📊 [dev] FGV, cortes de las últimas 24 h",
        "direct: 1 corte, 35 min en total (el más largo, 35 min) · sigue caída desde 22:40",
        "proxy: 2 cortes, 40 min en total (el más largo, 25 min)",
        "Cambios de ruta: 1",
        "Timeouts repetidos con 10 s de espera: contestaron 2 de 3 (mediana 4,2 s)",
      ].join("\n"),
    ]);
  });

  it("should send nothing on a day without outages", async () => {
    const { sent, useCase } = setup([slow(null)]);
    expect(await useCase.execute(NOW)).toEqual({ type: "nothing_to_report" });
    expect(sent).toEqual([]);
  });

  it("should swallow notifier failures", async () => {
    const { useCase } = setup([up("direct", 5)], true);
    expect(await useCase.execute(NOW)).toEqual({ type: "sent" });
  });
});
