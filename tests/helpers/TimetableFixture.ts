import { Line } from "@/core/domain/line/Line";
import { LineColor } from "@/core/domain/line/LineColor";
import { LineId } from "@/core/domain/line/LineId";
import { LineName } from "@/core/domain/line/LineName";
import { LineStop } from "@/core/domain/line/LineStop";
import { TransportType } from "@/core/domain/network/TransportType";
import type { NetworkId } from "@/core/domain/network/NetworkId";
import { Station } from "@/core/domain/station/Station";
import { StationId } from "@/core/domain/station/StationId";
import { StationLocation } from "@/core/domain/station/StationLocation";
import { StationName } from "@/core/domain/station/StationName";
import { TimeOfDay } from "@/core/domain/time/TimeOfDay";
import type { NetworkTimetable } from "@/core/domain/timetable/NetworkTimetable";
import { PassingTime } from "@/core/domain/timetable/PassingTime";
import { Route } from "@/core/domain/timetable/Route";
import { RouteId } from "@/core/domain/timetable/RouteId";
import { RouteStation } from "@/core/domain/timetable/RouteStation";
import type { Schedule } from "@/core/domain/timetable/Schedule";
import { ScheduleId } from "@/core/domain/timetable/ScheduleId";
import type { TimetableStore } from "@/core/domain/timetable/TimetableStore";
import { Trip } from "@/core/domain/timetable/Trip";
import { TripId } from "@/core/domain/timetable/TripId";
import { METRO } from "./network";

/** Test support: describes one network's timetable in a few lines and seeds it through the store. */
export class TimetableFixture {
  private readonly stations: Station[] = [];
  private readonly lines: Line[] = [];
  private readonly routeLines = new Map<string, string>();
  private readonly schedules: Schedule[] = [];
  private readonly trips: Trip[] = [];

  constructor(readonly network: NetworkId = METRO) {}

  station(code: string, name: string): this {
    this.stations.push(
      new Station(
        StationId.of(this.network, code),
        new StationName(name),
        new StationLocation(39.47, -0.37),
        [TransportType.METRO],
      ),
    );
    return this;
  }

  line(code: string, stationCodes: string[], color: string | null = null): this {
    this.lines.push(
      new Line(
        LineId.of(this.network, code),
        new LineName(`Línia ${code}`),
        stationCodes.map((c, i) => new LineStop(StationId.of(this.network, c), i + 1)),
        color ? new LineColor(color) : null,
        TransportType.METRO,
      ),
    );
    return this;
  }

  route(id: string, lineCode: string): this {
    this.routeLines.set(id, lineCode);
    return this;
  }

  schedule(schedule: Schedule): this {
    this.schedules.push(schedule);
    return this;
  }

  /** Stops are `[stationCode, "HH:MM"]`, arrival equals departure. */
  trip(
    id: string,
    routeId: string,
    scheduleId: string,
    headsign: string,
    stops: [string, string][],
  ): this {
    const passingTimes = stops.map(([code, hhmm], i) => {
      const time = new TimeOfDay(`${hhmm}:00`);
      return new PassingTime(StationId.of(this.network, code), time, time, i + 1);
    });
    this.trips.push(
      new Trip(
        new TripId(id),
        new RouteId(routeId),
        new ScheduleId(scheduleId),
        passingTimes,
        headsign,
      ),
    );
    return this;
  }

  build(): { timetable: NetworkTimetable; lines: Line[] } {
    const routes = [...this.routeLines].map(([id, lineCode]) => {
      const stationIds = new Map<string, StationId>();
      for (const trip of this.trips.filter((t) => t.routeId.value === id)) {
        for (const pt of trip.passingTimes) stationIds.set(pt.stationId.value, pt.stationId);
      }
      return new Route(
        new RouteId(id),
        LineId.of(this.network, lineCode),
        [...stationIds.values()].map((s) => new RouteStation(s)),
        TransportType.METRO,
      );
    });
    return {
      timetable: {
        network: this.network,
        stations: this.stations,
        routes,
        schedules: this.schedules,
        trips: this.trips,
      },
      lines: this.lines,
    };
  }

  async seed(store: TimetableStore): Promise<void> {
    const { timetable, lines } = this.build();
    await store.replace(timetable, lines);
  }
}
