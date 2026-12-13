import type { UsageContext } from "./UsageContext.ts";
import { AnalyticsEvent } from "./AnalyticsEvent.ts";
import { AnalyticsEventType } from "./AnalyticsEventType.ts";

export class PrivacyViewed extends AnalyticsEvent {
  readonly eventName = AnalyticsEventType.PRIVACY_VIEWED;

  constructor(context: UsageContext) {
    super(context);
  }
}
