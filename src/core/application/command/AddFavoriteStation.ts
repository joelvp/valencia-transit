import type { AddFavoriteStationOutcome } from "@/core/domain/favorite/FavoriteStations";
import type { FavoriteStationsRepository } from "@/core/domain/favorite/FavoriteStationsRepository";
import type { TransactionManager } from "@/core/domain/shared/TransactionManager";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import { StationId } from "@/core/domain/station/StationId";
import type { UserId } from "@/core/domain/user/UserId";

export type AddFavoriteStationResult = { status: AddFavoriteStationOutcome | "station_not_found" };

export class AddFavoriteStation {
  constructor(
    private readonly favoriteStationsRepository: FavoriteStationsRepository,
    private readonly stationDirectory: StationDirectory,
    private readonly transactionManager: TransactionManager,
  ) {}

  async execute(userId: UserId, stationId: string): Promise<AddFavoriteStationResult> {
    const id = StationId.tryParse(stationId);
    if (!id || !(await this.stationDirectory.findById(id))) return { status: "station_not_found" };

    return this.transactionManager.run(async () => {
      const favorites = await this.favoriteStationsRepository.findForChange(userId);
      const status = favorites.add(id);
      if (status === "added") await this.favoriteStationsRepository.save(favorites);
      return { status };
    });
  }
}
