import type { StationId } from "@/core/domain/station/StationId.ts";
import { InvalidJourneyError } from "@/core/domain/error/InvalidJourneyError.ts";

export class Journey {
  constructor(
    readonly originId: StationId,
    readonly destinationId: StationId,
  ) {
    if (originId.equals(destinationId)) {
      throw new InvalidJourneyError("Journey origin and destination must differ");
    }
  }

  equals(other: Journey): boolean {
    return this.originId.equals(other.originId) && this.destinationId.equals(other.destinationId);
  }
}
