import { describe, it, expect, afterEach } from "bun:test";
import { loadPublicConfig } from "./index";
import localConfig from "./local";

const original = {
  health: { ...localConfig.liveDepartures.health },
  probe: { ...localConfig.liveDepartures.probe },
  alerts: { ...localConfig.liveDepartures.alerts },
  telegram: { ...localConfig.telegram },
  timetableUpdates: { ...localConfig.timetableUpdates },
};

afterEach(() => {
  Object.assign(localConfig.liveDepartures.health, original.health);
  Object.assign(localConfig.liveDepartures.probe, original.probe);
  Object.assign(localConfig.liveDepartures.alerts, original.alerts);
  Object.assign(localConfig.telegram, original.telegram);
  Object.assign(localConfig.timetableUpdates, original.timetableUpdates);
});

describe("loadPublicConfig", () => {
  it("should accept the committed health thresholds for every environment", () => {
    for (const env of ["local", "dev", "prod"] as const) {
      expect(() => loadPublicConfig(env)).not.toThrow();
    }
  });

  it("should reject a liveDepartures.network that is not declared", () => {
    const saved = localConfig.liveDepartures.network;
    localConfig.liveDepartures.network = "nowhere";
    try {
      expect(() => loadPublicConfig("local")).toThrow("liveDepartures.network");
    } finally {
      localConfig.liveDepartures.network = saved;
    }
  });

  for (const bad of [0, -1, 1.5, Number.NaN]) {
    it(`should reject telegram.conversationTtlMinutes = ${bad}`, () => {
      localConfig.telegram.conversationTtlMinutes = bad;
      expect(() => loadPublicConfig("local")).toThrow("telegram.conversationTtlMinutes");
    });
  }

  for (const key of ["windowMinutes", "minLookups"] as const) {
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      it(`should reject liveDepartures.health.${key} = ${bad}`, () => {
        localConfig.liveDepartures.health[key] = bad;
        expect(() => loadPublicConfig("local")).toThrow(`liveDepartures.health.${key}`);
      });
    }
  }

  it("should ship the probe defaults in every environment", () => {
    for (const env of ["local", "dev", "prod"] as const) {
      expect(loadPublicConfig(env).liveDepartures.probe).toEqual({
        intervalMinutes: 5,
        fgvStationId: 13,
        slowCheckTimeoutMs: 10_000,
      });
      expect(loadPublicConfig(env).liveDepartures.alerts).toEqual({
        notifyAfterMinutes: 30,
        dailySummaryAt: "23:00",
      });
    }
  });

  for (const bad of [0, -1, 1.5, Number.NaN]) {
    it(`should reject liveDepartures.alerts.notifyAfterMinutes = ${bad}`, () => {
      localConfig.liveDepartures.alerts.notifyAfterMinutes = bad;
      expect(() => loadPublicConfig("local")).toThrow("liveDepartures.alerts.notifyAfterMinutes");
    });
  }

  for (const bad of ["23", "24:00", "7:30"]) {
    it(`should reject liveDepartures.alerts.dailySummaryAt = "${bad}"`, () => {
      localConfig.liveDepartures.alerts.dailySummaryAt = bad;
      expect(() => loadPublicConfig("local")).toThrow("liveDepartures.alerts.dailySummaryAt");
    });
  }

  for (const key of ["intervalMinutes", "fgvStationId", "slowCheckTimeoutMs"] as const) {
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      it(`should reject liveDepartures.probe.${key} = ${bad}`, () => {
        localConfig.liveDepartures.probe[key] = bad;
        expect(() => loadPublicConfig("local")).toThrow(`liveDepartures.probe.${key}`);
      });
    }
  }
});

describe("loadPublicConfig networks", () => {
  it("should declare metrovalencia in every environment", () => {
    for (const env of ["local", "dev", "prod"] as const) {
      expect(loadPublicConfig(env).networks).toEqual([
        { id: "metrovalencia", name: "Metrovalencia", timezone: "Europe/Madrid" },
      ]);
    }
  });

  const original = [...localConfig.networks];
  const restore = () => {
    localConfig.networks = [...original];
  };

  it("should reject an invalid timezone", () => {
    localConfig.networks = [{ id: "x", name: "X", timezone: "Mars/Olympus" }];
    expect(() => loadPublicConfig("local")).toThrow("timezone");
    restore();
  });

  it("should reject a duplicate or malformed network id", () => {
    const n = { id: "x", name: "X", timezone: "Europe/Madrid" };
    localConfig.networks = [n, n];
    expect(() => loadPublicConfig("local")).toThrow("duplicate");
    localConfig.networks = [{ ...n, id: "A:b" }];
    expect(() => loadPublicConfig("local")).toThrow("slug");
    restore();
  });

  it("should reject an empty list", () => {
    localConfig.networks = [];
    expect(() => loadPublicConfig("local")).toThrow("networks");
    restore();
  });

  describe("timetableUpdates", () => {
    for (const bad of ["4:30", "24:00", "04:60", "0430"]) {
      it(`should reject dailyAt = "${bad}"`, () => {
        localConfig.timetableUpdates.dailyAt = bad;
        expect(() => loadPublicConfig("local")).toThrow("timetableUpdates.dailyAt");
      });
    }

    it("should reject a feed for a network that is not declared", () => {
      localConfig.timetableUpdates.feeds = [{ network: "emt", url: "http://example.test/g.zip" }];
      expect(() => loadPublicConfig("local")).toThrow("timetableUpdates.feeds");
    });

    it("should reject a feed with an invalid url", () => {
      localConfig.timetableUpdates.feeds = [{ network: "metrovalencia", url: "not a url" }];
      expect(() => loadPublicConfig("local")).toThrow("timetableUpdates.feeds.metrovalencia");
    });

    it("should reject a retained share above 100%", () => {
      localConfig.timetableUpdates.minRetainedSharePercent = 101;
      expect(() => loadPublicConfig("local")).toThrow("minRetainedSharePercent");
    });
  });
});
