import type { TimeOfDay } from "@/core/domain/shared/TimeOfDay";
import type { StationId } from "@/core/domain/station/StationId";
import type { Trip } from "@/core/domain/trip/Trip";
import type { LineRef } from "./LineRef";

/** A timetabled run between an origin and a destination: the read model departures are built from. */
export class ScheduledRun {
  private constructor(
    readonly departsAt: TimeOfDay,
    readonly arrivesAt: TimeOfDay | null,
    readonly line: LineRef | null,
    readonly headsign: string | null,
  ) {}

  static fromTrip(
    trip: Trip,
    originId: StationId,
    destinationId: StationId,
    line: LineRef | null,
  ): ScheduledRun | null {
    const departsAt = trip.getDepartureTimeAt(originId);
    if (!departsAt) return null;
    return new ScheduledRun(
      departsAt,
      trip.getDepartureTimeAt(destinationId) ?? null,
      line,
      trip.headsign,
    );
  }

  durationMinutes(): number | null {
    return this.arrivesAt ? this.arrivesAt.minutesUntilFrom(this.departsAt) : null;
  }
}
