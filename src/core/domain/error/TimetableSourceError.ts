import { DomainError } from "./DomainError";

/** A network's published timetable could not be downloaded or read. */
export class TimetableSourceError extends DomainError {
  readonly code = "TIMETABLE_SOURCE_ERROR";

  constructor(network: string, reason: string) {
    super(`Timetable source for ${network}: ${reason}`);
  }
}
