import type { TimetableProblem } from "@/core/domain/timetable/TimetableUpdatePolicy";
import { ApplicationEvent } from "./ApplicationEvent.ts";
import { ApplicationEventType } from "./ApplicationEventType.ts";

/** A new timetable was published but failed the checks; the current data stays. */
export class TimetableUpdateRejected extends ApplicationEvent {
  readonly eventName = ApplicationEventType.TIMETABLE_UPDATE_REJECTED;

  constructor(
    readonly network: string,
    readonly problems: TimetableProblem[],
    readonly checksum: string,
  ) {
    super(network, "network");
  }
}
