import type { FavoriteStationsRepository } from "@/core/domain/favorite/FavoriteStationsRepository";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import type { UserId } from "@/core/domain/user/UserId";
import { toStationView, type StationView } from "./StationView";

/** The user's favourite stations, in saved order. Stations no longer in the timetable are skipped. */
export class ListFavoriteStations {
  constructor(
    private readonly favoriteStationsRepository: FavoriteStationsRepository,
    private readonly stationDirectory: StationDirectory,
  ) {}

  async execute(userId: UserId): Promise<StationView[]> {
    const { stationIds } = await this.favoriteStationsRepository.findByUserId(userId);
    const stations = await Promise.all(stationIds.map((id) => this.stationDirectory.findById(id)));
    return stations.flatMap((station) => (station ? [toStationView(station)] : []));
  }
}
