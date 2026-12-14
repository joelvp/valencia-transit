import { describe, it, expect, mock, spyOn } from "bun:test";
import { logger } from "@/config/logger";
import { GetNextDepartures } from "./GetNextDepartures";
import type { StationRepository } from "@/core/domain/station/StationRepository";
import type { LineRepository } from "@/core/domain/line/LineRepository";
import type { RouteRepository } from "@/core/domain/route/RouteRepository";
import type { ScheduleRepository } from "@/core/domain/schedule/ScheduleRepository";
import type { TripRepository } from "@/core/domain/trip/TripRepository";
import type { EventBus } from "@/core/application/event/EventBus";
import type { LiveDepartureProvider } from "@/core/domain/shared/LiveDepartureProvider";
import { LiveArrival } from "@/core/domain/shared/LiveArrival";
import { DepartureSearched } from "@/core/application/analytics/DepartureSearched";
import { DepartureSearchFailed } from "@/core/application/analytics/DepartureSearchFailed";
import { Station } from "@/core/domain/station/Station";
import { StationId } from "@/core/domain/station/StationId";
import { StationName } from "@/core/domain/station/StationName";
import { StationLocation } from "@/core/domain/station/StationLocation";
import { Line } from "@/core/domain/line/Line";
import { LineId } from "@/core/domain/line/LineId";
import { LineName } from "@/core/domain/line/LineName";
import { LineStop } from "@/core/domain/line/LineStop";
import { LineColor } from "@/core/domain/line/LineColor";
import { Trip } from "@/core/domain/trip/Trip";
import { TripId } from "@/core/domain/trip/TripId";
import { RouteId } from "@/core/domain/route/RouteId";
import { ScheduleId } from "@/core/domain/schedule/ScheduleId";
import { PassingTime } from "@/core/domain/trip/PassingTime";
import { TimeOfDay } from "@/core/domain/shared/TimeOfDay";
import { Schedule } from "@/core/domain/schedule/Schedule";
import { Weekdays } from "@/core/domain/schedule/Weekdays";
import { DateRange } from "@/core/domain/schedule/DateRange";
import { ServiceCalendar } from "@/core/domain/shared/ServiceCalendar";
import type { ServiceDate } from "@/core/domain/shared/ServiceDate";
import { serviceInstant } from "tests/helpers/serviceTime";

const TG = { channel: "telegram" } as const;
const originId = new StationId("S1");
const destId = new StationId("S2");
const lineId = new LineId("L3");
const routeId = new RouteId("L3");
const scheduleId = new ScheduleId("SC1");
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
const calendar = new ServiceCalendar("Europe/Madrid");
const dayOf = (d: ServiceDate) => Number(d.value.slice(8, 10));

function tripAt(depart: string, duration = 10): Trip {
  const [h, m] = depart.split(":").map(Number);
  const arrive = `${h}:${String(m! + duration).padStart(2, "0")}:00`;
  return new Trip(
    new TripId(`T${depart}`),
    routeId,
    scheduleId,
    [
      new PassingTime(originId, new TimeOfDay(`${depart}:00`), new TimeOfDay(`${depart}:00`), 1),
      new PassingTime(destId, new TimeOfDay(arrive), new TimeOfDay(arrive), 2),
    ],
    "Direction A",
  );
}

const schedule = new Schedule(
  scheduleId,
  new Weekdays(true, true, true, true, true, true, true),
  new DateRange("2026-01-01", "2026-12-31"),
  [],
);

interface Setup {
  /** Trips returned for today's query (after.hours < 24). */
  today?: Trip[];
  tomorrow?: Trip[];
  lines?: Line[];
  /** Day-of-month numbers with service. */
  activeDays?: number[];
  stations?: Station[];
  live?: LiveDepartureProvider;
}

function build({
  today = [tripAt("14:30")],
  tomorrow = [],
  lines = [line],
  activeDays = [17, 18, 19],
  stations = [origin, destination],
  live,
}: Setup = {}) {
  const stationRepo = {
    findById: mock((id: StationId) =>
      Promise.resolve(stations.find((s) => s.id.equals(id)) ?? null),
    ),
  } as unknown as StationRepository;
  const lineRepo = {
    findByStationIds: mock(() => Promise.resolve(lines)),
  } as unknown as LineRepository;
  const routeRepo = {
    findLineIdsByRouteIds: mock(() => Promise.resolve(new Map([["L3", "L3"]]))),
  } as unknown as RouteRepository;
  const scheduleRepo = {
    findActiveOn: mock((d: ServiceDate) =>
      Promise.resolve(activeDays.includes(dayOf(d)) ? [schedule] : []),
    ),
  } as unknown as ScheduleRepository;
  const tripRepo = {
    findDeparturesFromStation: mock((_s: unknown, after: TimeOfDay) =>
      Promise.resolve(after.hours >= 24 ? [] : after.hours === 0 ? tomorrow : today),
    ),
  } as unknown as TripRepository;
  const eventBus: EventBus = { publish: mock(() => Promise.resolve()) };
  const useCase = new GetNextDepartures(
    stationRepo,
    lineRepo,
    scheduleRepo,
    tripRepo,
    routeRepo,
    eventBus,
    calendar,
    live,
  );
  return { useCase, eventBus };
}

