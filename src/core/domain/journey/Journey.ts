import { StationId } from "@/core/domain/station/StationId.ts";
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

  /** Journey between two serialised station ids; null when either is malformed or they are equal. */
  static tryParse(originId: string, destinationId: string): Journey | null {
    const origin = StationId.tryParse(originId);
    const destination = StationId.tryParse(destinationId);
    if (!origin || !destination || origin.equals(destination)) return null;
    return new Journey(origin, destination);
  }

  equals(other: Journey): boolean {
    return this.originId.equals(other.originId) && this.destinationId.equals(other.destinationId);
  }
}
