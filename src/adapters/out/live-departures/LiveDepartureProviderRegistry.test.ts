import { describe, it, expect, mock } from "bun:test";
import { LiveDepartureProviderRegistry } from "./LiveDepartureProviderRegistry";
import type { LiveDepartureProvider } from "@/core/domain/live/LiveDepartureProvider";
import type { LiveArrival } from "@/core/domain/live/LiveArrival";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { StationId } from "@/core/domain/station/StationId";

function fakeProvider(arrivals: LiveArrival[] = []) {
  const findLiveArrivals = mock<LiveDepartureProvider["findLiveArrivals"]>(() =>
    Promise.resolve(arrivals),
  );
  return { provider: { findLiveArrivals } satisfies LiveDepartureProvider, findLiveArrivals };
}

describe("LiveDepartureProviderRegistry", () => {
  const now = new Date();

  it("should delegate to the provider registered for the station's network", async () => {
    const arrival = { headsign: "X" } as unknown as LiveArrival;
    const metro = fakeProvider([arrival]);
    const other = fakeProvider();
    const registry = new LiveDepartureProviderRegistry(
      new Map([
        ["metrovalencia", metro.provider],
        ["othercity", other.provider],
      ]),
    );
    const id = StationId.of(new NetworkId("metrovalencia"), "ST1");

    expect(await registry.findLiveArrivals(id, now, "background")).toEqual([arrival]);
    expect(metro.findLiveArrivals).toHaveBeenCalledWith(id, now, "background");
    expect(other.findLiveArrivals).not.toHaveBeenCalled();
  });

  it("should return [] without calling any provider for an unregistered network", async () => {
    const metro = fakeProvider();
    const registry = new LiveDepartureProviderRegistry(
      new Map([["metrovalencia", metro.provider]]),
    );

    const result = await registry.findLiveArrivals(
      StationId.of(new NetworkId("othercity"), "X1"),
      now,
    );

    expect(result).toEqual([]);
    expect(metro.findLiveArrivals).not.toHaveBeenCalled();
  });
});
