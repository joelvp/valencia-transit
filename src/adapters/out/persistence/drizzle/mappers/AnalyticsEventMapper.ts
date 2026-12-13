import type { AnalyticsEvent } from "@/core/application/analytics/AnalyticsEvent";
import type { AnalyticsEventType } from "@/core/application/analytics/AnalyticsEventType";
import { StoredAnalyticsEvent } from "@/core/application/analytics/StoredAnalyticsEvent";

type AnalyticsEventRow = {
  id: number;
  type: string;
  occurredOn: Date;
  body: unknown;
  userId: string | null;
  traceId: string | null;
};

type AnalyticsEventInsert = {
  type: string;
  occurredOn: Date;
  body: Record<string, unknown>;
  userId: string | null;
  traceId: string | null;
};

export const AnalyticsEventMapper = {
  toDomain(row: AnalyticsEventRow): StoredAnalyticsEvent {
    return new StoredAnalyticsEvent(
      row.id,
      row.type as AnalyticsEventType,
      row.occurredOn,
      row.body as Record<string, unknown>,
      row.userId,
      row.traceId,
    );
  },

  toPersistence(event: AnalyticsEvent): AnalyticsEventInsert {
    return {
      type: event.eventName,
      occurredOn: event.occurredOn,
      body: { ...event } as Record<string, unknown>,
      userId: event.userId ?? null,
      traceId: event.traceId ?? null,
    };
  },
};
