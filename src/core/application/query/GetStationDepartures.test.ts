import { describe, it, expect, mock } from "bun:test";
import { GetStationDepartures } from "./GetStationDepartures";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import type { LineCatalog } from "@/core/domain/line/LineCatalog";
import type { EventBus } from "@/core/application/event/EventBus";
import type { LiveDepartureProvider } from "@/core/domain/live/LiveDepartureProvider";
import { LiveArrival } from "@/core/domain/live/LiveArrival";
import { StationBoardViewed } from "@/core/application/analytics/StationBoardViewed";
import { LiveSourceDownError } from "@/core/domain/error/LiveSourceDownError";
import { Network } from "@/core/domain/network/Network";
import type { NetworkCatalog } from "@/core/domain/network/NetworkCatalog";
import type { NetworkId } from "@/core/domain/network/NetworkId";
import { TEST_NETWORK } from "@/core/domain/network/TestNetwork";
import { Station } from "@/core/domain/station/Station";
import { StationId } from "@/core/domain/station/StationId";
import { StationName } from "@/core/domain/station/StationName";
import { StationLocation } from "@/core/domain/station/StationLocation";
import { Line } from "@/core/domain/line/Line";
import { LineId } from "@/core/domain/line/LineId";
import { LineName } from "@/core/domain/line/LineName";
import { LineStop } from "@/core/domain/line/LineStop";
import { LineColor } from "@/core/domain/line/LineColor";
import { TimeOfDay } from "@/core/domain/time/TimeOfDay";
import type { ServiceDate } from "@/core/domain/time/ServiceDate";
import type { TimetableQuery } from "@/core/domain/timetable/TimetableQuery";
import type { StationRun } from "@/core/domain/timetable/StationRun";
import { serviceInstant } from "tests/helpers/serviceTime";

const TG = { channel: "telegram" } as const;
const stationId = StationId.of(TEST_NETWORK, "S1");
const xativa = new Station(stationId, new StationName("Xàtiva"), new StationLocation(39.47, -0.37));
const l3 = LineId.of(TEST_NETWORK, "3");
const line3 = new Line(
  l3,
  new LineName("L3"),
  [new LineStop(stationId, 1)],
  new LineColor("DD052C"),
);
const now = serviceInstant("2026-03-18", "14:00:00");
const madrid = new Network(TEST_NETWORK, "Test", "Europe/Madrid");
const dayOf = (d: ServiceDate) => Number(d.value.slice(8, 10));

const runAt = (hhmm: string, headsign = "Rafelbunyol"): StationRun => ({
  departsAt: new TimeOfDay(`${hhmm}:00`),
  routeLineId: l3,
  headsign,
});

function build({
  today = [runAt("14:05"), runAt("14:12", "Aeroport")],
  crossover = [] as StationRun[],
  activeDays = [17, 18],
  live,
}: {
  today?: StationRun[];
  crossover?: StationRun[];
  activeDays?: number[];
  live?: LiveDepartureProvider;
} = {}) {
  const stationDirectory = {
    findById: mock((id: StationId) => Promise.resolve(id.equals(stationId) ? xativa : null)),
  } as unknown as StationDirectory;
  const lineCatalog = {
    servingStation: mock(() => Promise.resolve([line3])),
  } as unknown as LineCatalog;
  const timetableQuery = {
    runsFrom: mock((_s: StationId, date: ServiceDate) =>
      Promise.resolve(
        ({ 17: crossover, 18: today } as Record<number, StationRun[]>)[dayOf(date)] ?? [],
      ),
    ),
    hasServiceOn: mock((_n: NetworkId, date: ServiceDate) =>
      Promise.resolve(activeDays.includes(dayOf(date))),
    ),
  } as unknown as TimetableQuery;
  const networkCatalog: NetworkCatalog = {
    find: mock(() => madrid),
    all: mock(() => [madrid]),
  };
  const eventBus: EventBus = { publish: mock(() => Promise.resolve()) };
  const useCase = new GetStationDepartures(
    stationDirectory,
    lineCatalog,
    timetableQuery,
    networkCatalog,
    eventBus,
    live,
  );
  return { useCase, eventBus, timetableQuery };
}

