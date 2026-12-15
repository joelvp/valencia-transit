import { describe, it, expect, afterEach } from "bun:test";
import { loadPublicConfig } from "./index";
import localConfig from "./local";

const original = {
  health: { ...localConfig.liveDepartures.health },
  probe: { ...localConfig.liveDepartures.probe },
  telegram: { ...localConfig.telegram },
};

afterEach(() => {
  Object.assign(localConfig.liveDepartures.health, original.health);
  Object.assign(localConfig.liveDepartures.probe, original.probe);
  Object.assign(localConfig.telegram, original.telegram);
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
      });
    }
  });

  for (const key of ["intervalMinutes", "fgvStationId"] as const) {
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
});
