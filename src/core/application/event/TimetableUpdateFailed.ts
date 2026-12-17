import { ApplicationEvent } from "./ApplicationEvent.ts";
import { ApplicationEventType } from "./ApplicationEventType.ts";

export type TimetableUpdateStage = "download" | "read";

/** The published timetable couldn't be downloaded or read; the current data stays. */
export class TimetableUpdateFailed extends ApplicationEvent {
  readonly eventName = ApplicationEventType.TIMETABLE_UPDATE_FAILED;

  constructor(
    readonly network: string,
    readonly stage: TimetableUpdateStage,
    readonly reason: string,
  ) {
    super(network, "network");
  }
}
