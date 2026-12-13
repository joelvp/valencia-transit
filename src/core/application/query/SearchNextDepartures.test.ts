import { describe, it, expect, mock, spyOn } from "bun:test";
import { logger } from "@/config/logger";
import { SearchNextDepartures } from "./SearchNextDepartures";
import type { StationRepository } from "@/core/domain/station/StationRepository";
import type { LineRepository } from "@/core/domain/line/LineRepository";
import type { RouteRepository } from "@/core/domain/route/RouteRepository";
import type { ScheduleRepository } from "@/core/domain/schedule/ScheduleRepository";
import type { TripRepository } from "@/core/domain/trip/TripRepository";
import type { EventBus } from "@/core/application/event/EventBus";
import { DepartureSearched } from "@/core/application/analytics/DepartureSearched";
import { DepartureSearchFailed } from "@/core/application/analytics/DepartureSearchFailed";
import { StationDisambiguationShown } from "@/core/application/analytics/StationDisambiguationShown";
import type { LiveDepartureProvider } from "@/core/domain/shared/LiveDepartureProvider";
import { LiveArrival } from "@/core/domain/shared/LiveArrival";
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
import { StationNotFoundError } from "@/core/domain/error/StationNotFoundError";
import { StationsNotConnectedError } from "@/core/domain/error/StationsNotConnectedError";
import { NoServiceError } from "@/core/domain/error/NoServiceError";
import { NoActiveServiceError } from "@/core/domain/error/NoActiveServiceError";
import { TransportType } from "@/core/domain/shared/TransportType";
import { ServiceCalendar } from "@/core/domain/shared/ServiceCalendar";
import type { ServiceDate } from "@/core/domain/shared/ServiceDate";
import { serviceInstant } from "tests/helpers/serviceTime";

const TG = { channel: "telegram" } as const;

const originId = new StationId("S1");
const destId = new StationId("S2");
// lineId and routeId share the same value so SearchNextDepartures filter passes
const lineId = new LineId("L3");
const routeId = new RouteId("L3");
const scheduleId = new ScheduleId("SC1");

const origin = new Station(originId, new StationName("Xàtiva"), new StationLocation(39.47, -0.37), [
  TransportType.METRO,
]);
const destination = new Station(
  destId,
  new StationName("Colón"),
  new StationLocation(39.48, -0.36),
  [TransportType.METRO],
);

const line = new Line(lineId, new LineName("L3"), [
  new LineStop(originId, 1),
  new LineStop(destId, 2),
]);

const now = serviceInstant("2026-03-18", "14:00:00");
const calendar = new ServiceCalendar("Europe/Madrid");
const dayOf = (serviceDate: ServiceDate) => Number(serviceDate.value.slice(8, 10));

const trip = new Trip(
  new TripId("T1"),
  routeId,
  scheduleId,
  [
    new PassingTime(originId, new TimeOfDay("14:30:00"), new TimeOfDay("14:30:00"), 1),
    new PassingTime(destId, new TimeOfDay("14:40:00"), new TimeOfDay("14:40:00"), 2),
  ],
  "Direction A",
);

function makeSchedule(): Schedule {
  return new Schedule(
    scheduleId,
    new Weekdays(true, true, true, true, true, true, true),
    new DateRange("2026-01-01", "2026-12-31"),
    [],
  );
}

function makeRepos(
  overrides: Partial<{
    findByName: (name: string) => Promise<Station | null>;
    searchByName: (query: string) => Promise<Station[]>;
    findByStationIds: () => Promise<Line[]>;
    findActiveOn: (serviceDate: ServiceDate) => Promise<Schedule[]>;
    /* eslint-disable @typescript-eslint/no-explicit-any */
    findDeparturesFromStation: (...args: any[]) => Promise<Trip[]>;
  }>,
): {
  stationRepo: StationRepository;
  lineRepo: LineRepository;
  routeRepo: RouteRepository;
  scheduleRepo: ScheduleRepository;
  tripRepo: TripRepository;
  eventBus: EventBus;
} {
  const stationRepo: StationRepository = {
    findByName: mock(overrides.findByName ?? (() => Promise.resolve(null))),
    searchByName: mock(overrides.searchByName ?? (() => Promise.resolve([]))),
    findAll: mock(() => Promise.resolve([])),
    findById: mock(() => Promise.resolve(null)),
    save: mock(() => Promise.resolve()),
    saveAll: mock(() => Promise.resolve()),
    deleteByFeedId: mock(() => Promise.resolve()),
    updateTransportTypes: mock(() => Promise.resolve()),
  };
  const lineRepo: LineRepository = {
    findByStationIds: mock(overrides.findByStationIds ?? (() => Promise.resolve([line]))),
    findAll: mock(() => Promise.resolve([])),
    saveMany: mock(() => Promise.resolve()),
    deleteByFeedId: mock(() => Promise.resolve()),
  };
  // routeId and lineId share value "L3" in tests — mock maps routeId → lineId directly
  const routeRepo: RouteRepository = {
    findLineIdsByRouteIds: mock(() => Promise.resolve(new Map([["L3", "L3"]]))),
    saveMany: mock(() => Promise.resolve()),
    deleteByFeedId: mock(() => Promise.resolve()),
  };
  const scheduleRepo: ScheduleRepository = {
    findActiveOn: mock(overrides.findActiveOn ?? (() => Promise.resolve([makeSchedule()]))),
    findById: mock(() => Promise.resolve(null)),
    save: mock(() => Promise.resolve()),
    saveAll: mock(() => Promise.resolve()),
    deleteByFeedId: mock(() => Promise.resolve()),
  };
  const tripRepo: TripRepository = {
    findDeparturesFromStation: mock(
      overrides.findDeparturesFromStation ??
        // Excludes the crossover query (after.hours >= 24) so the default fixture isn't duplicated.
        ((_stationId: unknown, after: TimeOfDay) =>
          Promise.resolve(after.hours >= 24 ? [] : [trip])),
    ),
    findByRouteAndSchedule: mock(() => Promise.resolve([])),
    save: mock(() => Promise.resolve()),
    saveAll: mock(() => Promise.resolve()),
    deleteByFeedId: mock(() => Promise.resolve()),
  };
  const eventBus: EventBus = {
    publish: mock(() => Promise.resolve()),
  };
  return { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus };
}

