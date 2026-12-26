import { describe, it, expect, mock } from "bun:test";
import { LiveDepartureProviderFgv } from "./LiveDepartureProviderFgv";
import type { FgvApiClient, FgvPrevisionResponse } from "./FgvApiClient";
import type { LiveStationLinkRepository } from "@/core/domain/live/LiveStationLinkRepository";
import { StationId } from "@/core/domain/station/StationId";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { LiveSourceDownError } from "@/core/domain/error/LiveSourceDownError";

const NETWORK = new NetworkId("metrovalencia");

const PREVISION_BODY: FgvPrevisionResponse = {
  previsiones: [
    { line: 1, line_id: 1, trains: [{ destino: "Bétera", seconds: 120, line_id: 1 }] },
    { line: 9, line_id: 9, trains: [{ destino: "Alboraia Peris Aragó", seconds: 90, line_id: 9 }] },
  ],
};

function makeStore(fgvStationId: number | null) {
  const findLiveId = mock<LiveStationLinkRepository["findLiveId"]>(() =>
    Promise.resolve(fgvStationId === null ? null : String(fgvStationId)),
  );
  const store: LiveStationLinkRepository = {
    findLiveId,
    replaceForNetwork: () => Promise.resolve(),
  };
  return { store, findLiveId };
}

function makeClient(body: FgvPrevisionResponse = PREVISION_BODY) {
  const fetchPrevisiones = mock<FgvApiClient["fetchPrevisiones"]>(() => Promise.resolve(body));
  return { client: { fetchPrevisiones }, fetchPrevisiones };
}

describe("LiveDepartureProviderFgv", () => {
  it("should return [] without any client call when the station has no fgv mapping", async () => {
    const { client, fetchPrevisiones } = makeClient();
    const provider = new LiveDepartureProviderFgv(NETWORK, makeStore(null).store, client, 5000);

    const result = await provider.findLiveArrivals(StationId.of(NETWORK, "ST1"), new Date());

    expect(result).toEqual([]);
    expect(fetchPrevisiones).not.toHaveBeenCalled();
  });

  it("should map previsiones[].trains[] into domain-shaped LiveArrival entries", async () => {
    const provider = new LiveDepartureProviderFgv(
      NETWORK,
      makeStore(78).store,
      makeClient().client,
      5000,
    );

    const result = await provider.findLiveArrivals(StationId.of(NETWORK, "ST1"), new Date());

    expect(result.length).toBe(2);
    expect(result[0]!.lineId.value).toBe("metrovalencia:1");
    expect(result[0]!.headsign).toBe("Bétera");
    expect(result[0]!.minutesRemaining).toBe(2);
    expect(result[1]!.lineId.value).toBe("metrovalencia:9");
    expect(result[1]!.headsign).toBe("Alboraia Peris Aragó");
    expect(result[1]!.minutesRemaining).toBe(1.5);
    expect(Object.keys(result[0]!)).toEqual(["lineId", "headsign", "minutesRemaining"]);
  });

  it("should resolve the fgv station id via the store and query the client with it", async () => {
    const { store, findLiveId } = makeStore(78);
    const { client, fetchPrevisiones } = makeClient();
    const provider = new LiveDepartureProviderFgv(NETWORK, store, client, 5000);
    const stationId = StationId.of(NETWORK, "ST1");

    await provider.findLiveArrivals(stationId, new Date());

    expect(findLiveId).toHaveBeenCalledWith(stationId);
    expect(fetchPrevisiones).toHaveBeenCalledWith(78, undefined);
  });

  it("should give only background lookups their own, longer deadline", async () => {
    const { client, fetchPrevisiones } = makeClient();
    const provider = new LiveDepartureProviderFgv(NETWORK, makeStore(78).store, client, 20);
    const stationId = StationId.of(NETWORK, "ST1");

    await provider.findLiveArrivals(stationId, new Date(), "interactive");
    await provider.findLiveArrivals(stationId, new Date(), "background");

    const [interactive, background] = fetchPrevisiones.mock.calls.map(([, deadline]) => deadline);
    expect(interactive).toBeUndefined();
    expect(background!.aborted).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(background!.aborted).toBe(true);
  });

  it("should fall back to the group line id when a train has no line_id", async () => {
    const body: FgvPrevisionResponse = {
      previsiones: [{ line: 3, line_id: 7, trains: [{ destino: null, seconds: 60 }] }],
    };
    const provider = new LiveDepartureProviderFgv(
      NETWORK,
      makeStore(78).store,
      makeClient(body).client,
      5000,
    );

    const result = await provider.findLiveArrivals(StationId.of(NETWORK, "ST1"), new Date());

    expect(result).toHaveLength(1);
    expect(result[0]!.lineId.value).toBe("metrovalencia:7");
    expect(result[0]!.headsign).toBeNull();
  });

  it("should return [] when FGV reports no previsiones", async () => {
    const body = { previsiones: [] } satisfies FgvPrevisionResponse;
    const provider = new LiveDepartureProviderFgv(
      NETWORK,
      makeStore(78).store,
      makeClient(body).client,
      5000,
    );

    expect(await provider.findLiveArrivals(StationId.of(NETWORK, "ST1"), new Date())).toEqual([]);
  });

  it("should propagate client failures", async () => {
    const client = { fetchPrevisiones: () => Promise.reject(new Error("boom")) };
    const provider = new LiveDepartureProviderFgv(NETWORK, makeStore(78).store, client, 5000);

    await expect(
      provider.findLiveArrivals(StationId.of(NETWORK, "ST1"), new Date()),
    ).rejects.toThrow();
  });

  it("should throw LiveSourceDownError when a lookup fails while the source is confirmed down", async () => {
    const failing = (isDown: boolean) =>
      new LiveDepartureProviderFgv(
        NETWORK,
        makeStore(78).store,
        {
          fetchPrevisiones: () => Promise.reject(new Error("timeout")),
          isDown: () => isDown,
        },
        5000,
      ).findLiveArrivals(StationId.of(NETWORK, "ST1"), new Date());

    await expect(failing(true)).rejects.toBeInstanceOf(LiveSourceDownError);
    await expect(failing(false)).rejects.not.toBeInstanceOf(LiveSourceDownError);
  });
});
