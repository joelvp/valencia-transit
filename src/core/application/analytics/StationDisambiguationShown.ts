import type { UsageContext } from "./UsageContext.ts";
import { AnalyticsEvent } from "./AnalyticsEvent.ts";
import { AnalyticsEventType } from "./AnalyticsEventType.ts";
import type { SearchMode } from "./SearchMode.ts";

export class StationDisambiguationShown extends AnalyticsEvent {
  readonly eventName = AnalyticsEventType.STATION_DISAMBIGUATION_SHOWN;

  constructor(
    readonly field: "origin" | "destination",
    readonly candidatesCount: number,
    readonly mode: SearchMode,
    context: UsageContext,
  ) {
    super(context);
  }
}
