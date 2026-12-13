import type { UsageContext } from "./UsageContext.ts";
import { AnalyticsEvent } from "./AnalyticsEvent.ts";
import { AnalyticsEventType } from "./AnalyticsEventType.ts";

export class StationLocationRequested extends AnalyticsEvent {
  readonly eventName = AnalyticsEventType.STATION_LOCATION_REQUESTED;

  constructor(
    readonly stationId: string,
    context: UsageContext,
  ) {
    super(context);
  }
}
