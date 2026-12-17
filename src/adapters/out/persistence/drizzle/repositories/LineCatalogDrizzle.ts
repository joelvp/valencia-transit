import { and, eq, inArray } from "drizzle-orm";
import type { LineCatalog } from "@/core/domain/line/LineCatalog";
import type { Line } from "@/core/domain/line/Line";
import type { LineId } from "@/core/domain/line/LineId";
import type { StationId } from "@/core/domain/station/StationId";
import { LineMapper } from "@/adapters/out/persistence/drizzle/mappers/LineMapper";
import { lines, lineStations } from "@/adapters/out/persistence/drizzle/schema";
import type { AppDatabase } from "@/adapters/out/persistence/drizzle/db";

type LineRow = { id: string; feedId: string; name: string; color: string | null; transportType: string };

export class LineCatalogDrizzle implements LineCatalog {
  constructor(private readonly db: AppDatabase) {}

  async findById(id: LineId): Promise<Line | null> {
    const rows = await this.db
      .select()
      .from(lines)
      .where(and(eq(lines.id, id.code), eq(lines.feedId, id.network.value)));
    return (await this.withStops(rows))[0] ?? null;
  }

  async findAll(): Promise<Line[]> {
    return this.withStops(await this.db.select().from(lines));
  }

  async servingBoth(origin: StationId, destination: StationId): Promise<Line[]> {
    const network = origin.network.value;
    if (destination.network.value !== network) return [];

    const stopsOf = (station: StationId) =>
      this.db
        .select({ lineId: lineStations.lineId })
        .from(lineStations)
        .where(and(eq(lineStations.stationId, station.code), eq(lineStations.feedId, network)));
    const [atOrigin, atDestination] = await Promise.all([stopsOf(origin), stopsOf(destination)]);

    const atDestinationIds = new Set(atDestination.map((r) => r.lineId));
    const lineIds = atOrigin.map((r) => r.lineId).filter((id) => atDestinationIds.has(id));
    if (lineIds.length === 0) return [];

    const rows = await this.db
      .select()
      .from(lines)
      .where(and(eq(lines.feedId, network), inArray(lines.id, lineIds)));
    return this.withStops(rows);
  }

  async servingStation(station: StationId): Promise<Line[]> {
    const network = station.network.value;
    const stops = await this.db
      .select({ lineId: lineStations.lineId })
      .from(lineStations)
      .where(and(eq(lineStations.stationId, station.code), eq(lineStations.feedId, network)));
    if (stops.length === 0) return [];

    const rows = await this.db
      .select()
      .from(lines)
      .where(and(eq(lines.feedId, network), inArray(lines.id, stops.map((r) => r.lineId))));
    return this.withStops(rows);
  }

  /** One query for the stops of all the given lines, not one per line. */
  private async withStops(lineRows: LineRow[]): Promise<Line[]> {
    if (lineRows.length === 0) return [];
    const networks = [...new Set(lineRows.map((r) => r.feedId))];
    const stopRows = await this.db
      .select()
      .from(lineStations)
      .where(
        and(
          inArray(lineStations.feedId, networks),
          inArray(lineStations.lineId, lineRows.map((r) => r.id)),
        ),
      );

    const stopsByLine = new Map<string, typeof stopRows>();
    for (const stop of stopRows) {
      const key = `${stop.feedId}:${stop.lineId}`;
      stopsByLine.set(key, [...(stopsByLine.get(key) ?? []), stop]);
    }
    return lineRows.map((row) => LineMapper.toDomain(row, stopsByLine.get(`${row.feedId}:${row.id}`) ?? []));
  }
}
