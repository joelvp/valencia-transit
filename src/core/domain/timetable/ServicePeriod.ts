import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";
import { ServiceDate } from "@/core/domain/time/ServiceDate";
import type { Schedule } from "./Schedule";

/** First and last service day a timetable runs on (inclusive). */
export class ServicePeriod {
  constructor(
    readonly from: ServiceDate,
    readonly to: ServiceDate,
  ) {
    if (to.isBefore(from)) {
      throw new InvalidArgumentError(`ServicePeriod ends (${to}) before it starts (${from})`);
    }
  }

  /**
   * The days the schedules actually run, or null if they never do. Calendar ranges can be wider
   * than the service (GTFS feeds often pair an all-zero weekday row with added dates), so the
   * bounds are trimmed to the first and last active day.
   */
  static of(schedules: Schedule[]): ServicePeriod | null {
    const dates = schedules.flatMap((s) => [
      s.dateRange.startDate,
      s.dateRange.endDate,
      ...s.exceptions.filter((e) => e.isServiceAdded()).map((e) => e.date),
    ]);
    if (dates.length === 0) return null;
    dates.sort();

    const runs = (date: ServiceDate) => schedules.some((s) => s.isActiveOn(date));
    const last = new ServiceDate(dates[dates.length - 1]!);
    let from = new ServiceDate(dates[0]!);
    while (!runs(from) && from.isBefore(last)) from = from.next();
    if (!runs(from)) return null;
    let to = last;
    while (!runs(to)) to = to.previous();
    return new ServicePeriod(from, to);
  }

  covers(date: ServiceDate): boolean {
    return !date.isBefore(this.from) && !this.to.isBefore(date);
  }

  /** Service days left after `today`: 0 when today is the last one, negative once it has ended. */
  daysLeftAfter(today: ServiceDate): number {
    return today.daysUntil(this.to);
  }

  equals(other: ServicePeriod): boolean {
    return this.from.equals(other.from) && this.to.equals(other.to);
  }
}
