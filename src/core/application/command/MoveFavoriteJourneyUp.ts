import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { UserId } from "@/core/domain/user/UserId";
import type { TransactionManager } from "@/core/domain/shared/TransactionManager";
import { changeSavedJourneys } from "./changeSavedJourneys";
import { Journey } from "@/core/domain/journey/Journey";

export type MoveFavoriteJourneyUpResult = { status: "moved" | "already_first" | "not_saved" };

export class MoveFavoriteJourneyUp {
  constructor(
    private readonly savedJourneysRepository: SavedJourneysRepository,
    private readonly transactionManager: TransactionManager,
  ) {}

  async execute(
    userId: UserId,
    originId: string,
    destinationId: string,
  ): Promise<MoveFavoriteJourneyUpResult> {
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
        const result = saved.moveUp(journey);
        return { result, changed: result === "moved" };
      },
    );
    return { status };
  }
}
