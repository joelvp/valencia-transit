import { describe, it, expect, mock, spyOn } from "bun:test";
import { logger } from "@/config/logger";
import { GetNextDepartures } from "./GetNextDepartures";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import type { LineCatalog } from "@/core/domain/line/LineCatalog";
import type { EventBus } from "@/core/application/event/EventBus";
import type { LiveDepartureProvider } from "@/core/domain/live/LiveDepartureProvider";
import { LiveArrival } from "@/core/domain/live/LiveArrival";
import { DepartureSearched } from "@/core/application/analytics/DepartureSearched";
import { DepartureSearchFailed } from "@/core/application/analytics/DepartureSearchFailed";
import { LiveSourceDownError } from "@/core/domain/error/LiveSourceDownError";
import { Network } from "@/core/domain/network/Network";
import type { NetworkCatalog } from "@/core/domain/network/NetworkCatalog";
import { NetworkId } from "@/core/domain/network/NetworkId";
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
import type { TimetableRun } from "@/core/domain/timetable/TimetableRun";
import { serviceInstant } from "tests/helpers/serviceTime";

const TG = { channel: "telegram" } as const;
const originId = StationId.of(TEST_NETWORK, "S1");
const destId = StationId.of(TEST_NETWORK, "S2");
const lineId = LineId.of(TEST_NETWORK, "3");
const station = (id: StationId, name: string) =>
  new Station(id, new StationName(name), new StationLocation(39.47, -0.37));
const origin = station(originId, "Xàtiva");
const destination = station(destId, "Colón");
const line = new Line(
  lineId,
  new LineName("L3"),
  [new LineStop(originId, 1), new LineStop(destId, 2)],
  new LineColor("DD052C"),
);
const now = serviceInstant("2026-03-18", "14:00:00");
const madrid = new Network(TEST_NETWORK, "Test", "Europe/Madrid");
const dayOf = (d: ServiceDate) => Number(d.value.slice(8, 10));

function runAt(depart: string, duration = 10): TimetableRun {
  const [h, m] = depart.split(":").map(Number);
  return {
    departsAt: new TimeOfDay(`${depart}:00`),
    arrivesAt: new TimeOfDay(`${h}:${String(m! + duration).padStart(2, "0")}:00`),
    routeLineId: lineId,
    headsign: "Direction A",
  };
}

interface Setup {
  /** Runs for today's service date. */
  today?: TimetableRun[];
  /** Runs for yesterday's service date (post-midnight departures). */
  crossover?: TimetableRun[];
  tomorrow?: TimetableRun[];
  lines?: Line[];
  /** Day-of-month numbers with service. */
  activeDays?: number[];
  stations?: Station[];
  networks?: Network[];
  live?: LiveDepartureProvider;
}

function build({
  today = [runAt("14:30")],
  crossover = [],
  tomorrow = [],
  lines = [line],
  activeDays = [17, 18, 19],
  stations = [origin, destination],
  networks = [madrid],
  live,
}: Setup = {}) {
  const stationDirectory = {
    findById: mock((id: StationId) =>
      Promise.resolve(stations.find((s) => s.id.equals(id)) ?? null),
    ),
  } as unknown as StationDirectory;
  const lineCatalog = {
    servingBoth: mock(() => Promise.resolve(lines)),
  } as unknown as LineCatalog;
  const timetableQuery: TimetableQuery = {
    runsBetween: mock((_o: StationId, _d: StationId, date: ServiceDate) =>
      Promise.resolve(
        { 17: crossover, 18: today, 19: tomorrow }[dayOf(date) as 17 | 18 | 19] ?? [],
      ),
    ),
    runsFrom: mock(() => Promise.resolve([])),
    hasServiceOn: mock((_n: NetworkId, date: ServiceDate) =>
      Promise.resolve(activeDays.includes(dayOf(date))),
    ),
  };
  const networkCatalog: NetworkCatalog = {
    find: mock((id: NetworkId) => networks.find((n) => n.id.equals(id)) ?? null),
    all: mock(() => networks),
  };
  const eventBus: EventBus = { publish: mock(() => Promise.resolve()) };
  const useCase = new GetNextDepartures(
    stationDirectory,
    lineCatalog,
    timetableQuery,
    networkCatalog,
    eventBus,
    live,
  );
  return { useCase, eventBus, stationDirectory, timetableQuery };
}

const events = (eventBus: EventBus) =>
  (eventBus.publish as ReturnType<typeof mock>).mock.calls.map((c) => c[0]);