const events = (eventBus: EventBus) =>
  (eventBus.publish as ReturnType<typeof mock>).mock.calls.map((c) => c[0]);

describe("GetNextDepartures", () => {
  it("should return departures as views with the serving line", async () => {
    const { useCase } = build();

    const result = await useCase.execute("S1", "S2", now, TG);

    expect(result).toEqual({
      type: "departures",
      origin: { id: "S1", name: "Xàtiva" },
      destination: { id: "S2", name: "Colón" },
      departures: [
        {
          time: "14:30",
          minutesRemaining: 30,
          line: { id: "L3", color: "DD052C" },
          headsign: "Direction A",
          durationMinutes: 10,
          source: "scheduled",
        },
      ],
      firstTomorrow: null,
      lineId: "L3",
      searchedAt: now,
    });
  });

  it("should publish DepartureSearched with source, count, mode and context", async () => {
    const { useCase, eventBus } = build();

    await useCase.execute("S1", "S2", now, { ...TG, mode: "wizard", userId: "u1" });

    const [event] = events(eventBus);
    expect(event).toBeInstanceOf(DepartureSearched);
    expect(event).toMatchObject({
      originStationId: "S1",
      destinationStationId: "S2",
      resultsCount: 1,
      source: "scheduled",
      mode: "wizard",
      userId: "u1",
    });
  });

  it("should append the first departure tomorrow when the board is not full", async () => {
    const { useCase } = build({ tomorrow: [tripAt("06:00")] });

    const result = await useCase.execute("S1", "S2", now, TG);

    expect(result.type === "departures" && result.firstTomorrow?.time).toBe("06:00");
  });

  it("should return station_not_found and publish the event with the found ids", async () => {
    const { useCase, eventBus } = build({ stations: [origin] });

    const result = await useCase.execute("S1", "S2", now, TG);

    expect(result).toEqual({ type: "station_not_found", stationId: "S2" });
    expect(events(eventBus)[0]).toMatchObject({
      reason: "station_not_found",
      originStationId: "S1",
    });
  });

  it("should return no_active_service when no schedule runs today", async () => {
    const { useCase, eventBus } = build({ activeDays: [] });

    const result = await useCase.execute("S1", "S2", now, TG);

    expect(result.type).toBe("no_active_service");
    expect(events(eventBus)[0]).toMatchObject({ reason: "no_active_service" });
  });

  it("should return no_more_today with the first departure tomorrow", async () => {
    const { useCase, eventBus } = build({ today: [], tomorrow: [tripAt("06:00")] });

    const result = await useCase.execute("S1", "S2", now, TG);

    expect(result.type).toBe("no_more_today");
    expect(result.type === "no_more_today" && result.firstTomorrow?.time).toBe("06:00");
    expect(result.type === "no_more_today" && result.lineId).toBe("L3");
    expect(events(eventBus)[0]).toMatchObject({ reason: "no_more_today" });
  });

  it("should return no_more_today without first tomorrow when there is no service tomorrow", async () => {
    const { useCase } = build({ today: [], activeDays: [17, 18] });

    const result = await useCase.execute("S1", "S2", now, TG);

    expect(result).toMatchObject({ type: "no_more_today", firstTomorrow: null });
  });

  it("should return not_connected when no line serves both stations", async () => {
    const { useCase, eventBus } = build({ today: [], lines: [], activeDays: [17, 18] });

    const result = await useCase.execute("S1", "S2", now, TG);

    expect(result.type).toBe("not_connected");
    expect(events(eventBus)[0]).toMatchObject({
      reason: "not_connected",
      originStationId: "S1",
      destinationStationId: "S2",
    });
  });

  it("should return no_service when lines exist and tomorrow runs but nothing connects the stations", async () => {
    const { useCase, eventBus } = build({ today: [], tomorrow: [] });

    const result = await useCase.execute("S1", "S2", now, TG);

    expect(result.type).toBe("no_service");
    expect(events(eventBus)[0]).toMatchObject({ reason: "no_service" });
  });

  it("should merge live arrivals into the departures", async () => {
    const live: LiveDepartureProvider = {
      findLiveArrivals: mock(() => Promise.resolve([new LiveArrival(lineId, "Direction A", 5)])),
    };
    const { useCase, eventBus } = build({ live });

    const result = await useCase.execute("S1", "S2", now, TG);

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

    const result = await useCase.execute("S1", "S2", now, TG);

    expect(result.type === "departures" && result.departures.map((d) => d.source)).toEqual([
      "scheduled",
    ]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("should not publish anything beyond the outcome event", async () => {
    const { useCase, eventBus } = build();
    await useCase.execute("S1", "S2", now, TG);
    expect(events(eventBus).every((e) => !(e instanceof DepartureSearchFailed))).toBe(true);
  });
});
