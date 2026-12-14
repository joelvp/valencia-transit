import { DomainEvent } from "@/core/domain/shared/DomainEvent.ts";
import { DomainEventType } from "@/core/domain/shared/DomainEventType.ts";

export class FavoriteJourneyRemoved extends DomainEvent {
  readonly eventName = DomainEventType.FAVORITE_JOURNEY_REMOVED;

  constructor(
    readonly userId: string,
    readonly originStationId: string,
    readonly destinationStationId: string,
  ) {
    super(userId, "saved_journeys");
  }
}
