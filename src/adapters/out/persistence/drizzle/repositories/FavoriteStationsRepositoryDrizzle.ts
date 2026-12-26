import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FavoriteStations } from "@/core/domain/favorite/FavoriteStations";
import type { FavoriteStationsRepository } from "@/core/domain/favorite/FavoriteStationsRepository";
import type { UserId } from "@/core/domain/user/UserId";
import { favoriteStations, users } from "@/adapters/out/persistence/drizzle/schema";
import type * as schema from "@/adapters/out/persistence/drizzle/schema";
import { FavoriteStationsMapper } from "@/adapters/out/persistence/drizzle/mappers/FavoriteStationsMapper";

export class FavoriteStationsRepositoryDrizzle implements FavoriteStationsRepository {
  constructor(private readonly db: PostgresJsDatabase<typeof schema>) {}

  async findForChange(userId: UserId): Promise<FavoriteStations> {
    // Lock the users row: it exists even when the user has no favourites yet.
    await this.db.select({ id: users.id }).from(users).where(eq(users.id, userId.value)).for("update");
    return this.findByUserId(userId);
  }

  async findByUserId(userId: UserId): Promise<FavoriteStations> {
    const rows = await this.db
      .select()
      .from(favoriteStations)
      .where(eq(favoriteStations.userId, userId.value));
    return FavoriteStationsMapper.toDomain(userId, rows);
  }

  async save(favorites: FavoriteStations): Promise<void> {
    const rows = FavoriteStationsMapper.toPersistence(favorites);
    await this.db.transaction(async (tx) => {
      await tx.delete(favoriteStations).where(eq(favoriteStations.userId, favorites.userId.value));
      if (rows.length > 0) await tx.insert(favoriteStations).values(rows);
    });
  }
}
