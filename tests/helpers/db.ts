import { sql } from "drizzle-orm";
import { settlePendingFavoriteWrites } from "./favorites";
import type { AppDatabase } from "@/adapters/out/persistence/drizzle/db";

type TableName =
  | "stations"
  | "routes"
  | "route_stations"
  | "lines"
  | "line_stations"
  | "schedules"
  | "schedule_exceptions"
  | "trips"
  | "passing_times"
  | "fgv_station_ids"
  | "dataset_versions"
  | "system_events"
  | "analytics_events"
  | "users"
  | "saved_journeys";

const ALL_TABLES: TableName[] = [
  "passing_times",
  "trips",
  "schedule_exceptions",
  "schedules",
  "line_stations",
  "lines",
  "route_stations",
  "routes",
  "fgv_station_ids",
  "stations",
  "system_events",
  "analytics_events",
  "dataset_versions",
  "users",
];

export async function clearDatabase(db: AppDatabase): Promise<void> {
  await settlePendingFavoriteWrites();
  await clearTables(db, ...ALL_TABLES);
}

export async function clearTables(db: AppDatabase, ...tables: TableName[]): Promise<void> {
  const tableList = tables.join(", ");
  await db.execute(sql.raw(`TRUNCATE TABLE ${tableList} CASCADE`));
}
