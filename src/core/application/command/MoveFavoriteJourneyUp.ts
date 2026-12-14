import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { UserId } from "@/core/domain/user/UserId";
import { Journey } from "@/core/domain/journey/Journey";

export type MoveFavoriteJourneyUpResult = { status: "moved" | "already_first" | "not_saved" };

export class MoveFavoriteJourneyUp {
  constructor(private readonly savedJourneysRepository: SavedJourneysRepository) {}

  async execute(
    userId: UserId,
    originId: string,
    destinationId: string,
  ): Promise<MoveFavoriteJourneyUpResult> {
    const journey = Journey.tryParse(originId, destinationId);
    if (!journey) return { status: "not_saved" };

    const saved = await this.savedJourneysRepository.findByUserId(userId);
    const status = saved.moveUp(journey);
    if (status === "moved") await this.savedJourneysRepository.save(saved);
    return { status };
  }
}
