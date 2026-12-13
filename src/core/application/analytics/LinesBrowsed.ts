import type { UsageContext } from "./UsageContext.ts";
import { AnalyticsEvent } from "./AnalyticsEvent.ts";
import { AnalyticsEventType } from "./AnalyticsEventType.ts";

export class LinesBrowsed extends AnalyticsEvent {
  readonly eventName = AnalyticsEventType.LINES_BROWSED;

  constructor(context: UsageContext) {
    super(context);
  }
}
