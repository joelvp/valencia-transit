import type { UsageContext } from "./UsageContext.ts";
import { AnalyticsEvent } from "./AnalyticsEvent.ts";
import { AnalyticsEventType } from "./AnalyticsEventType.ts";

export class HelpRequested extends AnalyticsEvent {
  readonly eventName = AnalyticsEventType.HELP_REQUESTED;

  constructor(context: UsageContext) {
    super(context);
  }
}
