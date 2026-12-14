import { eq } from "drizzle-orm";
import type { TimetableStore } from "@/core/domain/timetable/TimetableStore";
import type { NetworkTimetable } from "@/core/domain/timetable/NetworkTimetable";
import type { Line } from "@/core/domain/line/Line";
import type { TransactionManager } from "@/core/domain/shared/TransactionManager";
import type { AppDatabase } from "@/adapters/out/persistence/drizzle/db";
import { bulkInsert } from "@/adapters/out/persistence/drizzle/bulkInsert";
import { StationMapper } from "@/adapters/out/persistence/drizzle/mappers/StationMapper";
import { ScheduleMapper } from "@/adapters/out/persistence/drizzle/mappers/ScheduleMapper";
import { LineMapper } from "@/adapters/out/persistence/drizzle/mappers/LineMapper";
import { RouteMapper } from "@/adapters/out/persistence/drizzle/mappers/RouteMapper";
import { TripMapper } from "@/adapters/out/persistence/drizzle/mappers/TripMapper";
import {
  stations,
  schedules,
  scheduleExceptions,
  lines,
  lineStations,
  routes,
  routeStations,
  trips,
  passingTimes,
} from "@/adapters/out/persistence/drizzle/schema";

/** `db` must be the transaction-aware one, so every statement of `replace` joins its transaction. */
export class TimetableStoreDrizzle implements TimetableStore {
  constructor(
    private readonly db: AppDatabase,
    private readonly transactionManager: TransactionManager,
  ) {}

  async replace(timetable: NetworkTimetable, networkLines: Line[]): Promise<void> {
    const feedId = timetable.network.value;
    const stationRows = timetable.stations.map((s) => StationMapper.toPersistence(s));
    const scheduleMapped = timetable.schedules.map((s) => ScheduleMapper.toPersistence(s, feedId));
    const lineMapped = networkLines.map((l) => LineMapper.toPersistence(l));
    const routeMapped = timetable.routes.map((r) => RouteMapper.toPersistence(r));
    const tripMapped = timetable.trips.map((t) => TripMapper.toPersistence(t, feedId));

    await this.transactionManager.run(async () => {
      await this.deleteNetwork(feedId);

      await bulkInsert(this.db, stations, stationRows);
      await bulkInsert(this.db, schedules, scheduleMapped.map((m) => m.schedule));
      await bulkInsert(this.db, scheduleExceptions, scheduleMapped.flatMap((m) => m.scheduleExceptions));
      await bulkInsert(this.db, lines, lineMapped.map((m) => m.line));
      await bulkInsert(this.db, lineStations, lineMapped.flatMap((m) => m.lineStations));
      await bulkInsert(this.db, routes, routeMapped.map((m) => m.route));
      await bulkInsert(this.db, routeStations, routeMapped.flatMap((m) => m.stations));
      await bulkInsert(this.db, trips, tripMapped.map((m) => m.trip));
      await bulkInsert(this.db, passingTimes, tripMapped.flatMap((m) => m.passingTimes));
    });
  }

  /** Children before parents: the foreign keys are checked per statement. */
  private async deleteNetwork(feedId: string): Promise<void> {
    await this.db.delete(passingTimes).where(eq(passingTimes.feedId, feedId));
    await this.db.delete(trips).where(eq(trips.feedId, feedId));
    await this.db.delete(routeStations).where(eq(routeStations.feedId, feedId));
    await this.db.delete(routes).where(eq(routes.feedId, feedId));
    await this.db.delete(lineStations).where(eq(lineStations.feedId, feedId));
    await this.db.delete(lines).where(eq(lines.feedId, feedId));
    await this.db.delete(scheduleExceptions).where(eq(scheduleExceptions.feedId, feedId));
    await this.db.delete(schedules).where(eq(schedules.feedId, feedId));
    await this.db.delete(stations).where(eq(stations.feedId, feedId));
  }
}
