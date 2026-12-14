import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { EventBus } from "@/core/application/event/EventBus";
import type { UserId } from "@/core/domain/user/UserId";
import { Journey } from "@/core/domain/journey/Journey";

export type RemoveFavoriteJourneyResult = { status: "removed" | "not_saved" };

export class RemoveFavoriteJourney {
  constructor(
    private readonly savedJourneysRepository: SavedJourneysRepository,
    private readonly eventBus: EventBus,
  ) {}

  async execute(
    userId: UserId,
    originId: string,
    destinationId: string,
    traceId?: string,
  ): Promise<RemoveFavoriteJourneyResult> {
    // A malformed or same-station journey can never be saved, so it is simply not a favorite.
    const journey = Journey.tryParse(originId, destinationId);
    if (!journey) return { status: "not_saved" };

    const saved = await this.savedJourneysRepository.findByUserId(userId);
    const status = saved.removeFavorite(journey);
    if (status !== "removed") return { status };

    await this.savedJourneysRepository.save(saved);
    for (const event of saved.pullEvents()) {
      event.correlateWith(traceId);
      void this.eventBus.publish(event);
    }
    return { status };
  }
}
