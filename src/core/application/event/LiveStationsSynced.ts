import { ApplicationEvent } from "./ApplicationEvent.ts";
import { ApplicationEventType } from "./ApplicationEventType.ts";

export class LiveStationsSynced extends ApplicationEvent {
  readonly eventName = ApplicationEventType.LIVE_STATIONS_SYNCED;

  constructor(
    readonly mappedCount: number,
    readonly unmatchedLiveStationsCount: number,
    readonly unmatchedStationsCount: number,
    traceId?: string,
  ) {
    super(undefined, undefined, traceId);
  }
}