describe("GetStationDepartures", () => {
  it("should list the station's next departures of every direction, soonest first", async () => {
    const { useCase } = build({
      today: [runAt("14:12", "Aeroport"), runAt("14:05"), runAt("14:20")],
    });

    const result = await useCase.execute("test:S1", now, TG);

    expect(result).toMatchObject({
      type: "departures",
      station: { id: "test:S1", name: "Xàtiva" },
      timezone: "Europe/Madrid",
      liveDown: false,
      departures: [
        {
          line: { id: "3", key: "test:3", color: "DD052C" },
          headsign: "Rafelbunyol",
          time: "14:05",
          minutesRemaining: 5,
          source: "scheduled",
        },
        { headsign: "Aeroport", time: "14:12", minutesRemaining: 12 },
        { headsign: "Rafelbunyol", time: "14:20", minutesRemaining: 20 },
      ],
    });
  });

  it("should show at most the next ten departures", async () => {
    const today = Array.from({ length: 12 }, (_, i) => runAt(`14:${10 + i}`));
    const { useCase } = build({ today });

    const result = await useCase.execute("test:S1", now, TG);

    expect(result.type === "departures" && result.departures.map((d) => d.time)).toEqual(
      today.slice(0, 10).map((r) => r.departsAt.value.slice(0, 5)),
    );
  });

  it("should order by the live time when it changes which train leaves first", async () => {
    const live: LiveDepartureProvider = {
      findLiveArrivals: mock(() => Promise.resolve([new LiveArrival(l3, "Rafelbunyol", 14)])),
    };
    const { useCase } = build({ live });

    const result = await useCase.execute("test:S1", now, TG);

    expect(result).toMatchObject({
      departures: [
        { headsign: "Aeroport", minutesRemaining: 12, source: "scheduled" },
        { headsign: "Rafelbunyol", minutesRemaining: 14, source: "live" },
      ],
    });
  });

  it("should ask the timetable for the next 90 minutes, today and yesterday's late service", async () => {
    const { useCase, timetableQuery } = build();

    await useCase.execute("test:S1", now, TG);

    const calls = (timetableQuery.runsFrom as ReturnType<typeof mock>).mock.calls;
    expect(calls.map((c) => [c[1].value, c[2].value, c[3].value])).toEqual([
      ["2026-03-18", "14:00:00", "15:30:00"],
      ["2026-03-17", "38:00:00", "39:30:00"],
    ]);
  });

  it("should use live times when the provider has them", async () => {
    const live: LiveDepartureProvider = {
      findLiveArrivals: mock(() => Promise.resolve([new LiveArrival(l3, "Rafelbunyol", 7)])),
    };
    const { useCase } = build({ live });

    const result = await useCase.execute("test:S1", now, TG);

    expect(result.type === "departures" && result.departures[0]).toMatchObject({
      minutesRemaining: 7,
      source: "live",
    });
  });

  it("should flag a confirmed live outage and keep scheduled times", async () => {
    const live: LiveDepartureProvider = {
      findLiveArrivals: mock(() =>
        Promise.reject(new LiveSourceDownError("fgv", new Error("timeout"))),
      ),
    };
    const { useCase } = build({ live });

    const result = await useCase.execute("test:S1", now, TG);

    expect(result).toMatchObject({ type: "departures", liveDown: true });
  });

  it("should say nothing leaves soon when the window is empty", async () => {
    const { useCase } = build({ today: [] });

    expect(await useCase.execute("test:S1", now, TG)).toMatchObject({
      type: "no_departures",
      station: { name: "Xàtiva" },
      windowMinutes: 90,
    });
  });

  it("should report a day without service", async () => {
    const { useCase } = build({ activeDays: [] });

    expect(await useCase.execute("test:S1", now, TG)).toEqual({
      type: "no_active_service",
      date: "2026-03-18",
    });
  });

  it("should report an unknown station", async () => {
    const { useCase } = build();

    expect(await useCase.execute("test:NOPE", now, TG)).toEqual({
      type: "station_not_found",
      stationId: "test:NOPE",
    });
  });

  it("should publish what the user viewed", async () => {
    const { useCase, eventBus } = build();

    await useCase.execute("test:S1", now, { ...TG, userId: "u1", mode: "refresh" });

    const event = (eventBus.publish as ReturnType<typeof mock>).mock.calls[0]![0];
    expect(event).toBeInstanceOf(StationBoardViewed);
    expect(event).toMatchObject({
      stationId: "test:S1",
      departuresCount: 2,
      source: "scheduled",
      mode: "refresh",
      userId: "u1",
    });
  });
});
