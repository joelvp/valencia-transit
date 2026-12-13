import type { AuditEventType } from "./AuditEventType.ts";

// subjectId/subjectType map to the aggregate_id/aggregate_type columns.
export class StoredAuditEvent {
  constructor(
    readonly id: number,
    readonly type: AuditEventType,
    readonly occurredOn: Date,
    readonly body: Record<string, unknown>,
    readonly subjectId: string | null,
    readonly subjectType: string | null,
    readonly traceId: string | null,
  ) {}
}
