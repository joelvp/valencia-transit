import { ApplicationEvent } from "./ApplicationEvent.ts";
import { ApplicationEventType } from "./ApplicationEventType.ts";

export class LiveDeparturesUnavailable extends ApplicationEvent {
  readonly eventName = ApplicationEventType.LIVE_DEPARTURES_UNAVAILABLE;

  constructor(
    readonly route: string,
    readonly reason: string,
    readonly since: string,
    readonly failures: number,
    /** How the route reached FGV (direct, relay, http-proxy). */
    readonly via?: string,
  ) {
    super(route, "live_route");
  }
}
