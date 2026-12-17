import { describe, it, expect, mock } from "bun:test";
import { UpdateNetworkTimetable } from "./UpdateNetworkTimetable";
import { ImportTransitData } from "./ImportTransitData";
import type { EventBus, PublishableEvent } from "@/core/application/event/EventBus";
import { TimetableUpdated } from "@/core/application/event/TimetableUpdated";
import { TimetableUpdateFailed } from "@/core/application/event/TimetableUpdateFailed";
import { TimetableUpdateRejected } from "@/core/application/event/TimetableUpdateRejected";
import { TimetableExpiring } from "@/core/application/event/TimetableExpiring";
import { TimetableSourceError } from "@/core/domain/error/TimetableSourceError";
import { LineId } from "@/core/domain/line/LineId";
import { Network } from "@/core/domain/network/Network";
import type { NetworkCatalog } from "@/core/domain/network/NetworkCatalog";
import { NetworkId } from "@/core/domain/network/NetworkId";
import { TransportType } from "@/core/domain/network/TransportType";
import { Station } from "@/core/domain/station/Station";
import { StationId } from "@/core/domain/station/StationId";
import { StationLocation } from "@/core/domain/station/StationLocation";
import { StationName } from "@/core/domain/station/StationName";
import { ServiceDate } from "@/core/domain/time/ServiceDate";
import { TimeOfDay } from "@/core/domain/time/TimeOfDay";
import { DateRange } from "@/core/domain/timetable/DateRange";
import type { NetworkTimetable } from "@/core/domain/timetable/NetworkTimetable";
import { PassingTime } from "@/core/domain/timetable/PassingTime";
import { Route } from "@/core/domain/timetable/Route";
import { RouteId } from "@/core/domain/timetable/RouteId";
import { RouteStation } from "@/core/domain/timetable/RouteStation";
import { Schedule } from "@/core/domain/timetable/Schedule";
import { ScheduleId } from "@/core/domain/timetable/ScheduleId";
import { ServicePeriod } from "@/core/domain/timetable/ServicePeriod";
import type { TimetableSource } from "@/core/domain/timetable/TimetableSource";
import type { TimetableStore } from "@/core/domain/timetable/TimetableStore";
import { TimetableVersion } from "@/core/domain/timetable/TimetableVersion";
import type { TimetableVersionRepository } from "@/core/domain/timetable/TimetableVersionRepository";
import { Trip } from "@/core/domain/timetable/Trip";
import { TripId } from "@/core/domain/timetable/TripId";
import { Weekdays } from "@/core/domain/timetable/Weekdays";

const metro = new NetworkId("metrovalencia");
// 2026-12-17 in Madrid
const now = new Date("2026-12-17T10:00:00Z");
const sid = (code: string) => new StationId(metro, code);

function timetable(validTo = "2027-06-30", tripCount = 2): NetworkTimetable {
  return {
    network: metro,
    stations: [
      new Station(sid("S1"), new StationName("Xàtiva"), new StationLocation(39.47, -0.37)),
      new Station(sid("S2"), new StationName("Colón"), new StationLocation(39.47, -0.37)),
    ],
    routes: [
      new Route(
        new RouteId("R1"),
        new LineId(metro, "1"),
        [new RouteStation(sid("S1")), new RouteStation(sid("S2"))],
        TransportType.METRO,
      ),
    ],
    schedules: [
      new Schedule(
        new ScheduleId("SC1"),
        new Weekdays(true, true, true, true, true, true, true),
        new DateRange("2026-12-13", validTo),
        [],
      ),
    ],
    trips: Array.from(
      { length: tripCount },
      (_, i) =>
        new Trip(new TripId(`T${i}`), new RouteId("R1"), new ScheduleId("SC1"), [
          new PassingTime(sid("S1"), new TimeOfDay("08:00:00"), new TimeOfDay("08:00:00"), 1),
          new PassingTime(sid("S2"), new TimeOfDay("08:10:00"), new TimeOfDay("08:10:00"), 2),
        ]),
    ),
  };
}

function version(checksum: string, validTo = "2027-06-30", trips = 2): TimetableVersion {
  return new TimetableVersion(
    metro,
    checksum,
    new ServicePeriod(new ServiceDate("2026-06-01"), new ServiceDate(validTo)),
    { stations: 2, routes: 1, trips },
    new Date("2026-06-01T03:30:00Z"),
  );
}

interface Setup {
  current?: TimetableVersion | null;
  fetched?: { checksum: string; timetable: NetworkTimetable } | Error;
  readError?: Error;
}

function setup({ current = null, fetched, readError }: Setup = {}) {
  const published: PublishableEvent[] = [];
  const eventBus: EventBus = {
    publish: mock((event: PublishableEvent) => {
      published.push(event);
      return Promise.resolve();
    }),
  };
  const result = fetched ?? { checksum: "new", timetable: timetable() };
  const source: TimetableSource = {
    fetch: mock(() =>
      result instanceof Error
        ? Promise.reject(result)
        : Promise.resolve({
            checksum: result.checksum,
            read: () => {
              if (readError) throw readError;
              return result.timetable;
            },
          }),
    ),
  };
  const versions: TimetableVersionRepository = {
    findLatest: mock(() => Promise.resolve(current)),
    save: mock(() => Promise.resolve()),
  };
  const timetableStore: TimetableStore = { replace: mock(() => Promise.resolve()) };
  const networkCatalog: NetworkCatalog = {
    find: mock((id: NetworkId) =>
      id.equals(metro) ? new Network(metro, "Metrovalencia", "Europe/Madrid") : null,
    ),
    all: mock(() => []),
  };
  const useCase = new UpdateNetworkTimetable(
    source,
    versions,
    new ImportTransitData(timetableStore, networkCatalog, eventBus),
    networkCatalog,
    eventBus,
    { minRetainedShare: 0.5, expiryWarningDays: 14 },
  );
  const ofType = <T>(type: new (...args: never[]) => T) =>
    published.filter((e): e is PublishableEvent & T => e instanceof type);
  return { useCase, source, versions, timetableStore, ofType };
}

