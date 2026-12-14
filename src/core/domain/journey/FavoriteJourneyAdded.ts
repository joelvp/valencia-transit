import { DomainEvent } from "@/core/domain/shared/DomainEvent.ts";
import { DomainEventType } from "@/core/domain/shared/DomainEventType.ts";

export class FavoriteJourneyAdded extends DomainEvent {
  readonly eventName = DomainEventType.FAVORITE_JOURNEY_ADDED;

  constructor(
    readonly userId: string,
    readonly originStationId: string,
    readonly destinationStationId: string,
  ) {
    super(userId, "saved_journeys");
  }
}
