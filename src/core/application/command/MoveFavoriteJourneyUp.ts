import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { UserId } from "@/core/domain/user/UserId";
import { StationId } from "@/core/domain/station/StationId";
import { Journey } from "@/core/domain/journey/Journey";

export type MoveFavoriteJourneyUpResult = { status: "moved" | "already_first" | "not_saved" };

export class MoveFavoriteJourneyUp {
  constructor(private readonly savedJourneysRepository: SavedJourneysRepository) {}

  async execute(
    userId: UserId,
    originId: string,
    destinationId: string,
  ): Promise<MoveFavoriteJourneyUpResult> {
    if (originId === destinationId) return { status: "not_saved" };

    const saved = await this.savedJourneysRepository.findByUserId(userId);
    const status = saved.moveUp(new Journey(new StationId(originId), new StationId(destinationId)));
    if (status === "moved") await this.savedJourneysRepository.save(saved);
    return { status };
  }
}
