import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { EventBus } from "@/core/application/event/EventBus";
import type { UserId } from "@/core/domain/user/UserId";
import type { TransactionManager } from "@/core/domain/shared/TransactionManager";
import { changeSavedJourneys } from "./changeSavedJourneys";
import { Journey } from "@/core/domain/journey/Journey";

export type RemoveFavoriteJourneyResult = { status: "removed" | "not_saved" };

export class RemoveFavoriteJourney {
  constructor(
    private readonly savedJourneysRepository: SavedJourneysRepository,
    private readonly transactionManager: TransactionManager,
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

    const status = await changeSavedJourneys(
      {
        savedJourneysRepository: this.savedJourneysRepository,
        transactionManager: this.transactionManager,
        eventBus: this.eventBus,
      },
      userId,
      traceId,
      (saved) => {
        const result = saved.removeFavorite(journey);
        return { result, changed: result === "removed" };
      },
    );
    return { status };
  }
}