describe("SearchNextDepartures", () => {
  it("should return departures for a valid origin and destination", async () => {
    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    const result = await useCase.execute("Xàtiva", "Colón", now, TG);

    expect(result.type).toBe("departures");
    if (result.type !== "departures") return;
    expect(result.data.origin).toEqual(origin);
    expect(result.data.destination).toEqual(destination);
    expect(result.data.departures).toHaveLength(1);
    expect(result.data.departures[0]!.lineName).toBe("L3");
    expect(result.data.departures[0]!.headsign).toBe("Direction A");
    expect(result.data.searchedAt).toEqual(now);
  });

  it("should publish a DepartureSearched event", async () => {
    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    await useCase.execute("Xàtiva", "Colón", now, TG);

    expect(eventBus.publish).toHaveBeenCalledTimes(1);
  });

  it("should fall back to searchByName when findByName returns null", async () => {
    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: () => Promise.resolve(null),
      searchByName: (query) =>
        Promise.resolve(query === "Xàtiva" ? [origin] : query === "Colón" ? [destination] : []),
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    const result = await useCase.execute("Xàtiva", "Colón", now, TG);

    expect(result.type).toBe("departures");
    if (result.type !== "departures") return;
    expect(result.data.origin).toEqual(origin);
    expect(result.data.destination).toEqual(destination);
  });

  it("should throw StationNotFoundError when station cannot be resolved", async () => {
    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: () => Promise.resolve(null),
      searchByName: () => Promise.resolve([]),
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    expect(useCase.execute("Unknown", "Colón", now, TG)).rejects.toBeInstanceOf(
      StationNotFoundError,
    );
  });

  it("should return disambiguation when origin has multiple matches", async () => {
    const station3 = new Station(
      new StationId("S3"),
      new StationName("Àngel Guimerà"),
      new StationLocation(39.46, -0.38),
      [TransportType.METRO],
    );

    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: () => Promise.resolve(null),
      searchByName: () => Promise.resolve([origin, destination, station3]),
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    const result = await useCase.execute("Xàtiva", "Colón", now, TG);

    expect(result.type).toBe("disambiguation");
    if (result.type !== "disambiguation") return;
    expect(result.field).toBe("origin");
    expect(result.candidates).toHaveLength(3);
    expect(result.otherName).toBe("Colón");
  });

  it("should return disambiguation when destination has multiple matches", async () => {
    const station3 = new Station(
      new StationId("S3"),
      new StationName("Àngel Guimerà"),
      new StationLocation(39.46, -0.38),
      [TransportType.METRO],
    );

    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) => Promise.resolve(name === "Xàtiva" ? origin : null),
      searchByName: () => Promise.resolve([destination, station3]),
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    const result = await useCase.execute("Xàtiva", "Colón", now, TG);

    expect(result.type).toBe("disambiguation");
    if (result.type !== "disambiguation") return;
    expect(result.field).toBe("destination");
    expect(result.candidates).toHaveLength(2);
    expect(result.otherName).toBe("Xàtiva");
  });

  it("should throw StationsNotConnectedError when no trips and no official lines", async () => {
    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findDeparturesFromStation: () => Promise.resolve([]),
      findByStationIds: () => Promise.resolve([]),
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    expect(useCase.execute("Xàtiva", "Colón", now, TG)).rejects.toBeInstanceOf(
      StationsNotConnectedError,
    );
  });

  it("should throw NoServiceError when official lines exist but no trips today or tomorrow", async () => {
    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findDeparturesFromStation: () => Promise.resolve([]),
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    expect(useCase.execute("Xàtiva", "Colón", now, TG)).rejects.toBeInstanceOf(NoServiceError);
  });

  it("should throw NoActiveServiceError when no schedules active", async () => {
    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findActiveOn: () => Promise.resolve([]),
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    expect(useCase.execute("Xàtiva", "Colón", now, TG)).rejects.toBeInstanceOf(
      NoActiveServiceError,
    );
  });

  it("should limit results to maxDepartures", async () => {
    const manyTrips = Array.from(
      { length: 10 },
      (_, i) =>
        new Trip(
          new TripId(`T${i}`),
          routeId,
          scheduleId,
          [
            new PassingTime(
              originId,
              new TimeOfDay(`14:${String(i * 3).padStart(2, "0")}:00`),
              new TimeOfDay(`14:${String(i * 3).padStart(2, "0")}:00`),
              1,
            ),
            new PassingTime(
              destId,
              new TimeOfDay(`14:${String(i * 3 + 2).padStart(2, "0")}:00`),
              new TimeOfDay(`14:${String(i * 3 + 2).padStart(2, "0")}:00`),
              2,
            ),
          ],
          null,
        ),
    );

    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findDeparturesFromStation: (_stationId, after) =>
        Promise.resolve(after.hours >= 24 ? [] : manyTrips),
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
      undefined,
      3,
    );
    const result = await useCase.execute("Xàtiva", "Colón", now, TG);

    expect(result.type).toBe("departures");
    if (result.type !== "departures") return;
    expect(result.data.departures).toHaveLength(3);
  });

  it("should return no_more_today when no departures remain and find first tomorrow", async () => {
    // Trips only at 06:00 — querying at 23:00 yields nothing today
    const lateNow = serviceInstant("2026-03-18", "23:00:00");
    const earlyTrip = new Trip(
      new TripId("T-early"),
      routeId,
      scheduleId,
      [
        new PassingTime(originId, new TimeOfDay("06:00:00"), new TimeOfDay("06:00:00"), 1),
        new PassingTime(destId, new TimeOfDay("06:10:00"), new TimeOfDay("06:10:00"), 2),
      ],
      "Direction A",
    );

    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findDeparturesFromStation: (_stationId, after) => {
        // After 23:00 → no trips. After 00:00 (tomorrow query) → return earlyTrip
        if (after.value === "00:00:00") return Promise.resolve([earlyTrip]);
        return Promise.resolve([]);
      },
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    const result = await useCase.execute("Xàtiva", "Colón", lateNow, TG);

    expect(result.type).toBe("no_more_today");
    if (result.type !== "no_more_today") return;
    expect(result.origin).toEqual(origin);
    expect(result.destination).toEqual(destination);
    expect(result.firstTomorrow).not.toBeNull();
    expect(result.firstTomorrow!.departureTime.value).toBe("06:00:00");
  });

  it("should find departures even when line_stations has merged bidirectional sequences", async () => {
    // Regression: must rely on trip.stopsInOrder, not line.connectsInOrder, which can be merged.
    const lineWithMergedSeqs = new Line(lineId, new LineName("L3"), [
      new LineStop(destId, 1), // destination appears first (wrong order in line_stations)
      new LineStop(originId, 7), // origin appears later
    ]);

    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findByStationIds: () => Promise.resolve([lineWithMergedSeqs]),
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    // trip has correct passing_times: origin seq=1, dest seq=2
    const result = await useCase.execute("Xàtiva", "Colón", now, TG);

    expect(result.type).toBe("departures");
    if (result.type !== "departures") return;
    expect(result.data.departures).toHaveLength(1);
  });

  it("should propagate lineColor in no_more_today firstTomorrow", async () => {
    const lateNow = serviceInstant("2026-03-18", "23:00:00");
    const lineWithColor = new Line(
      lineId,
      new LineName("L3"),
      [new LineStop(originId, 1), new LineStop(destId, 2)],
      new LineColor("FF0000"),
    );

    const earlyTrip = new Trip(
      new TripId("T-early"),
      routeId,
      scheduleId,
      [
        new PassingTime(originId, new TimeOfDay("06:00:00"), new TimeOfDay("06:00:00"), 1),
        new PassingTime(destId, new TimeOfDay("06:10:00"), new TimeOfDay("06:10:00"), 2),
      ],
      "Direction A",
    );

    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findByStationIds: () => Promise.resolve([lineWithColor]),
      findDeparturesFromStation: (_stationId, after) => {
        if (after.value === "00:00:00") return Promise.resolve([earlyTrip]);
        return Promise.resolve([]);
      },
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    const result = await useCase.execute("Xàtiva", "Colón", lateNow, TG);

    expect(result.type).toBe("no_more_today");
    if (result.type !== "no_more_today") return;
    expect(result.firstTomorrow).not.toBeNull();
    expect(result.firstTomorrow!.lineColor).toBe("FF0000");
  });

  it("should include post-midnight crossover trips from yesterday's schedule", async () => {
    const earlyMorning = serviceInstant("2026-03-19", "00:04:00");
    const crossoverTrip = new Trip(
      new TripId("T-cross"),
      routeId,
      scheduleId,
      [
        new PassingTime(originId, new TimeOfDay("24:12:00"), new TimeOfDay("24:12:00"), 1),
        new PassingTime(destId, new TimeOfDay("24:22:00"), new TimeOfDay("24:22:00"), 2),
      ],
      "Direction A",
    );
    const sameDayTrip = new Trip(
      new TripId("T-same"),
      routeId,
      scheduleId,
      [
        new PassingTime(originId, new TimeOfDay("05:42:00"), new TimeOfDay("05:42:00"), 1),
        new PassingTime(destId, new TimeOfDay("05:52:00"), new TimeOfDay("05:52:00"), 2),
      ],
      "Direction A",
    );
    const mondaySchedule = makeSchedule();
    const tuesdaySchedule = new Schedule(
      new ScheduleId("SC2"),
      new Weekdays(true, true, true, true, true, true, true),
      new DateRange("2026-01-01", "2026-12-31"),
      [],
    );

    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findActiveOn: (date) => {
        // 23:04 UTC on the 18th is already 00:04 Madrid on the 19th
        if (dayOf(date) === 19) return Promise.resolve([tuesdaySchedule]);
        if (dayOf(date) === 18) return Promise.resolve([mondaySchedule]);
        return Promise.resolve([]);
      },
      findDeparturesFromStation: (_stationId, after) => {
        if (after.hours >= 24) return Promise.resolve([crossoverTrip]);
        return Promise.resolve([sameDayTrip]);
      },
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    const result = await useCase.execute("Xàtiva", "Colón", earlyMorning, TG);

    expect(result.type).toBe("departures");
    if (result.type !== "departures") return;
    expect(result.data.departures).toHaveLength(2);
    // Crossover trip (24:12 = 8 min away) must appear before same-day trip (05:42 = 338 min away)
    expect(result.data.departures[0]!.departureTime.value).toBe("24:12:00");
    expect(result.data.departures[0]!.minutesRemaining).toBe(8);
    expect(result.data.departures[1]!.departureTime.value).toBe("05:42:00");
  });

  it("should query yesterday's schedule for crossover trips even in the afternoon (returns none)", async () => {
    const afternoon = serviceInstant("2026-03-18", "14:00:00");

    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findActiveOn: () => Promise.resolve([makeSchedule()]),
      findDeparturesFromStation: (_stationId, after) => {
        // Yesterday's schedule (queried with an extended/24h+ reference time) has nothing left pending.
        if (after.hours >= 24) return Promise.resolve([]);
        return Promise.resolve([trip]);
      },
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    const result = await useCase.execute("Xàtiva", "Colón", afternoon, TG);

    expect(result.type).toBe("departures");
    if (result.type !== "departures") return;
    expect(result.data.departures).toHaveLength(1);
    expect(result.data.departures[0]!.departureTime.value).toBe("14:30:00");
  });

  it("should return no_more_today with null firstTomorrow when no service tomorrow", async () => {
    const lateNow = serviceInstant("2026-03-18", "23:00:00");

    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findDeparturesFromStation: () => Promise.resolve([]),
      findActiveOn: (date) => {
        // Only today has service, tomorrow doesn't
        if (dayOf(date) === 18) return Promise.resolve([makeSchedule()]);
        return Promise.resolve([]);
      },
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    const result = await useCase.execute("Xàtiva", "Colón", lateNow, TG);

    expect(result.type).toBe("no_more_today");
    if (result.type !== "no_more_today") return;
    expect(result.firstTomorrow).toBeNull();
  });

  it("should merge crossover and today trips and slice to maxDepartures", async () => {
    const earlyMorning = serviceInstant("2026-03-20", "00:05:00");
    const sc2 = new Schedule(
      new ScheduleId("SC2"),
      new Weekdays(true, true, true, true, true, true, true),
      new DateRange("2026-01-01", "2026-12-31"),
      [],
    );

    const makeTrip = (id: string, time: string) =>
      new Trip(
        new TripId(id),
        routeId,
        scheduleId,
        [
          new PassingTime(originId, new TimeOfDay(time), new TimeOfDay(time), 1),
          new PassingTime(destId, new TimeOfDay(time), new TimeOfDay(time), 2),
        ],
        "Direction A",
      );

    // 2 crossover trips from yesterday: 24:09, 24:40
    const crossTrip1 = makeTrip("TC1", "24:09:00");
    const crossTrip2 = makeTrip("TC2", "24:40:00");
    // 4 today trips: 05:30, 06:00, 06:30, 07:00
    const todayTrip1 = makeTrip("TD1", "05:30:00");
    const todayTrip2 = makeTrip("TD2", "06:00:00");
    const todayTrip3 = makeTrip("TD3", "06:30:00");
    const todayTrip4 = makeTrip("TD4", "07:00:00");

    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findActiveOn: (date) => {
        if (dayOf(date) === 20) return Promise.resolve([makeSchedule()]);
        if (dayOf(date) === 19) return Promise.resolve([sc2]);
        return Promise.resolve([]);
      },
      findDeparturesFromStation: (_stationId, after) => {
        if (after.hours >= 24) return Promise.resolve([crossTrip1, crossTrip2]);
        return Promise.resolve([todayTrip1, todayTrip2, todayTrip3, todayTrip4]);
      },
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
      undefined,
      5,
    );
    const result = await useCase.execute("Xàtiva", "Colón", earlyMorning, TG);

    expect(result.type).toBe("departures");
    if (result.type !== "departures") return;
    expect(result.data.departures).toHaveLength(5);
    expect(result.data.departures[0]!.departureTime.value).toBe("24:09:00");
    expect(result.data.departures[1]!.departureTime.value).toBe("24:40:00");
    expect(result.data.departures[2]!.departureTime.value).toBe("05:30:00");
    expect(result.data.departures[3]!.departureTime.value).toBe("06:00:00");
    expect(result.data.departures[4]!.departureTime.value).toBe("06:30:00");
  });

  it("should return only crossover trips when they fill maxDepartures", async () => {
    const earlyMorning = serviceInstant("2026-03-20", "00:05:00");
    const sc2 = new Schedule(
      new ScheduleId("SC2"),
      new Weekdays(true, true, true, true, true, true, true),
      new DateRange("2026-01-01", "2026-12-31"),
      [],
    );

    const makeTrip = (id: string, time: string) =>
      new Trip(
        new TripId(id),
        routeId,
        scheduleId,
        [
          new PassingTime(originId, new TimeOfDay(time), new TimeOfDay(time), 1),
          new PassingTime(destId, new TimeOfDay(time), new TimeOfDay(time), 2),
        ],
        "Direction A",
      );

    // 6 crossover trips from yesterday, every 10 min from 24:06
    const crossTrips = ["24:06:00", "24:16:00", "24:26:00", "24:36:00", "24:46:00", "24:56:00"].map(
      (t, i) => makeTrip(`TC${i}`, t),
    );
    // 3 today trips
    const todayTrips = ["05:00:00", "06:00:00", "07:00:00"].map((t, i) => makeTrip(`TD${i}`, t));

    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findActiveOn: (date) => {
        if (dayOf(date) === 20) return Promise.resolve([makeSchedule()]);
        if (dayOf(date) === 19) return Promise.resolve([sc2]);
        return Promise.resolve([]);
      },
      findDeparturesFromStation: (_stationId, after) => {
        if (after.hours >= 24) return Promise.resolve(crossTrips);
        return Promise.resolve(todayTrips);
      },
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
      undefined,
      5,
    );
    const result = await useCase.execute("Xàtiva", "Colón", earlyMorning, TG);

    expect(result.type).toBe("departures");
    if (result.type !== "departures") return;
    expect(result.data.departures).toHaveLength(5);
    result.data.departures.forEach((d) => {
      expect(d.departureTime.hours).toBeGreaterThanOrEqual(24);
    });
  });

  it("should still include a pending crossover trip when today's schedule already had an earlier departure", async () => {
    // Regression: an earlier departure today no longer hides yesterday's pending crossover trip.
    const earlyMorning = serviceInstant("2026-03-19", "00:30:00");
    const yesterdaySchedule = new Schedule(
      new ScheduleId("SC2"),
      new Weekdays(true, true, true, true, true, true, true),
      new DateRange("2026-01-01", "2026-12-31"),
      [],
    );

    // Still-pending crossover trip from yesterday: 24:50 (00:50 real time)
    const crossoverTrip = new Trip(
      new TripId("T-cross"),
      routeId,
      scheduleId,
      [
        new PassingTime(originId, new TimeOfDay("24:50:00"), new TimeOfDay("24:50:00"), 1),
        new PassingTime(destId, new TimeOfDay("25:00:00"), new TimeOfDay("25:00:00"), 2),
      ],
      "Direction A",
    );
    // Today's future trip: 06:00
    const todayTrip = new Trip(
      new TripId("T-today"),
      routeId,
      scheduleId,
      [
        new PassingTime(originId, new TimeOfDay("06:00:00"), new TimeOfDay("06:00:00"), 1),
        new PassingTime(destId, new TimeOfDay("06:10:00"), new TimeOfDay("06:10:00"), 2),
      ],
      "Direction A",
    );

    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findActiveOn: (date) => {
        if (dayOf(date) === 19) return Promise.resolve([makeSchedule()]);
        if (dayOf(date) === 18) return Promise.resolve([yesterdaySchedule]);
        return Promise.resolve([]);
      },
      findDeparturesFromStation: (_stationId, after) => {
        if (after.hours >= 24) return Promise.resolve([crossoverTrip]);
        return Promise.resolve([todayTrip]);
      },
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    const result = await useCase.execute("Xàtiva", "Colón", earlyMorning, TG);

    expect(result.type).toBe("departures");
    if (result.type !== "departures") return;
    expect(result.data.departures).toHaveLength(2);
    // Crossover trip (24:50 = 20 min away) must still appear, before today's 06:00 trip
    expect(result.data.departures[0]!.departureTime.value).toBe("24:50:00");
    expect(result.data.departures[0]!.minutesRemaining).toBe(20);
    expect(result.data.departures[1]!.departureTime.value).toBe("06:00:00");
  });

  it("should use only today trips when previous-day schedules are empty", async () => {
    const earlyMorning = serviceInstant("2026-03-20", "00:05:00");
    const todayTrip = new Trip(
      new TripId("TD1"),
      routeId,
      scheduleId,
      [
        new PassingTime(originId, new TimeOfDay("05:00:00"), new TimeOfDay("05:00:00"), 1),
        new PassingTime(destId, new TimeOfDay("05:10:00"), new TimeOfDay("05:10:00"), 2),
      ],
      "Direction A",
    );

    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findActiveOn: (date) => {
        // Only the "today" query (Madrid date 20) returns schedules; yesterday returns []
        if (dayOf(date) === 20) return Promise.resolve([makeSchedule()]);
        return Promise.resolve([]);
      },
      findDeparturesFromStation: () => Promise.resolve([todayTrip]),
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    const result = await useCase.execute("Xàtiva", "Colón", earlyMorning, TG);

    expect(result.type).toBe("departures");
    if (result.type !== "departures") return;
    expect(result.data.departures).toHaveLength(1);
    expect(result.data.departures[0]!.departureTime.value).toBe("05:00:00");
  });

  it("should compute minutesRemaining correctly for a 24:xx crossover trip", async () => {
    const earlyMorning = serviceInstant("2026-03-19", "00:08:00");
    const sc2 = new Schedule(
      new ScheduleId("SC2"),
      new Weekdays(true, true, true, true, true, true, true),
      new DateRange("2026-01-01", "2026-12-31"),
      [],
    );
    const crossTrip = new Trip(
      new TripId("TCX"),
      routeId,
      scheduleId,
      [
        new PassingTime(originId, new TimeOfDay("24:16:00"), new TimeOfDay("24:16:00"), 1),
        new PassingTime(destId, new TimeOfDay("24:26:00"), new TimeOfDay("24:26:00"), 2),
      ],
      "Direction A",
    );

    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findActiveOn: (date) => {
        if (dayOf(date) === 19) return Promise.resolve([makeSchedule()]);
        if (dayOf(date) === 18) return Promise.resolve([sc2]);
        return Promise.resolve([]);
      },
      findDeparturesFromStation: (_stationId, after) => {
        if (after.hours >= 24) return Promise.resolve([crossTrip]);
        return Promise.resolve([]);
      },
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    const result = await useCase.execute("Xàtiva", "Colón", earlyMorning, TG);

    expect(result.type).toBe("departures");
    if (result.type !== "departures") return;
    expect(result.data.departures).toHaveLength(1);
    // extendedCurrentTime = 24:08, departure at 24:16 → 8 min
    expect(result.data.departures[0]!.minutesRemaining).toBe(8);
  });

  it("should compute minutesRemaining correctly for a normal trip when service has started", async () => {
    const morningStarted = serviceInstant("2026-03-19", "06:30:00");
    const trip715 = new Trip(
      new TripId("T715"),
      routeId,
      scheduleId,
      [
        new PassingTime(originId, new TimeOfDay("07:15:00"), new TimeOfDay("07:15:00"), 1),
        new PassingTime(destId, new TimeOfDay("07:25:00"), new TimeOfDay("07:25:00"), 2),
      ],
      "Direction A",
    );

    const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
      findByName: (name) =>
        Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      findDeparturesFromStation: (_stationId, after) =>
        Promise.resolve(after.hours >= 24 ? [] : [trip715]),
    });

    const useCase = new SearchNextDepartures(
      stationRepo,
      lineRepo,
      scheduleRepo,
      tripRepo,
      routeRepo,
      eventBus,
      calendar,
    );
    const result = await useCase.execute("Xàtiva", "Colón", morningStarted, TG);

    expect(result.type).toBe("departures");
    if (result.type !== "departures") return;
    expect(result.data.departures).toHaveLength(1);
    // currentTime = 06:30, departure at 07:15 → 45 min
    expect(result.data.departures[0]!.minutesRemaining).toBe(45);
  });

  describe("analytics events", () => {
    type Repos = ReturnType<typeof makeRepos>;
    const byName = (name: string) =>
      Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null);

    function build(repos: Repos, live?: LiveDepartureProvider): SearchNextDepartures {
      return new SearchNextDepartures(
        repos.stationRepo,
        repos.lineRepo,
        repos.scheduleRepo,
        repos.tripRepo,
        repos.routeRepo,
        repos.eventBus,
        calendar,
        live,
      );
    }

    function published<T>(repos: Repos): T {
      return (repos.eventBus.publish as ReturnType<typeof mock>).mock.calls[0]![0] as T;
    }

    it("should publish DepartureSearched with scheduled source and default command mode", async () => {
      const repos = makeRepos({ findByName: byName });

      await build(repos).execute("Xàtiva", "Colón", now, { ...TG, userId: "u1", traceId: "t1" });

      const event = published<DepartureSearched>(repos);
      expect(event).toBeInstanceOf(DepartureSearched);
      expect([event.source, event.mode, event.resultsCount]).toEqual(["scheduled", "command", 1]);
      expect([event.userId, event.traceId]).toEqual(["u1", "t1"]);
    });

    it("should publish the mode given by the caller", async () => {
      const repos = makeRepos({ findByName: byName });

      await build(repos).execute("Xàtiva", "Colón", now, { ...TG, mode: "wizard" });

      expect(published<DepartureSearched>(repos).mode).toBe("wizard");
    });

    it("should publish source live when every departure is live", async () => {
      const repos = makeRepos({ findByName: byName });
      const arrivals = [1, 2, 3, 4, 5].map((m) => new LiveArrival(lineId, "Direction A", m));
      const live: LiveDepartureProvider = {
        findLiveArrivals: mock(() => Promise.resolve(arrivals)),
      };

      await build(repos, live).execute("Xàtiva", "Colón", now, TG);

      expect(published<DepartureSearched>(repos).source).toBe("live");
    });

    it("should publish source mixed when live and scheduled departures are combined", async () => {
      const repos = makeRepos({ findByName: byName });
      const live: LiveDepartureProvider = {
        findLiveArrivals: mock(() => Promise.resolve([new LiveArrival(lineId, "Direction A", 1)])),
      };

      await build(repos, live).execute("Xàtiva", "Colón", now, TG);

      expect(published<DepartureSearched>(repos).source).toBe("mixed");
    });

    it("should publish station_not_found without any station id for an unknown origin", async () => {
      const repos = makeRepos({ findByName: () => Promise.resolve(null) });

      await expect(
        build(repos).execute("Unknown", "Colón", now, { ...TG, mode: "text" }),
      ).rejects.toThrow(StationNotFoundError);

      const event = published<DepartureSearchFailed>(repos);
      expect(event).toBeInstanceOf(DepartureSearchFailed);
      expect([event.reason, event.mode]).toEqual(["station_not_found", "text"]);
      expect([event.originStationId, event.destinationStationId]).toEqual([undefined, undefined]);
      expect(JSON.stringify(event)).not.toContain("Unknown");
    });

    it("should publish station_not_found with the resolved origin for an unknown destination", async () => {
      const repos = makeRepos({
        findByName: (name) => Promise.resolve(name === "Xàtiva" ? origin : null),
      });

      await expect(build(repos).execute("Xàtiva", "Nowhere", now, TG)).rejects.toThrow(
        StationNotFoundError,
      );

      const event = published<DepartureSearchFailed>(repos);
      expect([event.reason, event.originStationId, event.destinationStationId]).toEqual([
        "station_not_found",
        "S1",
        undefined,
      ]);
    });

    it("should publish not_connected with both station ids", async () => {
      const repos = makeRepos({
        findByName: byName,
        findDeparturesFromStation: () => Promise.resolve([]),
        findByStationIds: () => Promise.resolve([]),
      });

      await expect(build(repos).execute("Xàtiva", "Colón", now, TG)).rejects.toThrow(
        StationsNotConnectedError,
      );

      const event = published<DepartureSearchFailed>(repos);
      expect([event.reason, event.originStationId, event.destinationStationId]).toEqual([
        "not_connected",
        "S1",
        "S2",
      ]);
    });

    it("should publish no_service", async () => {
      const repos = makeRepos({
        findByName: byName,
        findDeparturesFromStation: () => Promise.resolve([]),
      });

      await expect(build(repos).execute("Xàtiva", "Colón", now, TG)).rejects.toThrow(
        NoServiceError,
      );

      expect(published<DepartureSearchFailed>(repos).reason).toBe("no_service");
    });

    it("should publish no_active_service", async () => {
      const repos = makeRepos({ findByName: byName, findActiveOn: () => Promise.resolve([]) });

      await expect(build(repos).execute("Xàtiva", "Colón", now, TG)).rejects.toThrow(
        NoActiveServiceError,
      );

      expect(published<DepartureSearchFailed>(repos).reason).toBe("no_active_service");
    });

    it("should publish no_more_today when nothing is left today", async () => {
      const lateNow = serviceInstant("2026-03-18", "23:00:00");
      const repos = makeRepos({
        findByName: byName,
        findDeparturesFromStation: () => Promise.resolve([]),
        findActiveOn: (d) => Promise.resolve(dayOf(d) === 18 ? [makeSchedule()] : []),
      });

      const result = await build(repos).execute("Xàtiva", "Colón", lateNow, TG);

      expect(result.type).toBe("no_more_today");
      expect(repos.eventBus.publish).toHaveBeenCalledTimes(1);
      expect(published<DepartureSearchFailed>(repos).reason).toBe("no_more_today");
    });

    it("should publish StationDisambiguationShown for an ambiguous origin", async () => {
      const repos = makeRepos({
        findByName: () => Promise.resolve(null),
        searchByName: () => Promise.resolve([origin, destination]),
      });

      await build(repos).execute("Xà", "Colón", now, { ...TG, mode: "wizard" });

      const event = published<StationDisambiguationShown>(repos);
      expect(event).toBeInstanceOf(StationDisambiguationShown);
      expect([event.field, event.candidatesCount, event.mode]).toEqual(["origin", 2, "wizard"]);
    });

    it("should publish StationDisambiguationShown for an ambiguous destination", async () => {
      const repos = makeRepos({
        findByName: (name) => Promise.resolve(name === "Xàtiva" ? origin : null),
        searchByName: () => Promise.resolve([destination, origin]),
      });

      await build(repos).execute("Xàtiva", "Co", now, TG);

      const event = published<StationDisambiguationShown>(repos);
      expect([event.field, event.candidatesCount, event.mode]).toEqual([
        "destination",
        2,
        "command",
      ]);
    });
  });

  describe("with liveDepartureProvider", () => {
    function makeLiveProvider(
      findLiveArrivals: LiveDepartureProvider["findLiveArrivals"],
    ): LiveDepartureProvider {
      return { findLiveArrivals: mock(findLiveArrivals) };
    }

    it("should use only live departures when live returns >= maxDepartures valid matches", async () => {
      const liveArrivals = [1, 2, 3, 4, 5].map(
        (minutes) => new LiveArrival(lineId, "Direction A", minutes),
      );
      const liveProvider = makeLiveProvider(() => Promise.resolve(liveArrivals));

      const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
        findByName: (name) =>
          Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      });

      const useCase = new SearchNextDepartures(
        stationRepo,
        lineRepo,
        scheduleRepo,
        tripRepo,
        routeRepo,
        eventBus,
        calendar,
        liveProvider,
      );
      const result = await useCase.execute("Xàtiva", "Colón", now, TG);

      expect(result.type).toBe("departures");
      if (result.type !== "departures") return;
      expect(result.data.departures).toHaveLength(5);
      result.data.departures.forEach((d) => expect(d.source).toBe("live"));
      expect(result.data.departures.map((d) => d.minutesRemaining)).toEqual([1, 2, 3, 4, 5]);
      expect(result.data.departures[0]!.lineName).toBe("L3");
      expect(result.data.departures[0]!.headsign).toBe("Direction A");
    });

    it("should top up with scheduled departures when live returns fewer than maxDepartures", async () => {
      const liveArrivals = [1, 2].map((minutes) => new LiveArrival(lineId, null, minutes));
      const liveProvider = makeLiveProvider(() => Promise.resolve(liveArrivals));

      // 4 scheduled trips (headsign null, like the live arrivals) far enough from the live
      // departures (>5 min after) to fall outside the dedup match window, at 14:10, 14:13,
      // 14:16, 14:19
      const scheduledTrips = ["14:10:00", "14:13:00", "14:16:00", "14:19:00"].map(
        (time, i) =>
          new Trip(
            new TripId(`TS${i}`),
            routeId,
            scheduleId,
            [
              new PassingTime(originId, new TimeOfDay(time), new TimeOfDay(time), 1),
              new PassingTime(destId, new TimeOfDay(time), new TimeOfDay(time), 2),
            ],
            null,
          ),
      );

      const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
        findByName: (name) =>
          Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
        findDeparturesFromStation: (_stationId, after) =>
          Promise.resolve(after.hours >= 24 ? [] : scheduledTrips),
      });

      const useCase = new SearchNextDepartures(
        stationRepo,
        lineRepo,
        scheduleRepo,
        tripRepo,
        routeRepo,
        eventBus,
        calendar,
        liveProvider,
      );
      const result = await useCase.execute("Xàtiva", "Colón", now, TG);

      expect(result.type).toBe("departures");
      if (result.type !== "departures") return;
      expect(result.data.departures).toHaveLength(5);
      expect(result.data.departures.map((d) => d.source)).toEqual([
        "live",
        "live",
        "scheduled",
        "scheduled",
        "scheduled",
      ]);
      expect(result.data.departures.slice(0, 2).map((d) => d.minutesRemaining)).toEqual([1, 2]);
    });

    it("should fall back to scheduled departures when the live provider throws", async () => {
      const liveProvider = makeLiveProvider(() => Promise.reject(new Error("FGV unreachable")));

      const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
        findByName: (name) =>
          Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      });

      const useCase = new SearchNextDepartures(
        stationRepo,
        lineRepo,
        scheduleRepo,
        tripRepo,
        routeRepo,
        eventBus,
        calendar,
        liveProvider,
      );
      const result = await useCase.execute("Xàtiva", "Colón", now, TG);

      expect(result.type).toBe("departures");
      if (result.type !== "departures") return;
      expect(result.data.departures).toHaveLength(1);
      expect(result.data.departures[0]!.source).toBe("scheduled");
      expect(result.data.departures[0]!.lineName).toBe("L3");
      expect(result.data.departures[0]!.headsign).toBe("Direction A");
    });

    it("should log a warning when the live provider throws", async () => {
      const warnSpy = spyOn(logger, "warn").mockImplementation(() => {});
      try {
        const liveProvider = makeLiveProvider(() => Promise.reject(new Error("FGV unreachable")));
        const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
          findByName: (name) =>
            Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
        });

        const useCase = new SearchNextDepartures(
          stationRepo,
          lineRepo,
          scheduleRepo,
          tripRepo,
          routeRepo,
          eventBus,
          calendar,
          liveProvider,
        );
        const result = await useCase.execute("Xàtiva", "Colón", now, TG);

        expect(warnSpy).toHaveBeenCalledTimes(1);
        expect(warnSpy.mock.calls[0]![0]).toEqual({
          originId: origin.id.value,
          err: "FGV unreachable",
        });
        expect(result.type).toBe("departures");
        if (result.type !== "departures") return;
        expect(result.data.departures[0]!.source).toBe("scheduled");
      } finally {
        warnSpy.mockRestore();
      }
    });

    it("should ignore live arrivals whose line is not among matchingLines", async () => {
      const liveArrivals = [new LiveArrival(new LineId("OTHER"), "Direction A", 1)];
      const liveProvider = makeLiveProvider(() => Promise.resolve(liveArrivals));

      const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
        findByName: (name) =>
          Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      });

      const useCase = new SearchNextDepartures(
        stationRepo,
        lineRepo,
        scheduleRepo,
        tripRepo,
        routeRepo,
        eventBus,
        calendar,
        liveProvider,
      );
      const result = await useCase.execute("Xàtiva", "Colón", now, TG);

      expect(result.type).toBe("departures");
      if (result.type !== "departures") return;
      expect(result.data.departures).toHaveLength(1);
      expect(result.data.departures[0]!.source).toBe("scheduled");
    });

    it("should ignore live arrivals whose headsign does not match the confirmed direction", async () => {
      const liveArrivals = [new LiveArrival(lineId, "Wrong Direction", 1)];
      const liveProvider = makeLiveProvider(() => Promise.resolve(liveArrivals));

      const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
        findByName: (name) =>
          Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
      });

      const useCase = new SearchNextDepartures(
        stationRepo,
        lineRepo,
        scheduleRepo,
        tripRepo,
        routeRepo,
        eventBus,
        calendar,
        liveProvider,
      );
      const result = await useCase.execute("Xàtiva", "Colón", now, TG);

      expect(result.type).toBe("departures");
      if (result.type !== "departures") return;
      expect(result.data.departures).toHaveLength(1);
      expect(result.data.departures[0]!.source).toBe("scheduled");
    });

    it("should suppress a static departure that matches a live delayed train within the match window", async () => {
      // Live says this train is now 27 min away; the static entry (5 min away, before dedup)
      // is 22 min earlier than the live departureTime — within the -30..+5 window.
      const liveArrivals = [new LiveArrival(lineId, "Direction A", 27)];
      const liveProvider = makeLiveProvider(() => Promise.resolve(liveArrivals));

      const delayedTrip = new Trip(
        new TripId("T-delayed"),
        routeId,
        scheduleId,
        [
          new PassingTime(originId, new TimeOfDay("14:05:00"), new TimeOfDay("14:05:00"), 1),
          new PassingTime(destId, new TimeOfDay("14:15:00"), new TimeOfDay("14:15:00"), 2),
        ],
        "Direction A",
      );

      const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
        findByName: (name) =>
          Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
        findDeparturesFromStation: (_stationId, after) =>
          Promise.resolve(after.hours >= 24 ? [] : [delayedTrip]),
      });

      const useCase = new SearchNextDepartures(
        stationRepo,
        lineRepo,
        scheduleRepo,
        tripRepo,
        routeRepo,
        eventBus,
        calendar,
        liveProvider,
      );
      const result = await useCase.execute("Xàtiva", "Colón", now, TG);

      expect(result.type).toBe("departures");
      if (result.type !== "departures") return;
      expect(result.data.departures).toHaveLength(1);
      expect(result.data.departures[0]!.source).toBe("live");
      expect(result.data.departures[0]!.minutesRemaining).toBe(27);
    });

    it("should NOT suppress a static departure 35 minutes before the live departure (outside window)", async () => {
      const liveArrivals = [new LiveArrival(lineId, "Direction A", 40)];
      const liveProvider = makeLiveProvider(() => Promise.resolve(liveArrivals));

      // Static departure at 14:05 is 35 min before the live departureTime (14:40) — outside the
      // -30 min lower bound, so it must not be pruned.
      const earlyTrip = new Trip(
        new TripId("T-early2"),
        routeId,
        scheduleId,
        [
          new PassingTime(originId, new TimeOfDay("14:05:00"), new TimeOfDay("14:05:00"), 1),
          new PassingTime(destId, new TimeOfDay("14:15:00"), new TimeOfDay("14:15:00"), 2),
        ],
        "Direction A",
      );

      const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
        findByName: (name) =>
          Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
        findDeparturesFromStation: (_stationId, after) =>
          Promise.resolve(after.hours >= 24 ? [] : [earlyTrip]),
      });

      const useCase = new SearchNextDepartures(
        stationRepo,
        lineRepo,
        scheduleRepo,
        tripRepo,
        routeRepo,
        eventBus,
        calendar,
        liveProvider,
      );
      const result = await useCase.execute("Xàtiva", "Colón", now, TG);

      expect(result.type).toBe("departures");
      if (result.type !== "departures") return;
      expect(result.data.departures).toHaveLength(2);
      expect(result.data.departures[0]!.source).toBe("scheduled");
      expect(result.data.departures[0]!.minutesRemaining).toBe(5);
      expect(result.data.departures[1]!.source).toBe("live");
      expect(result.data.departures[1]!.minutesRemaining).toBe(40);
    });

    it("should NOT suppress a static departure 6 minutes after the live departure (outside window)", async () => {
      const liveArrivals = [new LiveArrival(lineId, "Direction A", 10)];
      const liveProvider = makeLiveProvider(() => Promise.resolve(liveArrivals));

      // Static departure at 14:16 is 6 min after the live departureTime (14:10) — outside the
      // +5 min upper bound, so it must not be pruned.
      const lateTrip = new Trip(
        new TripId("T-late2"),
        routeId,
        scheduleId,
        [
          new PassingTime(originId, new TimeOfDay("14:16:00"), new TimeOfDay("14:16:00"), 1),
          new PassingTime(destId, new TimeOfDay("14:26:00"), new TimeOfDay("14:26:00"), 2),
        ],
        "Direction A",
      );

      const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
        findByName: (name) =>
          Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
        findDeparturesFromStation: (_stationId, after) =>
          Promise.resolve(after.hours >= 24 ? [] : [lateTrip]),
      });

      const useCase = new SearchNextDepartures(
        stationRepo,
        lineRepo,
        scheduleRepo,
        tripRepo,
        routeRepo,
        eventBus,
        calendar,
        liveProvider,
      );
      const result = await useCase.execute("Xàtiva", "Colón", now, TG);

      expect(result.type).toBe("departures");
      if (result.type !== "departures") return;
      expect(result.data.departures).toHaveLength(2);
      expect(result.data.departures[0]!.source).toBe("live");
      expect(result.data.departures[0]!.minutesRemaining).toBe(10);
      expect(result.data.departures[1]!.source).toBe("scheduled");
      expect(result.data.departures[1]!.minutesRemaining).toBe(16);
    });

    it("should return the merged live+static list sorted chronologically regardless of source order", async () => {
      // Live departure (55 min away) is inserted before the fast static one in the array
      // ([...live, ...static]), but the fast static departure (5 min away) must sort first.
      const liveArrivals = [new LiveArrival(lineId, "Direction A", 55)];
      const liveProvider = makeLiveProvider(() => Promise.resolve(liveArrivals));

      const fastTrip = new Trip(
        new TripId("T-fast"),
        routeId,
        scheduleId,
        [
          new PassingTime(originId, new TimeOfDay("14:05:00"), new TimeOfDay("14:05:00"), 1),
          new PassingTime(destId, new TimeOfDay("14:15:00"), new TimeOfDay("14:15:00"), 2),
        ],
        "Direction A",
      );

      const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
        findByName: (name) =>
          Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
        findDeparturesFromStation: (_stationId, after) =>
          Promise.resolve(after.hours >= 24 ? [] : [fastTrip]),
      });

      const useCase = new SearchNextDepartures(
        stationRepo,
        lineRepo,
        scheduleRepo,
        tripRepo,
        routeRepo,
        eventBus,
        calendar,
        liveProvider,
      );
      const result = await useCase.execute("Xàtiva", "Colón", now, TG);

      expect(result.type).toBe("departures");
      if (result.type !== "departures") return;
      expect(result.data.departures).toHaveLength(2);
      expect(result.data.departures[0]!.source).toBe("scheduled");
      expect(result.data.departures[0]!.minutesRemaining).toBe(5);
      expect(result.data.departures[1]!.source).toBe("live");
      expect(result.data.departures[1]!.minutesRemaining).toBe(55);
    });
  });

  describe("trips on routes outside the official lines", () => {
    it("should return a departure without line name or color when no official line serves both stations", async () => {
      const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
        findByName: (name) =>
          Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
        findByStationIds: () => Promise.resolve([]),
      });
      const useCase = new SearchNextDepartures(
        stationRepo,
        lineRepo,
        scheduleRepo,
        tripRepo,
        routeRepo,
        eventBus,
        calendar,
      );

      const result = await useCase.execute("Xàtiva", "Colón", now, TG);

      expect(result.type).toBe("departures");
      if (result.type !== "departures") return;
      expect(result.data.departures).toHaveLength(1);
      expect(result.data.departures[0]!.lineName).toBeNull();
      expect(result.data.departures[0]!.lineColor).toBeNull();
    });

    it("should return a first-tomorrow departure without line name when no official line serves both stations", async () => {
      const lateNow = serviceInstant("2026-03-18", "23:00:00");
      const earlyTrip = new Trip(
        new TripId("T-early"),
        routeId,
        scheduleId,
        [
          new PassingTime(originId, new TimeOfDay("06:00:00"), new TimeOfDay("06:00:00"), 1),
          new PassingTime(destId, new TimeOfDay("06:10:00"), new TimeOfDay("06:10:00"), 2),
        ],
        "Direction A",
      );
      const { stationRepo, lineRepo, routeRepo, scheduleRepo, tripRepo, eventBus } = makeRepos({
        findByName: (name) =>
          Promise.resolve(name === "Xàtiva" ? origin : name === "Colón" ? destination : null),
        findByStationIds: () => Promise.resolve([]),
        findDeparturesFromStation: (_stationId, after) =>
          Promise.resolve(after.value === "00:00:00" ? [earlyTrip] : []),
      });
      const useCase = new SearchNextDepartures(
        stationRepo,
        lineRepo,
        scheduleRepo,
        tripRepo,
        routeRepo,
        eventBus,
        calendar,
      );

      const result = await useCase.execute("Xàtiva", "Colón", lateNow, TG);

      expect(result.type).toBe("no_more_today");
      if (result.type !== "no_more_today") return;
      expect(result.firstTomorrow).not.toBeNull();
      expect(result.firstTomorrow!.lineName).toBeNull();
      expect(result.firstTomorrow!.lineColor).toBeNull();
    });
  });
});
