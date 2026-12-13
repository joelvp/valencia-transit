import type { UsageContext } from "./UsageContext.ts";
import { AnalyticsEvent } from "./AnalyticsEvent.ts";
import { AnalyticsEventType } from "./AnalyticsEventType.ts";
import type { SearchMode } from "./SearchMode.ts";

export type DeparturesSource = "live" | "scheduled" | "mixed";

export class DepartureSearched extends AnalyticsEvent {
  readonly eventName = AnalyticsEventType.DEPARTURE_SEARCHED;

  constructor(
    readonly originStationId: string,
    readonly destinationStationId: string,
    readonly resultsCount: number,
    readonly source: DeparturesSource,
    readonly mode: SearchMode,
    context: UsageContext,
  ) {
    super(context);
  }
}
