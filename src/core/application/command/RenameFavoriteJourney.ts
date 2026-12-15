import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { UserId } from "@/core/domain/user/UserId";
import type { TransactionManager } from "@/core/domain/shared/TransactionManager";
import { changeSavedJourneys } from "./changeSavedJourneys";
import { Journey } from "@/core/domain/journey/Journey";
import { FavoriteName } from "@/core/domain/journey/FavoriteName";
import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";

export type RenameFavoriteJourneyResult = { status: "renamed" | "not_saved" | "invalid_name" };

export class RenameFavoriteJourney {
  constructor(
    private readonly savedJourneysRepository: SavedJourneysRepository,
    private readonly transactionManager: TransactionManager,
  ) {}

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
    const journey = Journey.tryParse(originId, destinationId);
    if (!journey) return { status: "not_saved" };

    const status = await changeSavedJourneys(
      {
        savedJourneysRepository: this.savedJourneysRepository,
        transactionManager: this.transactionManager,
      },
      userId,
      undefined,
      (saved) => {
        const result = saved.rename(journey, favoriteName);
        return { result, changed: result === "renamed" };
      },
    );
    return { status };
  }
}
