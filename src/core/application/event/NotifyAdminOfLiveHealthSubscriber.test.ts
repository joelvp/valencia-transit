import { describe, it, expect } from "bun:test";
import { NotifyAdminOfLiveHealthSubscriber } from "./NotifyAdminOfLiveHealthSubscriber";
import { LiveDeparturesUnavailable } from "./LiveDeparturesUnavailable";
import { LiveDeparturesRecovered } from "./LiveDeparturesRecovered";
import { LiveRouteSwitched } from "./LiveRouteSwitched";
import { TransitDataImported } from "./TransitDataImported";

function setup(fail = false) {
  const sent: string[] = [];
  const notifier = {
    notify: async (message: string) => {
      if (fail) throw new Error("telegram down");
      sent.push(message);
    },
  };
  return {
    sent,
    subscriber: new NotifyAdminOfLiveHealthSubscriber(notifier, "dev", "Europe/Madrid"),
  };
}

describe("NotifyAdminOfLiveHealthSubscriber", () => {
  it("should announce an unavailable route with reason, failures and local start time", async () => {
    const { sent, subscriber } = setup();
    await subscriber.handle(
      new LiveDeparturesUnavailable("proxy", "proxy_refused", "2026-12-13T20:43:00Z", 12),
    );
    expect(sent).toEqual([
      "⚠️ [dev] FGV en directo caído (proxy): proxy_refused · 12 fallos desde 21:43",
    ]);
  });

  it("should announce a recovered route", async () => {
    const { sent, subscriber } = setup();
    await subscriber.handle(new LiveDeparturesRecovered("direct", 14));
    expect(sent).toEqual(["✅ [dev] FGV en directo recuperado (directo) tras 14 min"]);
  });

  it("should say long outages in hours and days", async () => {
    const { sent, subscriber } = setup();
    for (const minutes of [60, 125, 1440, 4709]) {
      await subscriber.handle(new LiveDeparturesRecovered("proxy", minutes));
    }
    expect(sent).toEqual([
      "✅ [dev] FGV en directo recuperado (proxy) tras 1 h",
      "✅ [dev] FGV en directo recuperado (proxy) tras 2 h 5 min",
      "✅ [dev] FGV en directo recuperado (proxy) tras 1 d",
      "✅ [dev] FGV en directo recuperado (proxy) tras 3 d 6 h",
    ]);
  });

  it("should announce a route switch", async () => {
    const { sent, subscriber } = setup();
    await subscriber.handle(new LiveRouteSwitched("proxy", "direct", "proxy_refused"));
    expect(sent).toEqual(["🔀 [dev] FGV en directo: ruta proxy → directo (proxy_refused)"]);
  });

  it("should ignore unrelated events", async () => {
    const { sent, subscriber } = setup();
    await subscriber.handle(new TransitDataImported("metrovalencia", 1, 1, 1, 1));
    expect(sent).toEqual([]);
  });

  it("should swallow notifier failures", async () => {
    const { subscriber } = setup(true);
    await subscriber.handle(new LiveRouteSwitched("proxy", "direct", "network"));
  });

  it("should prefix messages with the configured APP_ENV", async () => {
    const sent: string[] = [];
    const subscriber = new NotifyAdminOfLiveHealthSubscriber(
      { notify: async (m: string) => void sent.push(m) },
      "prod",
      "Europe/Madrid",
    );
    await subscriber.handle(new LiveDeparturesRecovered("proxy", 3));
    expect(sent[0]).toContain("[prod]");
    expect(sent[0]).toContain("(proxy)");
  });

  it("should render the unavailable start time in the configured timezone", async () => {
    const sent: string[] = [];
    const subscriber = new NotifyAdminOfLiveHealthSubscriber(
      { notify: async (m: string) => void sent.push(m) },
      "dev",
      "UTC",
    );
    await subscriber.handle(
      new LiveDeparturesUnavailable("direct", "network", "2026-12-13T20:43:00Z", 5),
    );
    expect(sent[0]).toContain("desde 20:43");
    expect(sent[0]).toContain("(directo)");
  });

  it("should send exactly one message per event", async () => {
    const { sent, subscriber } = setup();
    await subscriber.handle(new LiveDeparturesRecovered("direct", 1));
    expect(sent).toHaveLength(1);
  });
});
