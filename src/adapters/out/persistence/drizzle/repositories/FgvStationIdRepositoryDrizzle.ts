import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/adapters/out/persistence/drizzle/schema";
import { fgvStationIds } from "@/adapters/out/persistence/drizzle/schema";
import { bulkInsert } from "@/adapters/out/persistence/drizzle/bulkInsert";
import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { StationId } from "@/core/domain/station/StationId";
import type { LiveStationLink } from "@/core/domain/live/LiveStationLink";
import type { LiveStationLinkRepository } from "@/core/domain/live/LiveStationLinkRepository";
import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";

export class FgvStationIdRepositoryDrizzle implements LiveStationLinkRepository {
  constructor(
    private readonly db: PostgresJsDatabase<typeof schema>,
    private readonly network: NetworkId,
  ) {}

  async findLiveId(stationId: StationId): Promise<string | null> {
    if (!stationId.network.equals(this.network)) return null;
    const rows = await this.db
      .select({ fgvStationId: fgvStationIds.fgvStationId })
      .from(fgvStationIds)
      .where(
        and(
          eq(fgvStationIds.stationId, stationId.code),
          eq(fgvStationIds.feedId, this.network.value),
        ),
      );
    return rows[0] ? String(rows[0].fgvStationId) : null;
  }

  /** Delete the network's links + re-insert; the caller wraps it in a transaction. */
  async replaceForNetwork(network: NetworkId, links: LiveStationLink[]): Promise<void> {
    const rows = links.map((link) => ({
      stationId: link.stationId.code,
      feedId: network.value,
      fgvStationId: this.toFgvStationId(link.liveId),
      updatedAt: new Date(),
    }));

    await this.db.delete(fgvStationIds).where(eq(fgvStationIds.feedId, network.value));
    if (rows.length === 0) return;
    await bulkInsert(this.db, fgvStationIds, rows);
  }

  private toFgvStationId(liveId: string): number {
    const id = Number(liveId);
    if (!Number.isInteger(id)) {
      throw new InvalidArgumentError(`FGV station id must be an integer, got "${liveId}"`);
    }
    return id;
  }
}
