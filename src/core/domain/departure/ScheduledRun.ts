import type { TimeOfDay } from "@/core/domain/time/TimeOfDay";
import type { StationRun } from "@/core/domain/timetable/StationRun";
import type { TimetableRun } from "@/core/domain/timetable/TimetableRun";
import type { LineRef } from "./LineRef";

/** A timetabled run between an origin and a destination: the read model departures are built from. */
export class ScheduledRun {
  private constructor(
    readonly departsAt: TimeOfDay,
    readonly arrivesAt: TimeOfDay | null,
    readonly line: LineRef | null,
    readonly headsign: string | null,
  ) {}

  static fromTimetableRun(run: TimetableRun, line: LineRef | null): ScheduledRun {
    return new ScheduledRun(run.departsAt, run.arrivesAt, line, run.headsign);
  }

  static fromStationRun(run: StationRun, line: LineRef | null): ScheduledRun {
    return new ScheduledRun(run.departsAt, null, line, run.headsign);
  }

  durationMinutes(): number | null {
    return this.arrivesAt ? this.arrivesAt.minutesUntilFrom(this.departsAt) : null;
  }
}
