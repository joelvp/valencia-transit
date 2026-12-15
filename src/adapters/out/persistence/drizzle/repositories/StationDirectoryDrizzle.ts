import { and, eq } from "drizzle-orm";
import Fuse from "fuse.js";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import type { Station } from "@/core/domain/station/Station";
import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { StationId } from "@/core/domain/station/StationId";
import { StationMapper } from "@/adapters/out/persistence/drizzle/mappers/StationMapper";
import { stations } from "@/adapters/out/persistence/drizzle/schema";
import type { AppDatabase } from "@/adapters/out/persistence/drizzle/db";

type FuseItem = { original: Station; normalized: string };

function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f·']/g, "")
    .toLowerCase();
}

export class StationDirectoryDrizzle implements StationDirectory {
  constructor(private readonly db: AppDatabase) {}

  private fuseIndex: Fuse<FuseItem> | null = null;

  async findById(id: StationId): Promise<Station | null> {
    const rows = await this.db
      .select()
      .from(stations)
      .where(and(eq(stations.id, id.code), eq(stations.feedId, id.network.value)));
    return rows[0] ? StationMapper.toDomain(rows[0]) : null;
  }

  async findByName(name: string): Promise<Station[]> {
    const rows = await this.db.select().from(stations).where(eq(stations.name, name));
    return rows.map((row) => StationMapper.toDomain(row));
  }

  async searchByName(query: string): Promise<Station[]> {
    if (!this.fuseIndex) {
      const all = await this.findAll();
      const items: FuseItem[] = all.map((s) => ({
        original: s,
        normalized: normalize(s.name.value),
      }));
      this.fuseIndex = new Fuse(items, {
        keys: ["normalized"],
        threshold: 0.35,
        minMatchCharLength: 2,
        includeScore: true,
        ignoreLocation: true,
      });
    }

    const results = this.fuseIndex.search(normalize(query));
    return results.slice(0, 5).map((r) => r.item.original);
  }

  async findByNetwork(network: NetworkId): Promise<Station[]> {
    const rows = await this.db.select().from(stations).where(eq(stations.feedId, network.value));
    return rows.map((row) => StationMapper.toDomain(row));
  }

  async findAll(): Promise<Station[]> {
    const rows = await this.db.select().from(stations);
    return rows.map((row) => StationMapper.toDomain(row));
  }
}
