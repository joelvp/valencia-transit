import type { AuditEvent } from "@/core/application/event/AuditEvent";
import type { AuditEventType } from "@/core/application/event/AuditEventType";
import { StoredAuditEvent } from "@/core/application/event/StoredAuditEvent";

type AuditEventRow = {
  id: number;
  type: string;
  occurredOn: Date;
  body: unknown;
  aggregateId: string | null;
  aggregateType: string | null;
  traceId: string | null;
};

type AuditEventInsert = {
  type: string;
  occurredOn: Date;
  body: Record<string, unknown>;
  aggregateId: string | null;
  aggregateType: string | null;
  traceId: string | null;
};

export const AuditEventMapper = {
  toDomain(row: AuditEventRow): StoredAuditEvent {
    return new StoredAuditEvent(
      row.id,
      row.type as AuditEventType,
      row.occurredOn,
      row.body as Record<string, unknown>,
      row.aggregateId,
      row.aggregateType,
      row.traceId,
    );
  },

  toPersistence(event: AuditEvent): AuditEventInsert {
    // Domain events keep traceId in a private field that the spread would leak into the body.
    const body = { ...event } as Record<string, unknown>;
    delete body._traceId;
    const [subjectId, subjectType] =
      "aggregateId" in event
        ? [event.aggregateId, event.aggregateType]
        : [event.subjectId, event.subjectType];
    return {
      type: event.eventName,
      occurredOn: event.occurredOn,
      body,
      aggregateId: subjectId ?? null,
      aggregateType: subjectType ?? null,
      traceId: event.traceId ?? null,
    };
  },
};
