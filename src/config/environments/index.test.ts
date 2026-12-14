import { describe, it, expect, afterEach } from "bun:test";
import { loadPublicConfig } from "./index";
import localConfig from "./local";

const original = {
  health: { ...localConfig.liveDepartures.health },
  probe: { ...localConfig.liveDepartures.probe },
};

afterEach(() => {
  Object.assign(localConfig.liveDepartures.health, original.health);
  Object.assign(localConfig.liveDepartures.probe, original.probe);
});

describe("loadPublicConfig", () => {
  it("should accept the committed health thresholds for every environment", () => {
    for (const env of ["local", "dev", "prod"] as const) {
      expect(() => loadPublicConfig(env)).not.toThrow();
    }
  });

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
