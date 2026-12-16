import { describe, it, expect } from "bun:test";
import { NetworkCatalogConfig } from "./NetworkCatalogConfig";
import { NetworkId } from "@/core/domain/network/NetworkId";

const catalog = new NetworkCatalogConfig([
  { id: "metrovalencia", name: "Metrovalencia", timezone: "Europe/Madrid" },
  { id: "tmb", name: "TMB", timezone: "Atlantic/Canary" },
]);

describe("NetworkCatalogConfig", () => {
  it("should find a declared network with its timezone", () => {
    const network = catalog.find(new NetworkId("tmb"));
    expect(network?.name).toBe("TMB");
    expect(network?.timezone).toBe("Atlantic/Canary");
  });

  it("should return null for an unknown network", () => {
    expect(catalog.find(new NetworkId("nope"))).toBeNull();
  });

  it("should list every network", () => {
    expect(catalog.all().map((n) => n.id.value)).toEqual(["metrovalencia", "tmb"]);
  });
});
