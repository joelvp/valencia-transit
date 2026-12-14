import { ApplicationEvent } from "./ApplicationEvent.ts";
import { ApplicationEventType } from "./ApplicationEventType.ts";

export class LiveRouteSwitched extends ApplicationEvent {
  readonly eventName = ApplicationEventType.LIVE_ROUTE_SWITCHED;

  constructor(
    readonly from: string,
    readonly to: string,
    readonly reason: string,
  ) {
    super(to, "live_route");
  }
}
