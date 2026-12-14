import type { ScheduleId } from "./ScheduleId";
import type { Weekdays } from "./Weekdays";
import type { DateRange } from "./DateRange";
import type { ScheduleException } from "./ScheduleException";
import type { ServiceDate } from "@/core/domain/time/ServiceDate";

export class Schedule {
  constructor(
    readonly id: ScheduleId,
    readonly weekdays: Weekdays,
    readonly dateRange: DateRange,
    readonly exceptions: ScheduleException[],
  ) {}

  /**
   * GTFS semantics: an exception for the date wins (added or removed); otherwise the weekday
   * flag and the date range (inclusive) must both allow it.
   */
  isActiveOn(date: ServiceDate): boolean {
    const exception = this.exceptions.find((e) => e.date === date.value);
    if (exception) return exception.isServiceAdded();
    return (
      this.weekdays.includes(date.dayOfWeek()) &&
      date.value >= this.dateRange.startDate &&
      date.value <= this.dateRange.endDate
    );
  }

  equals(other: Schedule): boolean {
    return this.id.equals(other.id);
  }
}
