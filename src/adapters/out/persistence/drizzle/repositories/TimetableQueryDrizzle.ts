import { sql } from "drizzle-orm";
import type { TimetableQuery } from "@/core/domain/timetable/TimetableQuery";
import type { StationRun } from "@/core/domain/timetable/StationRun";
import type { TimetableRun } from "@/core/domain/timetable/TimetableRun";
import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { StationId } from "@/core/domain/station/StationId";
import type { ServiceDate } from "@/core/domain/time/ServiceDate";
import { TimeOfDay } from "@/core/domain/time/TimeOfDay";
import { LineId } from "@/core/domain/line/LineId";
import type { AppDatabase } from "@/adapters/out/persistence/drizzle/db";

/** Index = Date#getUTCDay: 0 = Sunday. Column names are fixed here, never user input. */
const WEEKDAY_COLUMNS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

type RunRow = {
  departs_at: string;
  arrives_at: string;
  route_line_id: string | null;
  headsign: string | null;
};

export class TimetableQueryDrizzle implements TimetableQuery {
  constructor(private readonly db: AppDatabase) {}

  async runsBetween(
    origin: StationId,
    destination: StationId,
    serviceDate: ServiceDate,
    after: TimeOfDay,
  ): Promise<TimetableRun[]> {
    const network = origin.network;
    // Different networks share no trips.
    if (!destination.network.equals(network)) return [];

    const rows: RunRow[] = await this.db.execute(sql`
      SELECT o.departure_time AS departs_at,
             d.departure_time AS arrives_at,
             r.line_id AS route_line_id,
             t.headsign AS headsign
      FROM passing_times o
      JOIN trips t ON t.id = o.trip_id AND t.feed_id = o.feed_id
      JOIN passing_times d ON d.trip_id = o.trip_id AND d.feed_id = o.feed_id
        AND d.station_id = ${destination.code} AND d.sequence > o.sequence
      JOIN schedules s ON s.id = t.schedule_id AND s.feed_id = t.feed_id
      LEFT JOIN schedule_exceptions e ON e.schedule_id = s.id AND e.feed_id = s.feed_id
        AND e.date = ${serviceDate.value}::date
      JOIN routes r ON r.id = t.route_id AND r.feed_id = t.feed_id
      WHERE o.feed_id = ${network.value}
        AND o.station_id = ${origin.code}
        AND o.departure_time > ${after.value}
        AND ${this.activeOn(serviceDate)}
      ORDER BY o.departure_time
    `);

    return rows.map((row) => ({
      departsAt: new TimeOfDay(row.departs_at),
      arrivesAt: new TimeOfDay(row.arrives_at),
      routeLineId: row.route_line_id ? LineId.of(network, row.route_line_id) : null,
      headsign: row.headsign,
    }));
  }

  async runsFrom(
    station: StationId,
    serviceDate: ServiceDate,
    after: TimeOfDay,
    until: TimeOfDay,
  ): Promise<StationRun[]> {
    const network = station.network;
    const rows: Omit<RunRow, "arrives_at">[] = await this.db.execute(sql`
      SELECT o.departure_time AS departs_at,
             r.line_id AS route_line_id,
             t.headsign AS headsign
      FROM passing_times o
      JOIN trips t ON t.id = o.trip_id AND t.feed_id = o.feed_id
      JOIN schedules s ON s.id = t.schedule_id AND s.feed_id = t.feed_id
      LEFT JOIN schedule_exceptions e ON e.schedule_id = s.id AND e.feed_id = s.feed_id
        AND e.date = ${serviceDate.value}::date
      JOIN routes r ON r.id = t.route_id AND r.feed_id = t.feed_id
      WHERE o.feed_id = ${network.value}
        AND o.station_id = ${station.code}
        AND o.departure_time > ${after.value}
        AND o.departure_time <= ${until.value}
        AND EXISTS (
          SELECT 1 FROM passing_times n
          WHERE n.trip_id = o.trip_id AND n.feed_id = o.feed_id AND n.sequence > o.sequence
        )
        AND ${this.activeOn(serviceDate)}
      ORDER BY o.departure_time
    `);

    return rows.map((row) => ({
      departsAt: new TimeOfDay(row.departs_at),
      routeLineId: row.route_line_id ? LineId.of(network, row.route_line_id) : null,
      headsign: row.headsign,
    }));
  }

  async hasServiceOn(network: NetworkId, serviceDate: ServiceDate): Promise<boolean> {
    const rows: unknown[] = await this.db.execute(sql`
      SELECT 1
      FROM schedules s
      LEFT JOIN schedule_exceptions e ON e.schedule_id = s.id AND e.feed_id = s.feed_id
        AND e.date = ${serviceDate.value}::date
      WHERE s.feed_id = ${network.value} AND ${this.activeOn(serviceDate)}
      LIMIT 1
    `);
    return rows.length > 0;
  }

  /**
   * Same rule as Schedule.isActiveOn: an exception for the date wins; otherwise the weekday flag
   * and the (inclusive) date range. Needs `s` (schedules) and `e` (its exception for the date).
   */
  private activeOn(serviceDate: ServiceDate) {
    const weekday = sql.raw(`s.${WEEKDAY_COLUMNS[serviceDate.dayOfWeek()]!}`);
    return sql`COALESCE(e.is_active,
      ${weekday} AND ${serviceDate.value}::date BETWEEN s.start_date AND s.end_date)`;
  }
}
