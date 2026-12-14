import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { UserId } from "@/core/domain/user/UserId";
import { StationId } from "@/core/domain/station/StationId";
import { Journey } from "@/core/domain/journey/Journey";

export class RememberJourney {
  constructor(private readonly savedJourneysRepository: SavedJourneysRepository) {}

  async execute(userId: UserId, originId: string, destinationId: string): Promise<void> {
    if (originId === destinationId) return;

    const saved = await this.savedJourneysRepository.findByUserId(userId);
    saved.remember(new Journey(new StationId(originId), new StationId(destinationId)));
    await this.savedJourneysRepository.save(saved);
  }
}
