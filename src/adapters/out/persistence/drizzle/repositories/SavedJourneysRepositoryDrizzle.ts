import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import type { UserId } from "@/core/domain/user/UserId";
import { savedJourneys } from "@/adapters/out/persistence/drizzle/schema";
import type * as schema from "@/adapters/out/persistence/drizzle/schema";
import { SavedJourneysMapper } from "@/adapters/out/persistence/drizzle/mappers/SavedJourneysMapper";

export class SavedJourneysRepositoryDrizzle implements SavedJourneysRepository {
  constructor(private readonly db: PostgresJsDatabase<typeof schema>) {}

  async findByUserId(userId: UserId): Promise<SavedJourneys> {
    const rows = await this.db
      .select()
      .from(savedJourneys)
      .where(eq(savedJourneys.userId, userId.value));
    return SavedJourneysMapper.toDomain(userId, rows);
  }

  async save(saved: SavedJourneys): Promise<void> {
    const rows = SavedJourneysMapper.toPersistence(saved);
    await this.db.transaction(async (tx) => {
      await tx.delete(savedJourneys).where(eq(savedJourneys.userId, saved.userId.value));
      if (rows.length > 0) await tx.insert(savedJourneys).values(rows);
    });
  }
}
