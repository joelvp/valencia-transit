import type { UsageContext } from "./UsageContext.ts";
import { AnalyticsEvent } from "./AnalyticsEvent.ts";
import { AnalyticsEventType } from "./AnalyticsEventType.ts";
import type { SearchMode } from "./SearchMode.ts";

export type DepartureSearchFailureReason =
  | "station_not_found"
  | "not_connected"
  | "no_service"
  | "no_active_service"
  | "no_more_today";

// Never carries user-typed text, only ids of stations that were resolved.
export class DepartureSearchFailed extends AnalyticsEvent {
  readonly eventName = AnalyticsEventType.DEPARTURE_SEARCH_FAILED;

  constructor(
    readonly reason: DepartureSearchFailureReason,
    readonly mode: SearchMode,
    context: UsageContext,
    readonly originStationId?: string,
    readonly destinationStationId?: string,
  ) {
    super(context);
  }
}
