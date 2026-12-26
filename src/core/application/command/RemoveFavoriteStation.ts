import type { RemoveFavoriteStationOutcome } from "@/core/domain/favorite/FavoriteStations";
import type { FavoriteStationsRepository } from "@/core/domain/favorite/FavoriteStationsRepository";
import type { TransactionManager } from "@/core/domain/shared/TransactionManager";
import { StationId } from "@/core/domain/station/StationId";
import type { UserId } from "@/core/domain/user/UserId";

export type RemoveFavoriteStationResult = { status: RemoveFavoriteStationOutcome };

export class RemoveFavoriteStation {
  constructor(
    private readonly favoriteStationsRepository: FavoriteStationsRepository,
    private readonly transactionManager: TransactionManager,
  ) {}

  async execute(userId: UserId, stationId: string): Promise<RemoveFavoriteStationResult> {
    const id = StationId.tryParse(stationId);
    if (!id) return { status: "not_saved" };

    return this.transactionManager.run(async () => {
      const favorites = await this.favoriteStationsRepository.findForChange(userId);
      const status = favorites.remove(id);
      if (status === "removed") await this.favoriteStationsRepository.save(favorites);
      return { status };
    });
  }
}
