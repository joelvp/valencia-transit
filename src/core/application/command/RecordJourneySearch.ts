import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { UserId } from "@/core/domain/user/UserId";
import { StationId } from "@/core/domain/station/StationId";
import { Journey } from "@/core/domain/journey/Journey";

export type RecordJourneySearchResult = { isFavorite: boolean; suggestFavorite: boolean };

export class RecordJourneySearch {
  constructor(private readonly savedJourneysRepository: SavedJourneysRepository) {}

  async execute(
    userId: UserId,
    originId: string,
    destinationId: string,
  ): Promise<RecordJourneySearchResult> {
    if (originId === destinationId) return { isFavorite: false, suggestFavorite: false };

    const saved = await this.savedJourneysRepository.findByUserId(userId);
    const journey = new Journey(new StationId(originId), new StationId(destinationId));
    const { suggestFavorite } = saved.remember(journey);
    await this.savedJourneysRepository.save(saved);
    return { isFavorite: saved.isFavorite(journey), suggestFavorite };
  }
}
