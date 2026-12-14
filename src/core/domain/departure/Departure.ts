import type { TimeOfDay } from "@/core/domain/shared/TimeOfDay";
import type { LineRef } from "./LineRef";

/** Provenance of a Departure: fetched from a real-time provider, or derived from GTFS-static schedule. */
export type DepartureSource = "live" | "scheduled";

export class Departure {
  readonly minutesRemaining: number;

  constructor(
    readonly departureTime: TimeOfDay,
    readonly line: LineRef | null,
    readonly headsign: string | null,
    readonly referenceTime: TimeOfDay,
    readonly durationMinutes: number | null = null,
    readonly source: DepartureSource = "scheduled",
  ) {
    this.minutesRemaining = departureTime.minutesUntilFrom(referenceTime);
  }

  equals(other: Departure): boolean {
    return (
      this.departureTime.equals(other.departureTime) &&
      sameLine(this.line, other.line) &&
      this.headsign === other.headsign
    );
  }
}

export function sameLine(a: LineRef | null, b: LineRef | null): boolean {
  return a === null || b === null ? a === b : a.equals(b);
}
