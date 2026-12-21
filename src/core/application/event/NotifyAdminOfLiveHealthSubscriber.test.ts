import { describe, it, expect } from "bun:test";
import {
  NotifyAdminOfLiveHealthSubscriber,
  type AlertTimers,
} from "./NotifyAdminOfLiveHealthSubscriber";
import { LiveDeparturesUnavailable } from "./LiveDeparturesUnavailable";
import { LiveDeparturesRecovered } from "./LiveDeparturesRecovered";
import { LiveRouteSwitched } from "./LiveRouteSwitched";
import { TransitDataImported } from "./TransitDataImported";

const START = Date.parse("2026-12-20T18:58:00Z"); // 19:58 in Madrid
const MINUTE = 60_000;

/** Virtual clock: `advance` runs every timer that falls due, in order. */
function fakeClock() {
  let now = START;
  let nextId = 0;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers: AlertTimers = {
    setTimeout: (fn, ms) => {
      pending.set(++nextId, { at: now + ms, fn });
      return nextId;
    },
    clearTimeout: (handle) => void pending.delete(handle as number),
  };
  const advance = async (ms: number) => {
    const target = now + ms;
    for (;;) {
      const due = [...pending.entries()]
        .filter(([, t]) => t.at <= target)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      pending.delete(due[0]);
      now = due[1].at;
      due[1].fn();
      await Promise.resolve();
    }
    now = target;
    await Promise.resolve();
  };
  return { timers, advance, clock: () => now, pendingCount: () => pending.size };
}

function setup(options: { fail?: boolean; timezone?: string; appEnv?: string } = {}) {
  const sent: string[] = [];
  const notifier = {
    notify: async (message: string) => {
      if (options.fail) throw new Error("telegram down");
      sent.push(message);
    },
  };
  const time = fakeClock();
  const subscriber = new NotifyAdminOfLiveHealthSubscriber(
    notifier,
    options.appEnv ?? "dev",
    options.timezone ?? "Europe/Madrid",
    { notifyAfterMinutes: 30, clock: time.clock, timers: time.timers },
  );
  return { sent, subscriber, ...time };
}

const down = (route: string, sinceMinutes = 0, reason = "timeout") =>
  new LiveDeparturesUnavailable(
    route,
    reason,
    new Date(START + sinceMinutes * MINUTE).toISOString(),
    3,
  );

describe("NotifyAdminOfLiveHealthSubscriber", () => {
  it("should stay silent about an outage that recovers before the threshold", async () => {
    const { sent, subscriber, advance } = setup();
    await subscriber.handle(down("proxy"));
    await advance(15 * MINUTE);
    await subscriber.handle(new LiveDeparturesRecovered("proxy", 15));
    await advance(60 * MINUTE);
    expect(sent).toEqual([]);
  });

  it("should alert once the outage has lasted the threshold, from its first failure", async () => {
    const { sent, subscriber, advance } = setup();
    await advance(10 * MINUTE);
    await subscriber.handle(down("direct"));
    await advance(19 * MINUTE);
    expect(sent).toEqual([]);
    await advance(1 * MINUTE);
    expect(sent).toEqual(["⚠️ [dev] FGV: ruta direct caída desde 19:58 (timeout)"]);
  });

  it("should send one alert for every route down at once", async () => {
    const { sent, subscriber, advance } = setup();
    await subscriber.handle(down("direct"));
    await advance(5 * MINUTE);
    await subscriber.handle(down("proxy", 5));
    await advance(60 * MINUTE);
    expect(sent).toEqual(["⚠️ [dev] FGV: rutas direct y proxy caídas desde 19:58 (timeout)"]);
  });

  it("should list each route's reason when they differ", async () => {
    const { sent, subscriber, advance } = setup();
    await subscriber.handle(down("direct"));
    await subscriber.handle(down("proxy", 0, "http_503"));
    await advance(30 * MINUTE);
    expect(sent).toEqual([
      "⚠️ [dev] FGV: rutas direct y proxy caídas desde 19:58 (direct: timeout, proxy: http_503)",
    ]);
  });

  it("should announce the recovery of an alerted outage, grouping routes that recover together", async () => {
    const { sent, subscriber, advance } = setup();
    await subscriber.handle(down("direct"));
    await subscriber.handle(down("proxy"));
    await advance(35 * MINUTE);
    await subscriber.handle(new LiveDeparturesRecovered("direct", 35));
    await advance(10_000);
    await subscriber.handle(new LiveDeparturesRecovered("proxy", 35));
    await advance(MINUTE);
    expect(sent.slice(1)).toEqual([
      "✅ [dev] FGV: rutas recuperadas · direct tras 35 min · proxy tras 35 min",
    ]);
  });

  it("should announce a single recovery in hours", async () => {
    const { sent, subscriber, advance } = setup();
    await subscriber.handle(down("proxy"));
    await advance(125 * MINUTE);
    await subscriber.handle(new LiveDeparturesRecovered("proxy", 125));
    await advance(MINUTE);
    expect(sent.slice(1)).toEqual(["✅ [dev] FGV: ruta proxy recuperada tras 2 h 5 min"]);
  });

  it("should announce a long outage it didn't see start (restored after a restart)", async () => {
    const { sent, subscriber, advance } = setup();
    await subscriber.handle(new LiveDeparturesRecovered("direct", 4709));
    await subscriber.handle(new LiveDeparturesRecovered("proxy", 12));
    await advance(MINUTE);
    expect(sent).toEqual(["✅ [dev] FGV: ruta direct recuperada tras 3 d 6 h"]);
  });

  it("should not announce route switches or unrelated events", async () => {
    const { sent, subscriber, advance } = setup();
    await subscriber.handle(new LiveRouteSwitched("direct", "proxy", "current_down"));
    await subscriber.handle(new TransitDataImported("metrovalencia", 1, 1, 1, 1));
    await advance(60 * MINUTE);
    expect(sent).toEqual([]);
  });

  it("should swallow notifier failures", async () => {
    const { subscriber, advance } = setup({ fail: true });
    await subscriber.handle(down("direct"));
    await advance(30 * MINUTE);
  });

  it("should use APP_ENV and the configured timezone", async () => {
    const { sent, subscriber, advance } = setup({ appEnv: "prod", timezone: "UTC" });
    await subscriber.handle(down("direct"));
    await advance(30 * MINUTE);
    expect(sent).toEqual(["⚠️ [prod] FGV: ruta direct caída desde 18:58 (timeout)"]);
  });

  it("should drop pending alerts on stop", async () => {
    const { sent, subscriber, advance, pendingCount } = setup();
    await subscriber.handle(down("direct"));
    subscriber.stop();
    await advance(60 * MINUTE);
    expect(sent).toEqual([]);
    expect(pendingCount()).toBe(0);
  });
});
