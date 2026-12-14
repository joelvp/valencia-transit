import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { UserId } from "@/core/domain/user/UserId";
import { StationId } from "@/core/domain/station/StationId";
import { Journey } from "@/core/domain/journey/Journey";
import { FavoriteName } from "@/core/domain/journey/FavoriteName";
import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";

export type RenameFavoriteJourneyResult = { status: "renamed" | "not_saved" | "invalid_name" };

export class RenameFavoriteJourney {
  constructor(private readonly savedJourneysRepository: SavedJourneysRepository) {}

  async execute(
    userId: UserId,
    originId: string,
    destinationId: string,
    name: string,
  ): Promise<RenameFavoriteJourneyResult> {
    let favoriteName: FavoriteName;
    try {
      favoriteName = new FavoriteName(name);
    } catch (error) {
      if (error instanceof InvalidArgumentError) return { status: "invalid_name" };
      throw error;
    }
    if (originId === destinationId) return { status: "not_saved" };

    const saved = await this.savedJourneysRepository.findByUserId(userId);
    const status = saved.rename(
      new Journey(new StationId(originId), new StationId(destinationId)),
      favoriteName,
    );
    if (status === "renamed") await this.savedJourneysRepository.save(saved);
    return { status };
  }
}
