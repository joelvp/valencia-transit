import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { describe, it, expect, mock } from "bun:test";
import { SyncLiveStationMapping } from "./SyncLiveStationMapping";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import type { LiveStationCatalog } from "@/core/domain/live/LiveStationCatalog";
import type { LiveStationLinkRepository } from "@/core/domain/live/LiveStationLinkRepository";
import type { EventBus } from "@/core/application/event/EventBus";
import { LiveStationsSynced } from "@/core/application/event/LiveStationsSynced";
import type { TransactionManager } from "@/core/domain/shared/TransactionManager";
import { LiveStation } from "@/core/domain/live/LiveStation";
import { LiveStationLink } from "@/core/domain/live/LiveStationLink";
import { UnmatchedLiveStationReason } from "@/core/domain/live/UnmatchedLiveStationReason";
import { NoLiveStationsMatchedError } from "@/core/domain/error/NoLiveStationsMatchedError";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { StationId } from "@/core/domain/station/StationId";
import { Station } from "@/core/domain/station/Station";
import { StationLocation } from "@/core/domain/station/StationLocation";

const xativa = new StationLocation(39.4667, -0.3775);
const stations = [
  Station.create("test:S1", "Xàtiva", xativa),
  Station.create("test:S2", "Colón", new StationLocation(39.4699, -0.3707)),
];

function makeRepo(): StationDirectory {
  return {
    findById: mock(() => Promise.resolve(null)),
    findByName: mock(() => Promise.resolve([])),
    searchByName: mock(() => Promise.resolve([])),
    findAll: mock(() => Promise.resolve(stations)),
    findByNetwork: mock(() => Promise.resolve(stations)),
  };
}

function makeCatalog(liveStations: LiveStation[]): LiveStationCatalog {
  return { network: TEST_NETWORK, fetchAll: mock(() => Promise.resolve(liveStations)) };
}

function makeLinkRepo(): LiveStationLinkRepository {
  return {
    replaceForNetwork: mock(() => Promise.resolve()),
    findLiveId: mock(() => Promise.resolve(null)),
  };
}

function makeBus(): EventBus {
  return { publish: mock(() => Promise.resolve()) };
}

function makeTx(inside: { value: boolean }): TransactionManager {
  const run = {
    run: mock(async (work: () => Promise<unknown>) => {
      inside.value = true;
      try {
        return await work();
      } finally {
        inside.value = false;
      }
    }),
  };
  return run as unknown as TransactionManager;
}

describe("SyncLiveStationMapping", () => {
  it("should persist links inside the transaction and report coverage", async () => {
    const inside = { value: false };
    const linkRepo = makeLinkRepo();
    let insideAtWrite = false;
    linkRepo.replaceForNetwork = mock(() => {
      insideAtWrite = inside.value;
      return Promise.resolve();
    });
    const bus = makeBus();
    const catalog = makeCatalog([
      new LiveStation("10", "Xativa", xativa),
      new LiveStation("99", "Nowhere", xativa),
    ]);

    const report = await new SyncLiveStationMapping(
      makeRepo(),
      catalog,
      linkRepo,
      makeTx(inside),
      bus,
    ).execute();

    expect(linkRepo.replaceForNetwork).toHaveBeenCalledWith(TEST_NETWORK, [
      new LiveStationLink(StationId.of(TEST_NETWORK, "S1"), "10"),
    ]);
    expect(insideAtWrite).toBe(true);
    expect(report.mappedCount).toBe(1);
    expect(report.unmatchedLiveStations.map((u) => [u.liveId, u.reason])).toEqual([
      ["99", UnmatchedLiveStationReason.NO_NAME_MATCH],
    ]);
    expect(report.unmatchedStations).toEqual(stations.slice(1));
    expect(report.hasIssues).toBe(true);
    expect(bus.publish).toHaveBeenCalledTimes(1);
    const event = (bus.publish as ReturnType<typeof mock>).mock.calls[0]![0] as LiveStationsSynced;
    expect(event).toBeInstanceOf(LiveStationsSynced);
    expect([
      event.mappedCount,
      event.unmatchedLiveStationsCount,
      event.unmatchedStationsCount,
    ]).toEqual([1, 1, 1]);
  });

  it("should load only the catalog's network stations and replace only that network", async () => {
    const other = new NetworkId("other");
    const directory = makeRepo();
    const linkRepo = makeLinkRepo();
    const catalog: LiveStationCatalog = {
      network: other,
      fetchAll: mock(() => Promise.resolve([new LiveStation("10", "Xativa", xativa)])),
    };
    directory.findByNetwork = mock(() =>
      Promise.resolve([Station.create("other:S1", "Xàtiva", xativa)]),
    );

    await new SyncLiveStationMapping(
      directory,
      catalog,
      linkRepo,
      makeTx({ value: false }),
      makeBus(),
    ).execute();

    expect(directory.findByNetwork).toHaveBeenCalledWith(other);
    expect(directory.findAll).not.toHaveBeenCalled();
    expect(linkRepo.replaceForNetwork).toHaveBeenCalledWith(other, [
      new LiveStationLink(StationId.of(other, "S1"), "10"),
    ]);
  });

  it("should throw and write nothing when no live station matches", async () => {
    const linkRepo = makeLinkRepo();
    const tx = makeTx({ value: false });
    const bus = makeBus();
    const catalog = makeCatalog([new LiveStation("99", "Nowhere", xativa)]);

    const promise = new SyncLiveStationMapping(makeRepo(), catalog, linkRepo, tx, bus).execute();

    expect(promise).rejects.toThrow(NoLiveStationsMatchedError);
    await promise.catch(() => {});
    expect(linkRepo.replaceForNetwork).not.toHaveBeenCalled();
    expect(tx.run).not.toHaveBeenCalled();
    expect(bus.publish).not.toHaveBeenCalled();
  });

  it("should propagate catalog errors and write nothing", async () => {
    const linkRepo = makeLinkRepo();
    const tx = makeTx({ value: false });
    const catalog: LiveStationCatalog = {
      network: TEST_NETWORK,
      fetchAll: mock(() => Promise.reject(new Error("boom"))),
    };

    const promise = new SyncLiveStationMapping(
      makeRepo(),
      catalog,
      linkRepo,
      tx,
      makeBus(),
    ).execute();

    expect(promise).rejects.toThrow("boom");
    await promise.catch(() => {});
    expect(linkRepo.replaceForNetwork).not.toHaveBeenCalled();
  });
});
