import type { StationId } from "@/core/domain/station/StationId";
import type { UserId } from "@/core/domain/user/UserId";

export type AddFavoriteStationOutcome = "added" | "already_saved" | "limit_reached";
export type RemoveFavoriteStationOutcome = "removed" | "not_saved";

/** The stations a user keeps at hand, in the order they were saved. */
export class FavoriteStations {
  static readonly MAX_STATIONS = 6;

  constructor(
    readonly userId: UserId,
    private _stationIds: readonly StationId[] = [],
  ) {}

  get stationIds(): readonly StationId[] {
    return this._stationIds;
  }

  has(stationId: StationId): boolean {
    return this._stationIds.some((id) => id.equals(stationId));
  }

  add(stationId: StationId): AddFavoriteStationOutcome {
    if (this.has(stationId)) return "already_saved";
    if (this._stationIds.length >= FavoriteStations.MAX_STATIONS) return "limit_reached";
    this._stationIds = [...this._stationIds, stationId];
    return "added";
  }

  remove(stationId: StationId): RemoveFavoriteStationOutcome {
    if (!this.has(stationId)) return "not_saved";
    this._stationIds = this._stationIds.filter((id) => !id.equals(stationId));
    return "removed";
  }
}
