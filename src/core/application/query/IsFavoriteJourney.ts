import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { UserId } from "@/core/domain/user/UserId";
import { Journey } from "@/core/domain/journey/Journey";

export class IsFavoriteJourney {
  constructor(private readonly savedJourneysRepository: SavedJourneysRepository) {}

  async execute(userId: UserId, originId: string, destinationId: string): Promise<boolean> {
    const journey = Journey.tryParse(originId, destinationId);
    if (!journey) return false;

    const saved = await this.savedJourneysRepository.findByUserId(userId);
    return saved.isFavorite(journey);
  }
}
