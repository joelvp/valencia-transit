import { ApplicationEvent } from "./ApplicationEvent.ts";
import { ApplicationEventType } from "./ApplicationEventType.ts";

/** A lookup that timed out was repeated with a long deadline, to tell a slow FGV from a silent one. */
export class LiveSlowCheckCompleted extends ApplicationEvent {
  readonly eventName = ApplicationEventType.LIVE_SLOW_CHECK_COMPLETED;

  constructor(
    readonly route: string,
    /** null = no answer within `timeoutMs`. */
    readonly answeredInMs: number | null,
    readonly timeoutMs: number,
  ) {
    super(route, "live_route");
  }
}
