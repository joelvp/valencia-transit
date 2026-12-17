import AdmZip from "adm-zip";
import { Station } from "@/core/domain/station/Station";
import { StationLocation } from "@/core/domain/station/StationLocation";
import { Route } from "@/core/domain/timetable/Route";
import { RouteId } from "@/core/domain/timetable/RouteId";
import { RouteStation } from "@/core/domain/timetable/RouteStation";
import { StationName } from "@/core/domain/station/StationName";
import { StationId } from "@/core/domain/station/StationId";
import { LineId } from "@/core/domain/line/LineId";
import { Schedule } from "@/core/domain/timetable/Schedule";
import { ScheduleId } from "@/core/domain/timetable/ScheduleId";
import { Weekdays } from "@/core/domain/timetable/Weekdays";
import { DateRange } from "@/core/domain/timetable/DateRange";
import { ScheduleException } from "@/core/domain/timetable/ScheduleException";
import { Trip } from "@/core/domain/timetable/Trip";
import { TripId } from "@/core/domain/timetable/TripId";
import { PassingTime } from "@/core/domain/timetable/PassingTime";
import { TimeOfDay } from "@/core/domain/time/TimeOfDay";
import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { NetworkTimetable } from "@/core/domain/timetable/NetworkTimetable";
import type { LinePresentation } from "@/core/domain/timetable/LinePresentation";
import { fromGtfsRouteType } from "./fromGtfsRouteType";
import { presentationFor } from "./networkOverrides";

const REQUIRED_FILES = [
  "stops.txt",
  "routes.txt",
  "trips.txt",
  "stop_times.txt",
  "calendar.txt",
  "calendar_dates.txt",
] as const;

export class GtfsParseError extends Error {
  readonly code = "GTFS_PARSE_ERROR";

  constructor(message: string) {
    super(message);
    this.name = "GtfsParseError";
  }
}

type CsvRow = Record<string, string>;

function parseCsv(text: string): CsvRow[] {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  if (nonEmpty.length < 2) return [];

  const headers = nonEmpty[0]!.split(",").map((h) => h.trim().replace(/^\uFEFF/, ""));
  const rows: CsvRow[] = [];

  for (let i = 1; i < nonEmpty.length; i++) {
    const values = nonEmpty[i]!.split(",");
    const row: CsvRow = {};
    for (let j = 0; j < headers.length; j++) {
      row[headers[j]!] = (values[j] ?? "").trim();
    }
    rows.push(row);
  }

  return rows;
}

function reformatDate(gtfsDate: string): string {
  // YYYYMMDD → YYYY-MM-DD
  return `${gtfsDate.slice(0, 4)}-${gtfsDate.slice(4, 6)}-${gtfsDate.slice(6, 8)}`;
}

export class GtfsParser {
  /** @param zip a path to the ZIP file or its bytes */
  parse(zip: string | Buffer, network: NetworkId): NetworkTimetable {
    return this.parseZip(new AdmZip(zip), network);
  }

  private parseZip(zip: AdmZip, network: NetworkId): NetworkTimetable {
    // Validate required files
    const entryNames = zip.getEntries().map((e) => e.entryName);
    for (const required of REQUIRED_FILES) {
      if (!entryNames.includes(required)) {
        throw new GtfsParseError(`Missing required GTFS file: ${required}`);
      }
    }

    const getText = (name: string): string => zip.readAsText(name);

    const schedules = this.parseSchedules(
      parseCsv(getText("calendar.txt")),
      parseCsv(getText("calendar_dates.txt")),
    );
    const stopTimesRows = parseCsv(getText("stop_times.txt"));
    const routeRows = parseCsv(getText("routes.txt"));
    const tripRows = parseCsv(getText("trips.txt"));
    const stations = this.parseStations(parseCsv(getText("stops.txt")), network);
    const routes = this.parseRoutes(routeRows, tripRows, stopTimesRows, network);
    const trips = this.parseTrips(tripRows, stopTimesRows, network);
    const linePresentation = this.parseLinePresentation(routeRows, network);

    return { network, stations, routes, schedules, trips, linePresentation };
  }

  private parseStations(rows: CsvRow[], network: NetworkId): Station[] {
    return rows.map((row) => {
      const stopId = row["stop_id"]!;
      const lat = parseFloat(row["stop_lat"]!);
      const lon = parseFloat(row["stop_lon"]!);
      return new Station(
        StationId.of(network, stopId),
        new StationName(row["stop_name"]!),
        new StationLocation(lat, lon),
      );
    });
  }

