import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { AuditEvent } from "@/core/application/event/AuditEvent";
import type { AuditEventRepository } from "@/core/application/event/AuditEventRepository";
import type { AuditEventType } from "@/core/application/event/AuditEventType";
import type { StoredAuditEvent } from "@/core/application/event/StoredAuditEvent";
import { AuditEventMapper } from "@/adapters/out/persistence/drizzle/mappers/AuditEventMapper";
import { domainEvents } from "@/adapters/out/persistence/drizzle/schema";
import type * as schema from "@/adapters/out/persistence/drizzle/schema";

export class AuditEventRepositoryDrizzle implements AuditEventRepository {
  constructor(private readonly db: PostgresJsDatabase<typeof schema>) {}

  async save(event: AuditEvent): Promise<void> {
    const data = AuditEventMapper.toPersistence(event);
    await this.db.insert(domainEvents).values(data);
  }

  async findAll(): Promise<StoredAuditEvent[]> {
    const rows = await this.db.select().from(domainEvents);
    return rows.map((row) => AuditEventMapper.toDomain(row));
  }

  async findByType(type: AuditEventType): Promise<StoredAuditEvent[]> {
    const rows = await this.db.select().from(domainEvents).where(eq(domainEvents.type, type));
    return rows.map((row) => AuditEventMapper.toDomain(row));
  }

  async findBySubjectId(subjectId: string): Promise<StoredAuditEvent[]> {
    const rows = await this.db
      .select()
      .from(domainEvents)
      .where(eq(domainEvents.aggregateId, subjectId));
    return rows.map((row) => AuditEventMapper.toDomain(row));
  }
}
