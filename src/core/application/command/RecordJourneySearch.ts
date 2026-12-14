import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { UserId } from "@/core/domain/user/UserId";
import { Journey } from "@/core/domain/journey/Journey";

export type RecordJourneySearchResult = { isFavorite: boolean; suggestFavorite: boolean };

export class RecordJourneySearch {
  constructor(private readonly savedJourneysRepository: SavedJourneysRepository) {}

  async execute(
    userId: UserId,
    originId: string,
    destinationId: string,
  ): Promise<RecordJourneySearchResult> {
    const journey = Journey.tryParse(originId, destinationId);
    if (!journey) return { isFavorite: false, suggestFavorite: false };

    const saved = await this.savedJourneysRepository.findByUserId(userId);
    const { suggestFavorite } = saved.remember(journey);
    await this.savedJourneysRepository.save(saved);
    return { isFavorite: saved.isFavorite(journey), suggestFavorite };
  }
}
