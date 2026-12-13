import type { UsageContext } from "./UsageContext.ts";
import { AnalyticsEvent } from "./AnalyticsEvent.ts";
import { AnalyticsEventType } from "./AnalyticsEventType.ts";

export class LineStationsViewed extends AnalyticsEvent {
  readonly eventName = AnalyticsEventType.LINE_STATIONS_VIEWED;

  constructor(
    readonly lineId: string,
    context: UsageContext,
  ) {
    super(context);
  }
}
