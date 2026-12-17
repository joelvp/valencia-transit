import { desc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { TimetableVersion } from "@/core/domain/timetable/TimetableVersion";
import type { TimetableVersionRepository } from "@/core/domain/timetable/TimetableVersionRepository";
import { TimetableVersionMapper } from "@/adapters/out/persistence/drizzle/mappers/TimetableVersionMapper";
import { timetableVersions } from "@/adapters/out/persistence/drizzle/schema";
import type * as schema from "@/adapters/out/persistence/drizzle/schema";

export class TimetableVersionRepositoryDrizzle implements TimetableVersionRepository {
  constructor(private readonly db: PostgresJsDatabase<typeof schema>) {}

  async findLatest(network: NetworkId): Promise<TimetableVersion | null> {
    const [row] = await this.db
      .select()
      .from(timetableVersions)
      .where(eq(timetableVersions.feedId, network.value))
      .orderBy(desc(timetableVersions.importedAt), desc(timetableVersions.id))
      .limit(1);
    return row ? TimetableVersionMapper.toDomain(row) : null;
  }

  async save(version: TimetableVersion): Promise<void> {
    await this.db.insert(timetableVersions).values(TimetableVersionMapper.toPersistence(version));
  }
}
