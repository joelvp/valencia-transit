import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { UserId } from "@/core/domain/user/UserId";
import type { TransactionManager } from "@/core/domain/shared/TransactionManager";
import { changeSavedJourneys } from "./changeSavedJourneys";
import { Journey } from "@/core/domain/journey/Journey";

export type RecordJourneySearchResult = { isFavorite: boolean; suggestFavorite: boolean };

export class RecordJourneySearch {
  constructor(
    private readonly savedJourneysRepository: SavedJourneysRepository,
    private readonly transactionManager: TransactionManager,
  ) {}

  async execute(
    userId: UserId,
    originId: string,
    destinationId: string,
  ): Promise<RecordJourneySearchResult> {
    const journey = Journey.tryParse(originId, destinationId);
    if (!journey) return { isFavorite: false, suggestFavorite: false };

    return changeSavedJourneys(
      {
        savedJourneysRepository: this.savedJourneysRepository,
        transactionManager: this.transactionManager,
      },
      userId,
      undefined,
      (saved) => {
        const { suggestFavorite } = saved.remember(journey);
        return {
          result: { isFavorite: saved.isFavorite(journey), suggestFavorite },
          changed: true,
        };
      },
    );
  }
}
