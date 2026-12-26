import { describe, it, expect, beforeAll, beforeEach, afterAll, mock } from "bun:test";
import { createContainer, type Container } from "@/adapters/container";
import { LiveDepartureProviderRegistry } from "@/adapters/out/live-departures/LiveDepartureProviderRegistry";
import { FgvStationIdRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/FgvStationIdRepositoryDrizzle";
import { NetworkCatalogConfig } from "@/adapters/out/network/NetworkCatalogConfig";
import { GetNextDepartures } from "@/core/application/query/GetNextDepartures";
import { SyncLiveStationMapping } from "@/core/application/import/SyncLiveStationMapping";
import { InMemoryEventBus } from "@/adapters/out/event-bus/InMemoryEventBus";
import { LineId } from "@/core/domain/line/LineId";
import { LiveArrival } from "@/core/domain/live/LiveArrival";
import type { LiveDepartureProvider } from "@/core/domain/live/LiveDepartureProvider";
import { LiveStation } from "@/core/domain/live/LiveStation";
import type { LiveStationCatalog } from "@/core/domain/live/LiveStationCatalog";
import { LiveStationLink } from "@/core/domain/live/LiveStationLink";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { StationId } from "@/core/domain/station/StationId";
import { StationLocation } from "@/core/domain/station/StationLocation";
import { DateRange } from "@/core/domain/timetable/DateRange";
import { Schedule } from "@/core/domain/timetable/Schedule";
import { ScheduleId } from "@/core/domain/timetable/ScheduleId";
import { Weekdays } from "@/core/domain/timetable/Weekdays";
import { clearDatabase } from "../helpers/db";
import { serviceInstant } from "../helpers/serviceTime";
import { TimetableFixture } from "../helpers/TimetableFixture";
import { METRO } from "../helpers/network";

const TRAM = new NetworkId("tramcity");
const MONDAY = "2024-06-03";
const context = { channel: "telegram" } as const;

// Both networks have a "Colón" with code 1 at the same spot; metro has two more stations.
function seedNetworks(container: Container) {
  const weekdays = () =>
    new Schedule(
      new ScheduleId("WD"),
      new Weekdays(true, true, true, true, true, false, false),
      new DateRange("2024-01-01", "2024-12-31"),
      [],
    );
  const metro = new TimetableFixture(METRO)
    .station("1", "Colón")
    .station("2", "Xàtiva")
    .station("3", "Alameda")
    .line("L", ["1", "2", "3"], "FF0000")
    .route("R", "L")
    .schedule(weekdays())
    .trip("T", "R", "WD", "Xàtiva", [
      ["1", "08:00"],
      ["2", "08:07"],
    ]);
  const tram = new TimetableFixture(TRAM)
    .station("1", "Colón")
    .station("2", "Puerto")
    .line("L", ["1", "2"], "00FF00")
    .route("R", "L")
    .schedule(weekdays())
    .trip("T", "R", "WD", "Puerto", [
      ["1", "08:10"],
      ["2", "08:40"],
    ]);
  return Promise.all([metro.seed(container.timetableStore), tram.seed(container.timetableStore)]);
}

const nearColon = new StationLocation(39.47, -0.37);

describe("SyncLiveStationMapping across networks sharing station names", () => {
  let container: Container;
  let metroLinks: FgvStationIdRepositoryDrizzle;
  let tramLinks: FgvStationIdRepositoryDrizzle;

  function syncMetro(liveStations: LiveStation[]) {
    const catalog: LiveStationCatalog = { network: METRO, fetchAll: async () => liveStations };
    return new SyncLiveStationMapping(
      container.stationDirectory,
      catalog,
      metroLinks,
      container.transactionManager,
      new InMemoryEventBus([]),
    ).execute();
  }

  beforeAll(() => {
    container = createContainer();
    metroLinks = new FgvStationIdRepositoryDrizzle(container.db, METRO);
    tramLinks = new FgvStationIdRepositoryDrizzle(container.db, TRAM);
  });

  beforeEach(async () => {
    await clearDatabase(container.db);
    await seedNetworks(container);
    await tramLinks.replaceForNetwork(TRAM, [new LiveStationLink(StationId.of(TRAM, "1"), "900")]);
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  const live = () => [
    new LiveStation("11", "Colón", nearColon),
    new LiveStation("12", "Xàtiva", nearColon),
  ];

  it("should link a shared name only to the synced network's station", async () => {
    await syncMetro(live());

    expect(await metroLinks.findLiveId(StationId.of(METRO, "1"))).toBe("11");
    expect(await metroLinks.findLiveId(StationId.of(METRO, "2"))).toBe("12");
  });

  it("should report coverage over the synced network only", async () => {
    const report = await syncMetro(live());

    expect(report.mappedStationIds.map((s) => s.value).sort()).toEqual([
      "metrovalencia:1",
      "metrovalencia:2",
    ]);
    expect(report.unmatchedStations.map((s) => s.id.value)).toEqual(["metrovalencia:3"]);
    expect(report.unmatchedLiveStations).toHaveLength(0);
  });

  it("should keep the other network's existing links", async () => {
    await syncMetro(live());

    expect(await tramLinks.findLiveId(StationId.of(TRAM, "1"))).toBe("900");
  });

  it("should be idempotent when run twice", async () => {
    await syncMetro(live());
    const second = await syncMetro(live());

    expect(second.mappedCount).toBe(2);
    expect(await metroLinks.findLiveId(StationId.of(METRO, "1"))).toBe("11");
    expect(await tramLinks.findLiveId(StationId.of(TRAM, "1"))).toBe("900");
  });
});

describe("GetNextDepartures with a per-network live provider registry", () => {
  let container: Container;
  const findLiveArrivals = mock(async (): Promise<LiveArrival[]> => [
    new LiveArrival(LineId.of(METRO, "L"), "Xàtiva", 2),
  ]);

  function useCase() {
    const metroProvider: LiveDepartureProvider = { findLiveArrivals };
    return new GetNextDepartures(
      container.stationDirectory,
      container.lineCatalog,
      container.timetableQuery,
      new NetworkCatalogConfig([
        { id: METRO.value, name: "Metro", timezone: "Europe/Madrid" },
        { id: TRAM.value, name: "Tram", timezone: "Europe/Madrid" },
      ]),
      container.eventBus,
      new LiveDepartureProviderRegistry(new Map([[METRO.value, metroProvider]])),
    );
  }

  async function sources(network: NetworkId, destination: string) {
    const result = await useCase().execute(
      StationId.of(network, "1").value,
      StationId.of(network, destination).value,
      serviceInstant(MONDAY, "07:58:00"),
      context,
    );
    if (result.type !== "departures") throw new Error(`got ${result.type}`);
    return result.departures.map((d) => d.source);
  }

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    findLiveArrivals.mockClear();
    await clearDatabase(container.db);
    await seedNetworks(container);
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  it("should merge live data for a network with a provider", async () => {
    expect(await sources(METRO, "2")).toContain("live");
  });

  it("should return scheduled departures only for a network without a provider", async () => {
    expect(await sources(TRAM, "2")).toEqual(["scheduled"]);
    expect(findLiveArrivals).not.toHaveBeenCalled();
  });
});
