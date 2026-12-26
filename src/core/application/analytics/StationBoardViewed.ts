import type { UsageContext } from "./UsageContext.ts";
import { AnalyticsEvent } from "./AnalyticsEvent.ts";
import { AnalyticsEventType } from "./AnalyticsEventType.ts";
import type { DeparturesSource } from "./DepartureSearched.ts";

export type StationBoardMode = "open" | "refresh";

export class StationBoardViewed extends AnalyticsEvent {
  readonly eventName = AnalyticsEventType.STATION_BOARD_VIEWED;

  constructor(
    readonly stationId: string,
    readonly departuresCount: number,
    readonly source: DeparturesSource | null,
    readonly mode: StationBoardMode,
    context: UsageContext,
  ) {
    super(context);
  }
}
