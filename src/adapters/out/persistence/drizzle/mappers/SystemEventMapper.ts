import type { ApplicationEvent } from "@/core/application/event/ApplicationEvent";
import type { ApplicationEventType } from "@/core/application/event/ApplicationEventType";
import { StoredSystemEvent } from "@/core/application/event/StoredSystemEvent";

type SystemEventRow = {
  id: number;
  type: string;
  occurredOn: Date;
  body: unknown;
  subjectId: string | null;
  subjectType: string | null;
  traceId: string | null;
};

type SystemEventInsert = {
  type: string;
  occurredOn: Date;
  body: Record<string, unknown>;
  subjectId: string | null;
  subjectType: string | null;
  traceId: string | null;
};

export const SystemEventMapper = {
  toDomain(row: SystemEventRow): StoredSystemEvent {
    return new StoredSystemEvent(
      row.id,
      row.type as ApplicationEventType,
      row.occurredOn,
      row.body as Record<string, unknown>,
      row.subjectId,
      row.subjectType,
      row.traceId,
    );
  },

  toPersistence(event: ApplicationEvent): SystemEventInsert {
    return {
      type: event.eventName,
      occurredOn: event.occurredOn,
      body: { ...event },
      subjectId: event.subjectId ?? null,
      subjectType: event.subjectType ?? null,
      traceId: event.traceId ?? null,
    };
  },
};