  private parseSchedules(calendarRows: CsvRow[], calendarDatesRows: CsvRow[]): Schedule[] {
    // Group exceptions by service_id
    const exceptionsMap = new Map<string, ScheduleException[]>();
    for (const row of calendarDatesRows) {
      const serviceId = row["service_id"]!;
      const date = reformatDate(row["date"]!);
      const isActive = row["exception_type"] === "1";
      if (!exceptionsMap.has(serviceId)) {
        exceptionsMap.set(serviceId, []);
      }
      exceptionsMap.get(serviceId)!.push(new ScheduleException(date, isActive));
    }

    return calendarRows.map((row) => {
      const serviceId = row["service_id"]!;
      const weekdays = new Weekdays(
        row["monday"] === "1",
        row["tuesday"] === "1",
        row["wednesday"] === "1",
        row["thursday"] === "1",
        row["friday"] === "1",
        row["saturday"] === "1",
        row["sunday"] === "1",
      );
      const dateRange = new DateRange(
        reformatDate(row["start_date"]!),
        reformatDate(row["end_date"]!),
      );
      const exceptions = exceptionsMap.get(serviceId) ?? [];
      return new Schedule(new ScheduleId(serviceId), weekdays, dateRange, exceptions);
    });
  }

  private parseRoutes(
    routeRows: CsvRow[],
    tripRows: CsvRow[],
    stopTimesRows: CsvRow[],
    network: NetworkId,
  ): Route[] {
    // Build stop_ids by trip
    const stopsByTrip = new Map<string, Set<string>>();
    for (const row of stopTimesRows) {
      const tripId = row["trip_id"]!;
      if (!stopsByTrip.has(tripId)) stopsByTrip.set(tripId, new Set());
      stopsByTrip.get(tripId)!.add(row["stop_id"]!);
    }

    // Build trips by route
    const tripsByRoute = new Map<string, string[]>();
    for (const trip of tripRows) {
      const routeId = trip["route_id"]!;
      if (!tripsByRoute.has(routeId)) tripsByRoute.set(routeId, []);
      tripsByRoute.get(routeId)!.push(trip["trip_id"]!);
    }

    // short_name per route (used as lineId)
    const shortNameByRoute = new Map<string, string>();
    for (const row of routeRows) {
      shortNameByRoute.set(row["route_id"]!, row["route_short_name"] || row["route_id"]!);
    }

    const result: Route[] = [];
    for (const row of routeRows) {
      const routeId = row["route_id"]!;
      const lineId = LineId.of(network, shortNameByRoute.get(routeId)!);
      const tripIds = tripsByRoute.get(routeId) ?? [];
      const stationSet = new Set<string>();
      for (const tripId of tripIds) {
        for (const stopId of stopsByTrip.get(tripId) ?? []) {
          stationSet.add(stopId);
        }
      }
      const stations = [...stationSet].map((sid) => new RouteStation(StationId.of(network, sid)));
      const transportType = fromGtfsRouteType(row["route_type"] ?? "1");
      result.push(new Route(new RouteId(routeId), lineId, stations, transportType));
    }
    return result;
  }

  private parseTrips(tripRows: CsvRow[], stopTimesRows: CsvRow[], network: NetworkId): Trip[] {
    // Group stop_times by trip_id
    const stopTimesByTrip = new Map<string, CsvRow[]>();
    for (const row of stopTimesRows) {
      const tripId = row["trip_id"]!;
      if (!stopTimesByTrip.has(tripId)) {
        stopTimesByTrip.set(tripId, []);
      }
      stopTimesByTrip.get(tripId)!.push(row);
    }

    return tripRows.map((row) => {
      const tripId = row["trip_id"]!;
      const routeId = row["route_id"]!;

      const stopRows = (stopTimesByTrip.get(tripId) ?? []).sort(
        (a, b) => parseInt(a["stop_sequence"]!, 10) - parseInt(b["stop_sequence"]!, 10),
      );

      const passingTimes: PassingTime[] = stopRows.map((st) => {
        const stationId = StationId.of(network, st["stop_id"]!);
        const arrivalTime = new TimeOfDay(st["arrival_time"]!);
        const departureTime = new TimeOfDay(st["departure_time"]!);
        const sequence = parseInt(st["stop_sequence"]!, 10);
        return new PassingTime(stationId, arrivalTime, departureTime, sequence);
      });

      const headsign = row["trip_headsign"] ?? null;
      return new Trip(
        new TripId(tripId),
        new RouteId(routeId),
        new ScheduleId(row["service_id"]!),
        passingTimes,
        headsign,
      );
    });
  }

  /** One entry per line code; the first route of the line supplies the feed colour. */
  private parseLinePresentation(
    routeRows: CsvRow[],
    network: NetworkId,
  ): Record<string, LinePresentation> {
    const result: Record<string, LinePresentation> = {};
    for (const row of routeRows) {
      const code = row["route_short_name"] || row["route_id"]!;
      if (code in result && result[code]!.color !== null) continue;
      result[code] = presentationFor(network.value, code, row["route_color"]);
    }
    return result;
  }
}
