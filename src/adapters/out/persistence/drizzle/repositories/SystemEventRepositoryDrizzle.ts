import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { ApplicationEvent } from "@/core/application/event/ApplicationEvent";
import type { ApplicationEventType } from "@/core/application/event/ApplicationEventType";
import type { SystemEventRepository } from "@/core/application/event/SystemEventRepository";
import type { StoredSystemEvent } from "@/core/application/event/StoredSystemEvent";
import { SystemEventMapper } from "@/adapters/out/persistence/drizzle/mappers/SystemEventMapper";
import { systemEvents } from "@/adapters/out/persistence/drizzle/schema";
import type * as schema from "@/adapters/out/persistence/drizzle/schema";

export class SystemEventRepositoryDrizzle implements SystemEventRepository {
  constructor(private readonly db: PostgresJsDatabase<typeof schema>) {}

  async save(event: ApplicationEvent): Promise<void> {
    await this.db.insert(systemEvents).values(SystemEventMapper.toPersistence(event));
  }

  async findAll(): Promise<StoredSystemEvent[]> {
    const rows = await this.db.select().from(systemEvents);
    return rows.map((row) => SystemEventMapper.toDomain(row));
  }

  async findByType(type: ApplicationEventType): Promise<StoredSystemEvent[]> {
    const rows = await this.db.select().from(systemEvents).where(eq(systemEvents.type, type));
    return rows.map((row) => SystemEventMapper.toDomain(row));
  }

  async findBySubjectId(subjectId: string): Promise<StoredSystemEvent[]> {
    const rows = await this.db
      .select()
      .from(systemEvents)
      .where(eq(systemEvents.subjectId, subjectId));
    return rows.map((row) => SystemEventMapper.toDomain(row));
  }

  async findByTypesSince(types: ApplicationEventType[], since: Date): Promise<StoredSystemEvent[]> {
    if (types.length === 0) return [];
    const rows = await this.db
      .select()
      .from(systemEvents)
      .where(and(inArray(systemEvents.type, types), gte(systemEvents.occurredOn, since)))
      .orderBy(asc(systemEvents.occurredOn), asc(systemEvents.id));
    return rows.map((row) => SystemEventMapper.toDomain(row));
  }

  async findLatestBySubjectId(
    subjectId: string,
    types: ApplicationEventType[],
  ): Promise<StoredSystemEvent | null> {
    if (types.length === 0) return null;
    const [row] = await this.db
      .select()
      .from(systemEvents)
      .where(and(eq(systemEvents.subjectId, subjectId), inArray(systemEvents.type, types)))
      .orderBy(desc(systemEvents.occurredOn), desc(systemEvents.id))
      .limit(1);
    return row ? SystemEventMapper.toDomain(row) : null;
  }
}
