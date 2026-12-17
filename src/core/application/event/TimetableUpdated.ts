import { ApplicationEvent } from "./ApplicationEvent.ts";
import { ApplicationEventType } from "./ApplicationEventType.ts";

/** A newly published timetable passed the checks and replaced the network's data. */
export class TimetableUpdated extends ApplicationEvent {
  readonly eventName = ApplicationEventType.TIMETABLE_UPDATED;

  constructor(
    readonly network: string,
    readonly validFrom: string,
    readonly validTo: string,
    readonly stations: number,
    readonly routes: number,
    readonly trips: number,
    readonly checksum: string,
  ) {
    super(network, "network");
  }
}
