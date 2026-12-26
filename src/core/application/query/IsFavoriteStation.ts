import type { FavoriteStationsRepository } from "@/core/domain/favorite/FavoriteStationsRepository";
import { StationId } from "@/core/domain/station/StationId";
import type { UserId } from "@/core/domain/user/UserId";

export class IsFavoriteStation {
  constructor(private readonly favoriteStationsRepository: FavoriteStationsRepository) {}

  async execute(userId: UserId, stationId: string): Promise<boolean> {
    const id = StationId.tryParse(stationId);
    if (!id) return false;
    return (await this.favoriteStationsRepository.findByUserId(userId)).has(id);
  }
}
