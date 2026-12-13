import type { AnalyticsEventType } from "./AnalyticsEventType.ts";
import type { Channel, UsageContext } from "./UsageContext.ts";

export abstract class AnalyticsEvent {
  readonly occurredOn: Date;
  abstract readonly eventName: AnalyticsEventType;
  readonly channel: Channel;
  readonly userId?: string;
  readonly traceId?: string;

  constructor(context: UsageContext) {
    this.occurredOn = new Date();
    this.channel = context.channel;
    this.userId = context.userId;
    this.traceId = context.traceId;
  }
}