describe("GetNextDepartures", () => {
  it("should return departures as views with the serving line", async () => {
    const { useCase } = build();

    const result = await useCase.execute("test:S1", "test:S2", now, TG);

    expect(result).toEqual({
      type: "departures",
      origin: { id: "test:S1", network: "test", name: "Xàtiva" },
      destination: { id: "test:S2", network: "test", name: "Colón" },
      departures: [
        {
          time: "14:30",
          minutesRemaining: 30,
          line: { id: "3", key: "test:3", color: "DD052C" },
          headsign: "Direction A",
          durationMinutes: 10,
          source: "scheduled",
        },
      ],
      firstTomorrow: null,
      lineId: "3",
      timezone: "Europe/Madrid",
      searchedAt: now,
      liveDown: false,
      liveAnswered: false,
    });
  });

  it("should publish DepartureSearched with source, count, mode and context", async () => {
    const { useCase, eventBus } = build();

    await useCase.execute("test:S1", "test:S2", now, { ...TG, mode: "wizard", userId: "u1" });

    const [event] = events(eventBus);
    expect(event).toBeInstanceOf(DepartureSearched);
    expect(event).toMatchObject({
      originStationId: "test:S1",
      destinationStationId: "test:S2",
      resultsCount: 1,
      source: "scheduled",
      mode: "wizard",
      userId: "u1",
    });
  });

  it("should append the first departure tomorrow when the board is not full", async () => {
    const { useCase } = build({ tomorrow: [runAt("06:00")] });

    const result = await useCase.execute("test:S1", "test:S2", now, TG);

    expect(result.type === "departures" && result.firstTomorrow?.time).toBe("06:00");
  });

  it("should return station_not_found and publish the event with the found ids", async () => {
    const { useCase, eventBus } = build({ stations: [origin] });

    const result = await useCase.execute("test:S1", "test:S2", now, TG);

    expect(result).toEqual({ type: "station_not_found", stationId: "test:S2" });
    expect(events(eventBus)[0]).toMatchObject({
      reason: "station_not_found",
      originStationId: "test:S1",
    });
  });

  it("should return no_active_service when no schedule runs today", async () => {
    const { useCase, eventBus } = build({ activeDays: [] });

    const result = await useCase.execute("test:S1", "test:S2", now, TG);

    expect(result.type).toBe("no_active_service");
    expect(events(eventBus)[0]).toMatchObject({ reason: "no_active_service" });
  });

  it("should return no_more_today with the first departure tomorrow", async () => {
    const { useCase, eventBus } = build({ today: [], tomorrow: [runAt("06:00")] });

    const result = await useCase.execute("test:S1", "test:S2", now, TG);

    expect(result.type).toBe("no_more_today");
    expect(result.type === "no_more_today" && result.firstTomorrow?.time).toBe("06:00");
    expect(result.type === "no_more_today" && result.lineId).toBe("3");
    expect(events(eventBus)[0]).toMatchObject({ reason: "no_more_today" });
  });

  it("should return no_more_today without first tomorrow when there is no service tomorrow", async () => {
    const { useCase } = build({ today: [], activeDays: [17, 18] });

    const result = await useCase.execute("test:S1", "test:S2", now, TG);

    expect(result).toMatchObject({
      type: "no_more_today",
      firstTomorrow: null,
      timezone: "Europe/Madrid",
    });
  });

  it("should return not_connected when no line serves both stations", async () => {
    const { useCase, eventBus } = build({ today: [], lines: [], activeDays: [17, 18] });

    const result = await useCase.execute("test:S1", "test:S2", now, TG);

    expect(result.type).toBe("not_connected");
    expect(events(eventBus)[0]).toMatchObject({
      reason: "not_connected",
      originStationId: "test:S1",
      destinationStationId: "test:S2",
    });
  });

  it("should return no_service when lines exist and tomorrow runs but nothing connects the stations", async () => {
    const { useCase, eventBus } = build({ today: [], tomorrow: [] });

    const result = await useCase.execute("test:S1", "test:S2", now, TG);

    expect(result.type).toBe("no_service");
    expect(events(eventBus)[0]).toMatchObject({ reason: "no_service" });
  });

  it("should merge live arrivals into the departures", async () => {
    const live: LiveDepartureProvider = {
      findLiveArrivals: mock(() => Promise.resolve([new LiveArrival(lineId, "Direction A", 5)])),
    };
    const { useCase, eventBus } = build({ live });

    const result = await useCase.execute("test:S1", "test:S2", now, TG);

    expect(result.type === "departures" && result.departures.map((d) => d.source)).toEqual([
      "live",
      "scheduled",
    ]);
    expect(events(eventBus)[0]).toMatchObject({ source: "mixed" });
  });

  it("should fall back to scheduled and warn when the live provider throws", async () => {
    const warn = spyOn(logger, "warn").mockImplementation(() => undefined as never);
    const live: LiveDepartureProvider = {
      findLiveArrivals: mock(() => Promise.reject(new Error("boom"))),
    };
    const { useCase } = build({ live });

    const result = await useCase.execute("test:S1", "test:S2", now, TG);

    expect(result.type === "departures" && result.departures.map((d) => d.source)).toEqual([
      "scheduled",
    ]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("should flag liveAnswered when the source answers, even without these trains", async () => {
    const run = (findLiveArrivals: LiveDepartureProvider["findLiveArrivals"]) =>
      build({ live: { findLiveArrivals } }).useCase.execute("test:S1", "test:S2", now, TG);

    expect(await run(async () => [])).toMatchObject({ liveAnswered: true, liveDown: false });
    expect(await run(() => Promise.reject(new Error("boom")))).toMatchObject({
      liveAnswered: false,
    });
  });

  it("should look up live arrivals in the background only on an automatic refresh", async () => {
    const findLiveArrivals = mock<LiveDepartureProvider["findLiveArrivals"]>(async () => []);
    const { useCase } = build({ live: { findLiveArrivals } });

    await useCase.execute("test:S1", "test:S2", now, TG);
    await useCase.execute("test:S1", "test:S2", now, { ...TG, mode: "auto_refresh" });

    expect(findLiveArrivals.mock.calls.map((call) => call[2])).toEqual([
      "interactive",
      "background",
    ]);
  });

  it("should flag liveDown only when the live source is confirmed down", async () => {
    const warn = spyOn(logger, "warn").mockImplementation(() => undefined as never);
    const failing = (error: Error) =>
      build({ live: { findLiveArrivals: () => Promise.reject(error) } });

    const down = await failing(
      new LiveSourceDownError("test", new Error("timeout")),
    ).useCase.execute("test:S1", "test:S2", now, TG);
    const oneOff = await failing(new Error("timeout")).useCase.execute(
      "test:S1",
      "test:S2",
      now,
      TG,
    );

    expect(down.type === "departures" && down.liveDown).toBe(true);
    expect(oneOff.type === "departures" && oneOff.liveDown).toBe(false);
    warn.mockRestore();
  });

  it("should not publish anything beyond the outcome event", async () => {
    const { useCase, eventBus } = build();
    await useCase.execute("test:S1", "test:S2", now, TG);
    expect(events(eventBus).every((e) => !(e instanceof DepartureSearchFailed))).toBe(true);
  });

  it("should return station_not_found for a malformed id without touching the directory", async () => {
    const { useCase, eventBus, stationDirectory } = build();

    const result = await useCase.execute("S1", "test:S2", now, TG);

    expect(result).toEqual({ type: "station_not_found", stationId: "S1" });
    expect(stationDirectory.findById).toHaveBeenCalledTimes(1);
    expect(events(eventBus)[0]).toMatchObject({ reason: "station_not_found" });
  });

  it("should return station_not_found when the origin network is not configured", async () => {
    const { useCase } = build({ networks: [] });

    const result = await useCase.execute("test:S1", "test:S2", now, TG);

    expect(result).toEqual({ type: "station_not_found", stationId: "test:S1" });
  });

  it("should return not_connected across networks without querying the timetable", async () => {
    const elsewhere = new Station(
      StationId.of(new NetworkId("other"), "S2"),
      new StationName("Colón"),
      new StationLocation(40, -3),
    );
    const { useCase, eventBus, timetableQuery } = build({ stations: [origin, elsewhere] });

    const result = await useCase.execute("test:S1", "other:S2", now, TG);

    expect(result.type).toBe("not_connected");
    expect(events(eventBus)[0]).toMatchObject({ reason: "not_connected" });
    expect(timetableQuery.runsBetween).not.toHaveBeenCalled();
  });

  it("should read the clock in the origin network's timezone", async () => {
    const { useCase, timetableQuery } = build({
      networks: [new Network(TEST_NETWORK, "Test", "Asia/Tokyo")],
    });

    const result = await useCase.execute("test:S1", "test:S2", now, TG);

    // 14:00 Madrid is 22:00 in Tokyo, same civil day
    const [, , date, after] = (timetableQuery.runsBetween as ReturnType<typeof mock>).mock
      .calls[0]!;
    expect(date.value).toBe("2026-03-18");
    expect(after.value).toBe("22:00:00");
    expect(result.type === "departures" && result.timezone).toBe("Asia/Tokyo");
  });

  it("should ask yesterday's service for post-midnight runs", async () => {
    const { useCase, timetableQuery } = build({ crossover: [runAt("25:00")], today: [] });

    const result = await useCase.execute("test:S1", "test:S2", now, TG);

    const calls = (timetableQuery.runsBetween as ReturnType<typeof mock>).mock.calls;
    expect(calls.some(([, , d, a]) => d.value === "2026-03-17" && a.value === "38:00:00")).toBe(
      true,
    );
    expect(result.type === "departures" && result.departures.map((d) => d.time)).toEqual(["25:00"]);
  });
});