describe("UpdateNetworkTimetable", () => {
  it("should import a new timetable, record its version and announce it", async () => {
    const { useCase, versions, timetableStore, ofType } = setup({ current: version("old") });

    const result = await useCase.execute("metrovalencia", now);

    expect(result).toEqual({
      type: "imported",
      version: {
        network: "metrovalencia",
        checksum: "new",
        validFrom: "2026-12-13",
        validTo: "2027-06-30",
        stations: 2,
        routes: 1,
        trips: 2,
      },
    });
    expect(timetableStore.replace).toHaveBeenCalledTimes(1);
    const saved = (versions.save as ReturnType<typeof mock>).mock.calls[0]![0] as TimetableVersion;
    expect(saved.checksum).toBe("new");
    expect(saved.importedAt).toBe(now);
    expect(ofType(TimetableUpdated)).toHaveLength(1);
    expect(ofType(TimetableExpiring)).toHaveLength(0);
  });

  it("should import the first timetable when no version was recorded yet", async () => {
    const { useCase, timetableStore } = setup();

    const result = await useCase.execute("metrovalencia", now);

    expect(result.type).toBe("imported");
    expect(timetableStore.replace).toHaveBeenCalledTimes(1);
  });

  it("should do nothing when the published file is the one already imported", async () => {
    const { useCase, versions, timetableStore, ofType } = setup({
      current: version("same"),
      fetched: { checksum: "same", timetable: timetable() },
    });

    const result = await useCase.execute("metrovalencia", now);

    expect(result.type).toBe("unchanged");
    expect(timetableStore.replace).not.toHaveBeenCalled();
    expect(versions.save).not.toHaveBeenCalled();
    expect(ofType(TimetableUpdated)).toHaveLength(0);
  });

  it("should warn when the unchanged timetable is about to run out", async () => {
    const { useCase, ofType } = setup({
      current: version("same", "2026-12-24"),
      fetched: { checksum: "same", timetable: timetable() },
    });

    await useCase.execute("metrovalencia", now);

    const [warning] = ofType(TimetableExpiring);
    expect(warning?.validTo).toBe("2026-12-24");
    expect(warning?.daysLeft).toBe(7);
  });

  it("should keep the current data and report a failed download", async () => {
    const { useCase, timetableStore, ofType } = setup({
      current: version("old", "2026-12-20"),
      fetched: new TimetableSourceError("metrovalencia", "HTTP 503"),
    });

    const result = await useCase.execute("metrovalencia", now);

    expect(result).toMatchObject({ type: "failed", stage: "download" });
    expect(timetableStore.replace).not.toHaveBeenCalled();
    expect(ofType(TimetableUpdateFailed)[0]?.stage).toBe("download");
    expect(ofType(TimetableExpiring)).toHaveLength(1);
  });

  it("should report a file that can't be read", async () => {
    const { useCase, timetableStore, ofType } = setup({
      readError: new TimetableSourceError("metrovalencia", "Missing required GTFS file: trips.txt"),
    });

    const result = await useCase.execute("metrovalencia", now);

    expect(result).toMatchObject({ type: "failed", stage: "read" });
    expect(timetableStore.replace).not.toHaveBeenCalled();
    expect(ofType(TimetableUpdateFailed)[0]?.reason).toContain("trips.txt");
  });

  it("should let unexpected errors through", async () => {
    const { useCase } = setup({ fetched: new Error("bug") });

    await expect(useCase.execute("metrovalencia", now)).rejects.toThrow("bug");
  });

  it("should reject a timetable that fails the update policy", async () => {
    const { useCase, versions, timetableStore, ofType } = setup({
      current: version("old", "2027-06-30", 10),
      fetched: { checksum: "truncated", timetable: timetable("2027-06-30", 2) },
    });

    const result = await useCase.execute("metrovalencia", now);

    expect(result).toEqual({
      type: "rejected",
      problems: [{ type: "shrunk", part: "trips", previous: 10, incoming: 2 }],
    });
    expect(timetableStore.replace).not.toHaveBeenCalled();
    expect(versions.save).not.toHaveBeenCalled();
    expect(ofType(TimetableUpdateRejected)[0]?.checksum).toBe("truncated");
  });

  it("should reject a timetable that already ended", async () => {
    const { useCase } = setup({ fetched: { checksum: "x", timetable: timetable("2026-12-15") } });

    const result = await useCase.execute("metrovalencia", now);

    expect(result).toEqual({
      type: "rejected",
      problems: [{ type: "not_running_today", from: "2026-12-13", to: "2026-12-15" }],
    });
  });

  it("should report a network that isn't declared", async () => {
    const { useCase, source } = setup();

    expect(await useCase.execute("emt", now)).toEqual({ type: "unknown_network", network: "emt" });
    expect(await useCase.execute("Not A Slug", now)).toMatchObject({ type: "unknown_network" });
    expect(source.fetch).not.toHaveBeenCalled();
  });
});
