import type { AuditEvent } from "./AuditEvent.ts";
import type { AuditEventType } from "./AuditEventType.ts";
import type { StoredAuditEvent } from "./StoredAuditEvent.ts";

export interface AuditEventRepository {
  save(event: AuditEvent): Promise<void>;
  findAll(): Promise<StoredAuditEvent[]>;
  findByType(type: AuditEventType): Promise<StoredAuditEvent[]>;
  findBySubjectId(subjectId: string): Promise<StoredAuditEvent[]>;
}
