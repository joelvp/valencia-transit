import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { EventBus } from "@/core/application/event/EventBus";
import type { UserId } from "@/core/domain/user/UserId";
import { StationId } from "@/core/domain/station/StationId";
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
    // Same station can never be saved, so it is simply not a favorite.
    if (originId === destinationId) return { status: "not_saved" };

    const saved = await this.savedJourneysRepository.findByUserId(userId);
    const status = saved.removeFavorite(
      new Journey(new StationId(originId), new StationId(destinationId)),
    );
    if (status !== "removed") return { status };

    await this.savedJourneysRepository.save(saved);
    for (const event of saved.pullEvents()) {
      event.correlateWith(traceId);
      void this.eventBus.publish(event);
    }
    return { status };
  }
}
