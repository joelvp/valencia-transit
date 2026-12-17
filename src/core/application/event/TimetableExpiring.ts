import { ApplicationEvent } from "./ApplicationEvent.ts";
import { ApplicationEventType } from "./ApplicationEventType.ts";

/** The network's current timetable runs out soon and no newer one has been published. */
export class TimetableExpiring extends ApplicationEvent {
  readonly eventName = ApplicationEventType.TIMETABLE_EXPIRING;

  constructor(
    readonly network: string,
    readonly validTo: string,
    readonly daysLeft: number,
  ) {
    super(network, "network");
  }
}
