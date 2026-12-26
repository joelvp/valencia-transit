import { FavoriteStations } from "@/core/domain/favorite/FavoriteStations";
import { StationId } from "@/core/domain/station/StationId";
import type { UserId } from "@/core/domain/user/UserId";

type FavoriteStationRow = { userId: string; stationId: string; position: number };

export const FavoriteStationsMapper = {
  toDomain(userId: UserId, rows: FavoriteStationRow[]): FavoriteStations {
    const ordered = [...rows].sort((a, b) => a.position - b.position);
    return new FavoriteStations(
      userId,
      ordered.map((r) => StationId.parse(r.stationId)),
    );
  },

  toPersistence(favorites: FavoriteStations): FavoriteStationRow[] {
    return favorites.stationIds.map((id, position) => ({
      userId: favorites.userId.value,
      stationId: id.value,
      position,
    }));
  },
};
