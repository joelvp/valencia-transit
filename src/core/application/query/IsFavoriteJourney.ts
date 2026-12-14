import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { UserId } from "@/core/domain/user/UserId";
import { StationId } from "@/core/domain/station/StationId";
import { Journey } from "@/core/domain/journey/Journey";

export class IsFavoriteJourney {
  constructor(private readonly savedJourneysRepository: SavedJourneysRepository) {}

  async execute(userId: UserId, originId: string, destinationId: string): Promise<boolean> {
    if (originId === destinationId) return false;

    const saved = await this.savedJourneysRepository.findByUserId(userId);
    return saved.isFavorite(new Journey(new StationId(originId), new StationId(destinationId)));
  }
}
