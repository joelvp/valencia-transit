import { eq, and, inArray, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { UserRepository } from "@/core/domain/user/UserRepository";
import type { User } from "@/core/domain/user/User";
import type { UserId } from "@/core/domain/user/UserId";
import type { UserIdentity } from "@/core/domain/user/UserIdentity";
import { Language } from "@/core/domain/user/Language";
import { users, userIdentities } from "@/adapters/out/persistence/drizzle/schema";
import type * as schema from "@/adapters/out/persistence/drizzle/schema";
import { UserMapper } from "@/adapters/out/persistence/drizzle/mappers/UserMapper";

class IdentityTakenError extends Error {}

export class UserRepositoryDrizzle implements UserRepository {
  constructor(private readonly db: PostgresJsDatabase<typeof schema>) {}

  async findByIdentity(identity: UserIdentity): Promise<User | null> {
    const owner = this.db
      .select({ userId: userIdentities.userId })
      .from(userIdentities)
      .where(
        and(
          eq(userIdentities.provider, identity.provider),
          eq(userIdentities.providerId, identity.providerId),
        ),
      );
    return this.findWhere(inArray(users.id, owner));
  }

  async findById(id: UserId): Promise<User | null> {
    return this.findWhere(eq(users.id, id.value));
  }

  async save(user: User): Promise<User> {
    const { user: userRow, identities } = UserMapper.toPersistence(user);
    try {
      await this.db.transaction(async (tx) => {
        const [upserted] = await tx
          .insert(users)
          .values(userRow)
          .onConflictDoUpdate({
            target: users.id,
            set: { language: userRow.language, lastSeenAt: userRow.lastSeenAt },
          })
          .returning({ inserted: sql<boolean>`(xmax = 0)` });

        const claimed = await tx
          .insert(userIdentities)
          .values(identities)
          .onConflictDoNothing()
          .returning({ providerId: userIdentities.providerId });

        // A new user whose identity already belongs to someone else lost a registration race.
        if (upserted!.inserted && claimed.length < identities.length) {
          throw new IdentityTakenError();
        }
      });
    } catch (error) {
      if (!(error instanceof IdentityTakenError)) throw error;
      const winner = await this.findByIdentity(user.identities[0]!);
      if (!winner) throw error;
      return winner;
    }
    return user;
  }

  async findLanguagesByProvider(provider: string): Promise<Map<string, Language>> {
    const rows = await this.db
      .select({ providerId: userIdentities.providerId, language: users.language })
      .from(userIdentities)
      .innerJoin(users, eq(userIdentities.userId, users.id))
      .where(eq(userIdentities.provider, provider));
    return new Map(
      rows.map((r) => [r.providerId, r.language ? new Language(r.language) : Language.default()]),
    );
  }

  private async findWhere(condition: ReturnType<typeof eq>): Promise<User | null> {
    const rows = await this.db
      .select({ user: users, identity: userIdentities })
      .from(users)
      .innerJoin(userIdentities, eq(userIdentities.userId, users.id))
      .where(condition);
    if (rows.length === 0) return null;
    return UserMapper.toDomain(
      rows[0]!.user,
      rows.map((r) => r.identity),
    );
  }
}
