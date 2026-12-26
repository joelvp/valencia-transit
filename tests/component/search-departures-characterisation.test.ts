import { describe, it, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { ResolveStation } from "@/core/application/query/ResolveStation";
import { GetNextDepartures } from "@/core/application/query/GetNextDepartures";
import type { DepartureView as DepartureData } from "@/core/application/query/DepartureView";
import { createContainer, type Container } from "@/adapters/container";
import { StationDirectoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/StationDirectoryDrizzle";
import { LiveDepartureProviderFgv } from "@/adapters/out/live-departures/provider-fgv/LiveDepartureProviderFgv";
import {
  FgvApiClient,
  type FgvFetch,
} from "@/adapters/out/live-departures/provider-fgv/FgvApiClient";
import { clearDatabase } from "../helpers/db";
import { serviceInstant } from "../helpers/serviceTime";
import {
  stations,
  routes,
  lines,
  lineStations,
  schedules,
  scheduleExceptions,
  trips,
  passingTimes,
  fgvStationIds,
  analyticsEvents,
} from "@/adapters/out/persistence/drizzle/schema";
import { METRO } from "tests/helpers/network";

const FEED_ID = "metrovalencia";
const LINK_FEED_ID = "metrovalencia";
const MONDAY = "2024-06-03";
const FRIDAY = "2024-06-07";

// Phase 2 rewrites the use case API again: every assertion goes through this normalised shape.
type DepartureView = {
  time: string;
  line: string | null;
  color: string | null;
  headsign: string | null;
  minutes: number;
  source: "live" | "scheduled";
  durationMinutes: number | null;
};
type Outcome =
  | { kind: "departures"; departures: DepartureView[]; firstTomorrow: DepartureView | null }
  | { kind: "no_more_today"; firstTomorrow: DepartureView | null }
  | { kind: "disambiguation"; field: "origin" | "destination"; candidates: string[] }
  | { kind: "error"; name: string };

function hms(totalMinutes: number): string {
  const h = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
  const m = String(totalMinutes % 60).padStart(2, "0");
  return `${h}:${m}:00`;
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h! * 60 + m!;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function liveBody(trains: { destino: string; seconds: number; line?: number }[]) {
  return {
    previsiones: trains.map((t) => ({
      line: t.line ?? 1,
      line_id: t.line ?? 1,
      trains: [{ destino: t.destino, seconds: t.seconds }],
    })),
  };
}

function fakeFetch(handler: () => Response | Promise<Response>): FgvFetch {
  return (url) => {
    if (url.endsWith("/estaciones")) {
      return Promise.resolve(
        new Response("[]", { status: 200, headers: { "set-cookie": "sid=abc; Path=/" } }),
      );
    }
    return Promise.resolve(handler());
  };
}

describe("departure search characterisation", () => {
  let container: Container;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearDatabase(container.db);
    await addStation("ST1", "Colón");
    await addStation("ST2", "Xàtiva");
    await addStation("ST3", "Alameda"); // served by no line
    await addLine("1", "FF0000", ["ST1", "ST2"]);
    await addRoute("R1", "1");
    await addSchedule("WD", [MONDAY, "2024-06-04", FRIDAY]);
  });

  afterAll(async () => {
    await clearDatabase(container.db);
    await container.dispose();
  });

  async function addStation(id: string, name: string): Promise<void> {
    await container.db
      .insert(stations)
      .values({ id, feedId: FEED_ID, name, latitude: 39.47, longitude: -0.37 });
  }

  async function addLine(id: string, color: string | null, stationIds: string[]): Promise<void> {
    await container.db
      .insert(lines)
      .values({ id, feedId: FEED_ID, name: `Línia ${id}`, color, transportType: "metro" });
    await container.db.insert(lineStations).values(
      stationIds.map((stationId, i) => ({
        lineId: id,
        stationId,
        feedId: FEED_ID,
        sequence: i,
      })),
    );
  }

  async function addRoute(id: string, lineId: string | null): Promise<void> {
    await container.db
      .insert(routes)
      .values({ id, feedId: FEED_ID, transportType: "metro", lineId });
  }

  // The repository activates a schedule only through its date exceptions (GTFS calendar_dates).
  async function addSchedule(id: string, activeDates: string[]): Promise<void> {
    await container.db.insert(schedules).values({
      id,
      feedId: FEED_ID,
      monday: false,
      tuesday: false,
      wednesday: false,
      thursday: false,
      friday: false,
      saturday: false,
      sunday: false,
      startDate: "2024-01-01",
      endDate: "2024-12-31",
    });
    await container.db
      .insert(scheduleExceptions)
      .values(
        activeDates.map((date) => ({ scheduleId: id, feedId: FEED_ID, date, isActive: true })),
      );
  }

  /** Trip leaving `from` at `depart` (HH:MM, may be 24:xx) and reaching `to` after `duration`. */
  async function addTrip(
    id: string,
    routeId: string,
    scheduleId: string,
    headsign: string,
    depart: string,
    duration = 7,
    [from, to] = ["ST1", "ST2"],
  ): Promise<void> {
    await container.db.insert(trips).values({ id, feedId: FEED_ID, routeId, scheduleId, headsign });
    const start = minutesOf(depart);
    await container.db.insert(passingTimes).values([
      {
        tripId: id,
        stationId: from!,
        feedId: FEED_ID,
        arrivalTime: hms(start),
        departureTime: hms(start),
        sequence: 1,
      },
      {
        tripId: id,
        stationId: to!,
        feedId: FEED_ID,
        arrivalTime: hms(start + duration),
        departureTime: hms(start + duration),
        sequence: 2,
      },
    ]);
  }

  async function addScheduledRun(times: string[]): Promise<void> {
    for (const t of times) await addTrip(`T${t}`, "R1", "WD", "Xàtiva", t);
  }

  async function linkFgv(): Promise<void> {
    await container.db
      .insert(fgvStationIds)
      .values({ stationId: "ST1", feedId: LINK_FEED_ID, fgvStationId: 42 });
  }

  // Fresh station repository per search: its fuzzy index is cached and the fixtures change per test.
  function buildGetNextDepartures(fetchFn?: FgvFetch): GetNextDepartures {
    const provider = fetchFn
      ? new LiveDepartureProviderFgv(
          METRO,
          container.liveStationLinkRepository,
          new FgvApiClient(fetchFn, "https://fgv.test/api", 50),
          50,
        )
      : undefined;
    return new GetNextDepartures(
      new StationDirectoryDrizzle(container.db),
      container.lineCatalog,
      container.timetableQuery,
      container.networkCatalog,
      container.eventBus,
      provider,
    );
  }

  async function search(
    originName: string,
    destinationName: string,
    now: Date,
    fetchFn?: FgvFetch,
  ): Promise<Outcome> {
    const view = (d: DepartureData): DepartureView => ({
      time: d.time,
      line: d.line?.id ?? null,
      color: d.line?.color ?? null,
      headsign: d.headsign,
      minutes: Math.round(d.minutesRemaining),
      source: d.source,
      durationMinutes: d.durationMinutes,
    });
    const context = { channel: "telegram" } as const;
    const resolve = new ResolveStation(
      new StationDirectoryDrizzle(container.db),
      container.eventBus,
    );

    const origin = await resolve.execute(originName, { ...context, role: "origin" });
    if (origin.type === "not_found") return { kind: "error", name: "StationNotFoundError" };
    if (origin.type === "ambiguous") {
      return {
        kind: "disambiguation",
        field: "origin",
        candidates: origin.candidates.map((s) => s.name),
      };
    }
    const destination = await resolve.execute(destinationName, {
      ...context,
      role: "destination",
      otherStationId: origin.station.id,
    });
    if (destination.type === "not_found") return { kind: "error", name: "StationNotFoundError" };
    if (destination.type === "ambiguous") {
      return {
        kind: "disambiguation",
        field: "destination",
        candidates: destination.candidates.map((s) => s.name),
      };
    }

    const result = await buildGetNextDepartures(fetchFn).execute(
      origin.station.id,
      destination.station.id,
      now,
      context,
    );
    switch (result.type) {
      case "departures":
        return {
          kind: "departures",
          departures: result.departures.map(view),
          firstTomorrow: result.firstTomorrow ? view(result.firstTomorrow) : null,
        };
      case "no_more_today":
        return {
          kind: "no_more_today",
          firstTomorrow: result.firstTomorrow ? view(result.firstTomorrow) : null,
        };
      case "not_connected":
        return { kind: "error", name: "StationsNotConnectedError" };
      case "no_service":
        return { kind: "error", name: "NoServiceError" };
      case "no_active_service":
        return { kind: "error", name: "NoActiveServiceError" };
      case "station_not_found":
        return { kind: "error", name: "StationNotFoundError" };
    }
  }

  function departuresOf(outcome: Outcome): DepartureView[] {
    if (outcome.kind !== "departures") throw new Error(`expected departures, got ${outcome.kind}`);
    return outcome.departures;
  }

  /** Events are published fire-and-forget: wait until the subscriber has persisted them. */
  async function storedEvents(expected: number): Promise<Record<string, unknown>[]> {
    for (let i = 0; i < 50; i++) {
      const rows = await container.db.select().from(analyticsEvents);
      if (rows.length >= expected) {
        return rows.map((r) => ({ type: r.type, ...(r.body as Record<string, unknown>) }));
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`fewer than ${expected} analytics events persisted`);
  }

  describe("scheduled departures", () => {
    it("should order by time, cap at 5 and expose line, colour, headsign, duration and minutes", async () => {
      await addLine("2", "00FF00", ["ST1", "ST2"]);
      await addRoute("R2", "2");
      await addTrip("A", "R1", "WD", "Xàtiva", "08:50");
      await addTrip("B", "R2", "WD", "Xàtiva", "09:00", 12);
      await addTrip("C", "R1", "WD", "Xàtiva", "08:30");
      await addTrip("D", "R2", "WD", "Xàtiva", "08:40", 12);
      await addTrip("E", "R1", "WD", "Xàtiva", "08:10");
      await addTrip("F", "R2", "WD", "Xàtiva", "08:20", 12);
      await addTrip("PAST", "R1", "WD", "Xàtiva", "08:00");

      const outcome = await search("Colón", "Xàtiva", serviceInstant(MONDAY, "08:05:00"));

      expect(outcome).toEqual({
        kind: "departures",
        firstTomorrow: null,
        departures: [
          { time: "08:10", line: "1", color: "FF0000", headsign: "Xàtiva", minutes: 5 },
          { time: "08:20", line: "2", color: "00FF00", headsign: "Xàtiva", minutes: 15 },
          { time: "08:30", line: "1", color: "FF0000", headsign: "Xàtiva", minutes: 25 },
          { time: "08:40", line: "2", color: "00FF00", headsign: "Xàtiva", minutes: 35 },
          { time: "08:50", line: "1", color: "FF0000", headsign: "Xàtiva", minutes: 45 },
        ].map((d, i) => ({
          ...d,
          source: "scheduled",
          durationMinutes: i % 2 === 0 ? 7 : 12,
        })),
      });
    });

    it("should include a departure on a route outside the official lines with null line and colour", async () => {
      await addRoute("R9", null);
      await addTrip("X", "R9", "WD", "Xàtiva", "08:10");

      const outcome = await search("Colón", "Xàtiva", serviceInstant(MONDAY, "08:05:00"));

      expect(departuresOf(outcome)).toEqual([
        {
          time: "08:10",
          line: null,
          color: null,
          headsign: "Xàtiva",
          minutes: 5,
          source: "scheduled",
          durationMinutes: 7,
        },
      ]);
    });
  });

  describe("midnight crossover", () => {
    beforeEach(async () => {
      await addSchedule("SUN", ["2024-06-02"]); // yesterday of MONDAY
      await addTrip("Y1", "R1", "SUN", "Xàtiva", "24:10");
      await addTrip("Y2", "R1", "SUN", "Xàtiva", "24:40");
      await addTrip("T1", "R1", "WD", "Xàtiva", "00:20");
      await addTrip("T2", "R1", "WD", "Xàtiva", "14:30");
    });

    it("should merge yesterday's 24:xx trips with today's, ordered by minutes remaining", async () => {
      const outcome = await search("Colón", "Xàtiva", serviceInstant(MONDAY, "00:05:00"));

      expect(departuresOf(outcome).map((d) => [d.time, d.minutes])).toEqual([
        ["24:10", 5],
        ["00:20", 15],
        ["24:40", 35],
        ["14:30", 865],
      ]);
    });

    it("should keep yesterday's 24:16 trip and today's 24:16 trip as distinct entries", async () => {
      await addTrip("YD", "R1", "SUN", "Xàtiva", "24:16");
      await addTrip("TD", "R1", "WD", "Xàtiva", "24:16");

      const outcome = await search("Colón", "Xàtiva", serviceInstant(MONDAY, "00:05:00"));

      const at2416 = departuresOf(outcome).filter((d) => d.time === "24:16");
      expect(at2416.map((d) => d.minutes)).toEqual([11]);
    });

    it("should return no crossover departures in the afternoon", async () => {
      const outcome = await search("Colón", "Xàtiva", serviceInstant(MONDAY, "14:00:00"));

      expect(departuresOf(outcome).map((d) => d.time)).toEqual(["14:30"]);
    });
  });

  describe("no more departures today", () => {
    it("should return the first departure tomorrow with line and colour", async () => {
      await addTrip("EARLY", "R1", "WD", "Xàtiva", "06:00");
      await addTrip("LATER", "R1", "WD", "Xàtiva", "07:00");

      const outcome = await search("Colón", "Xàtiva", serviceInstant(MONDAY, "23:00:00"));

      expect(outcome).toEqual({
        kind: "no_more_today",
        firstTomorrow: {
          time: "06:00",
          line: "1",
          color: "FF0000",
          headsign: "Xàtiva",
          minutes: expect.any(Number),
          source: "scheduled",
          durationMinutes: 7,
        },
      });
    });

    it("should return null first tomorrow when there is no service tomorrow", async () => {
      await addTrip("EARLY", "R1", "WD", "Xàtiva", "06:00");

      const outcome = await search("Colón", "Xàtiva", serviceInstant(FRIDAY, "23:00:00"));

      expect(outcome).toEqual({ kind: "no_more_today", firstTomorrow: null });
    });

    it("should append the first departure tomorrow when fewer than 5 remain today", async () => {
      await addTrip("EARLY", "R1", "WD", "Xàtiva", "06:00");
      await addTrip("NOON", "R1", "WD", "Xàtiva", "12:00");

      const outcome = await search("Colón", "Xàtiva", serviceInstant(MONDAY, "11:00:00"));

      expect(outcome.kind).toBe("departures");
      if (outcome.kind !== "departures") return;
      expect(outcome.departures.map((d) => d.time)).toEqual(["12:00"]);
      expect(outcome.firstTomorrow?.time).toBe("06:00");
    });

    it("should not compute first tomorrow when today already has 5 departures", async () => {
      await addScheduledRun(["10:10", "10:20", "10:30", "10:40", "10:50"]);

      const outcome = await search("Colón", "Xàtiva", serviceInstant(MONDAY, "10:00:00"));

      expect(outcome.kind === "departures" && outcome.firstTomorrow).toBeNull();
    });
  });

  describe("errors", () => {
    it("should report StationsNotConnectedError when no line or trip links the stations", async () => {
      const outcome = await search("Colón", "Alameda", serviceInstant(MONDAY, "08:00:00"));

      expect(outcome).toEqual({ kind: "error", name: "StationsNotConnectedError" });
    });

    it("should report NoServiceError when lines exist but nothing runs between them", async () => {
      // Only the opposite direction runs: the line serves both stations, no trip goes Colón -> Xàtiva.
      await addTrip("REV", "R1", "WD", "Colón", "08:10", 7, ["ST2", "ST1"]);

      const outcome = await search("Colón", "Xàtiva", serviceInstant(MONDAY, "08:00:00"));

      expect(outcome).toEqual({ kind: "error", name: "NoServiceError" });
    });

    it("should report NoActiveServiceError when no schedule is active today", async () => {
      await addTrip("T", "R1", "WD", "Xàtiva", "08:10");

      const outcome = await search("Colón", "Xàtiva", serviceInstant("2024-06-01", "08:00:00"));

      expect(outcome).toEqual({ kind: "error", name: "NoActiveServiceError" });
    });

    it("should report StationNotFoundError for an unknown origin or destination", async () => {
      const now = serviceInstant(MONDAY, "08:00:00");

      expect(await search("Zzzzzz", "Colón", now)).toEqual({
        kind: "error",
        name: "StationNotFoundError",
      });
      expect(await search("Colón", "Zzzzzz", now)).toEqual({
        kind: "error",
        name: "StationNotFoundError",
      });
    });
  });

  describe("disambiguation", () => {
    beforeEach(async () => {
      await addStation("AL1", "Alboraya Peris Aragó");
      await addStation("AL2", "Alboraya Palmaret");
      for (let i = 1; i <= 6; i++) await addStation(`P${i}`, `Paterna ${i}`);
    });

    it("should return the candidates for an ambiguous origin", async () => {
      const outcome = await search("Alboraya", "Colón", serviceInstant(MONDAY, "08:00:00"));

      expect(outcome.kind === "disambiguation" && outcome.field).toBe("origin");
      expect(outcome.kind === "disambiguation" && [...outcome.candidates].sort()).toEqual([
        "Alboraya Palmaret",
        "Alboraya Peris Aragó",
      ]);
    });

    it("should return the candidates for an ambiguous destination", async () => {
      const outcome = await search("Colón", "Alboraya", serviceInstant(MONDAY, "08:00:00"));

      expect(outcome.kind === "disambiguation" && outcome.field).toBe("destination");
      expect(outcome.kind === "disambiguation" && outcome.candidates).toHaveLength(2);
    });

    it("should cap the candidates at 5", async () => {
      const outcome = await search("Paterna", "Colón", serviceInstant(MONDAY, "08:00:00"));

      expect(outcome.kind).toBe("disambiguation");
      if (outcome.kind !== "disambiguation") return;
      expect(outcome.candidates).toHaveLength(5);
      expect(outcome.candidates.every((n) => n.startsWith("Paterna"))).toBe(true);
    });
  });

  describe("live departures", () => {
    const NOW = () => serviceInstant(MONDAY, "10:00:00");
    const sources = (o: Outcome) => departuresOf(o).map((d) => d.source);
    const times = (o: Outcome) => departuresOf(o).map((d) => d.time);

    beforeEach(async () => {
      await linkFgv();
    });

    it("should return only live departures when live has at least 5 (without duration)", async () => {
      await addScheduledRun(["10:03", "10:08", "10:13", "10:18", "10:23", "10:28"]);
      const seconds = [120, 300, 480, 660, 840];
      const outcome = await search(
        "Colón",
        "Xàtiva",
        NOW(),
        fakeFetch(() => json(liveBody(seconds.map((s) => ({ destino: "Xàtiva", seconds: s }))))),
      );

      expect(sources(outcome)).toEqual(["live", "live", "live", "live", "live"]);
      expect(departuresOf(outcome).map((d) => d.minutes)).toEqual([2, 5, 8, 11, 14]);
      expect(departuresOf(outcome)[0]).toMatchObject({
        line: "1",
        color: "FF0000",
        headsign: "Xàtiva",
        durationMinutes: null,
      });
    });

    it("should top up with scheduled departures sorted by time", async () => {
      await addScheduledRun(["10:03", "10:08", "10:13", "10:18", "10:23", "10:28"]);
      const outcome = await search(
        "Colón",
        "Xàtiva",
        NOW(),
        fakeFetch(() =>
          json(
            liveBody([
              { destino: "Xàtiva", seconds: 120 },
              { destino: "Xàtiva", seconds: 600 },
            ]),
          ),
        ),
      );

      expect(sources(outcome)).toEqual(["live", "live", "scheduled", "scheduled", "scheduled"]);
      expect(times(outcome)).toEqual(["10:02", "10:10", "10:13", "10:18", "10:23"]);
    });

    it("should suppress a static departure 10 minutes before a delayed live one", async () => {
      await addScheduledRun(["10:10", "10:40"]);
      const outcome = await search(
        "Colón",
        "Xàtiva",
        NOW(),
        fakeFetch(() => json(liveBody([{ destino: "Xàtiva", seconds: 20 * 60 }]))),
      );

      expect(times(outcome)).toEqual(["10:20", "10:40"]);
      expect(sources(outcome)).toEqual(["live", "scheduled"]);
    });

    it("should keep static departures 35 minutes before and 6 minutes after a live one", async () => {
      await addScheduledRun(["10:05", "10:46"]);
      const outcome = await search(
        "Colón",
        "Xàtiva",
        NOW(),
        fakeFetch(() => json(liveBody([{ destino: "Xàtiva", seconds: 40 * 60 }]))),
      );

      expect(times(outcome)).toEqual(["10:05", "10:40", "10:46"]);
      expect(sources(outcome)).toEqual(["scheduled", "live", "scheduled"]);
    });

    it("should ignore a live arrival on a line that does not serve both stations", async () => {
      await addScheduledRun(["10:10"]);
      const outcome = await search(
        "Colón",
        "Xàtiva",
        NOW(),
        fakeFetch(() => json(liveBody([{ destino: "Xàtiva", seconds: 120, line: 2 }]))),
      );

      expect(sources(outcome)).toEqual(["scheduled"]);
    });

    it("should ignore a live arrival with a headsign no scheduled trip has", async () => {
      await addScheduledRun(["10:10"]);
      const outcome = await search(
        "Colón",
        "Xàtiva",
        NOW(),
        fakeFetch(() => json(liveBody([{ destino: "Rafelbunyol", seconds: 120 }]))),
      );

      expect(sources(outcome)).toEqual(["scheduled"]);
    });

    it("should fall back to scheduled departures when the provider fails", async () => {
      await addScheduledRun(["10:10", "10:20"]);
      const outcome = await search(
        "Colón",
        "Xàtiva",
        NOW(),
        fakeFetch(() => json({ error: "boom" }, 500)),
      );

      expect(times(outcome)).toEqual(["10:10", "10:20"]);
      expect(sources(outcome)).toEqual(["scheduled", "scheduled"]);
    });
  });

  describe("analytics", () => {
    const now = () => serviceInstant(MONDAY, "10:00:00");

    it("should persist DepartureSearched with source scheduled", async () => {
      await addScheduledRun(["10:10", "10:20"]);
      await search("Colón", "Xàtiva", now());

      expect(await storedEvents(1)).toEqual([
        expect.objectContaining({
          type: "departure.searched",
          originStationId: "metrovalencia:ST1",
          destinationStationId: "metrovalencia:ST2",
          resultsCount: 2,
          source: "scheduled",
          mode: "command",
        }),
      ]);
    });

    it("should persist DepartureSearched with source live", async () => {
      await linkFgv();
      await addScheduledRun(["10:10"]);
      const trains = [120, 300, 480, 660, 840].map((seconds) => ({ destino: "Xàtiva", seconds }));
      await search(
        "Colón",
        "Xàtiva",
        now(),
        fakeFetch(() => json(liveBody(trains))),
      );

      expect(await storedEvents(1)).toEqual([
        expect.objectContaining({ type: "departure.searched", source: "live", resultsCount: 5 }),
      ]);
    });

    it("should persist DepartureSearched with source mixed", async () => {
      await linkFgv();
      await addScheduledRun(["10:10", "10:30"]);
      await search(
        "Colón",
        "Xàtiva",
        now(),
        fakeFetch(() => json(liveBody([{ destino: "Xàtiva", seconds: 120 }]))),
      );

      expect(await storedEvents(1)).toEqual([
        expect.objectContaining({ type: "departure.searched", source: "mixed" }),
      ]);
    });

    it("should persist DepartureSearchFailed with the failure reason", async () => {
      await addTrip("REV", "R1", "WD", "Colón", "08:10", 7, ["ST2", "ST1"]);
      await addTrip("LATE", "R1", "WD", "Xàtiva", "06:00");
      await search("Zzzzzz", "Colón", now()); // station_not_found
      await search("Colón", "Alameda", now()); // not_connected
      await search("Colón", "Xàtiva", serviceInstant(MONDAY, "23:00:00")); // no_more_today
      await search("Colón", "Xàtiva", serviceInstant("2024-06-01", "08:00:00")); // no_active_service

      const events = await storedEvents(4);

      expect(events.map((e) => [e.type, e.reason]).sort()).toEqual(
        [
          ["departure.search_failed", "station_not_found"],
          ["departure.search_failed", "not_connected"],
          ["departure.search_failed", "no_more_today"],
          ["departure.search_failed", "no_active_service"],
        ].sort(),
      );
      expect(events.find((e) => e.reason === "not_connected")).toMatchObject({
        originStationId: "metrovalencia:ST1",
        destinationStationId: "metrovalencia:ST3",
      });
    });

    it("should persist DepartureSearchFailed with reason no_service", async () => {
      await addTrip("REV", "R1", "WD", "Colón", "10:10", 7, ["ST2", "ST1"]);
      await search("Colón", "Xàtiva", now());

      expect(await storedEvents(1)).toEqual([
        expect.objectContaining({ type: "departure.search_failed", reason: "no_service" }),
      ]);
    });
  });
});
