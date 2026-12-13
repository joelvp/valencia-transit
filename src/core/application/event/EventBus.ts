import type { DomainEvent } from "@/core/domain/shared/DomainEvent.ts";
import type { ApplicationEvent } from "./ApplicationEvent.ts";
import type { AnalyticsEvent } from "@/core/application/analytics/AnalyticsEvent.ts";

export type PublishableEvent = DomainEvent | ApplicationEvent | AnalyticsEvent;

export interface EventBus {
  publish(event: PublishableEvent): Promise<void>;
}
