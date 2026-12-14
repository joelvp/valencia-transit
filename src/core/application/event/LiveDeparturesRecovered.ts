import { ApplicationEvent } from "./ApplicationEvent.ts";
import { ApplicationEventType } from "./ApplicationEventType.ts";

export class LiveDeparturesRecovered extends ApplicationEvent {
  readonly eventName = ApplicationEventType.LIVE_DEPARTURES_RECOVERED;

  constructor(
    readonly route: string,
    readonly downForMinutes: number,
  ) {
    super(route, "live_route");
  }
}
