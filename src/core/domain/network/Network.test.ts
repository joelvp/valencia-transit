import { describe, it, expect } from "bun:test";
import { Network } from "./Network";
import { NetworkId } from "./NetworkId";

const metro = () => new Network(new NetworkId("metrovalencia"), "Metrovalencia", "Europe/Madrid");

describe("Network", () => {
  it("should expose a calendar in its own timezone", () => {
    // 23:30 UTC in winter is already the next civil day in Madrid
    const instant = new Date("2026-01-10T23:30:00Z");
    expect(metro().calendar().serviceDateOf(instant).value).toBe("2026-01-11");
  });

  it("should build its calendar once", () => {
    const network = metro();
    expect(network.calendar()).toBe(network.calendar());
  });

  it("should reject an unknown timezone", () => {
    expect(() => new Network(new NetworkId("x"), "X", "Mars/Olympus")).toThrow();
  });

  it("should reject an empty name", () => {
    expect(() => new Network(new NetworkId("x"), " ", "Europe/Madrid")).toThrow();
  });

  it("should be equal to another network with the same id", () => {
    expect(metro().equals(new Network(new NetworkId("metrovalencia"), "Other", "UTC"))).toBe(true);
  });
});
