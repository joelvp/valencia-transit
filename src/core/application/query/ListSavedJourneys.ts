import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { StationRepository } from "@/core/domain/station/StationRepository";
import type { UserId } from "@/core/domain/user/UserId";
import type { Journey } from "@/core/domain/journey/Journey";
import { StationId } from "@/core/domain/station/StationId";

export type JourneyView = {
  originId: string;
  originName: string;
  destinationId: string;
  destinationName: string;
};

export type ListSavedJourneysResult = { favorites: JourneyView[]; recents: JourneyView[] };

export class ListSavedJourneys {
  constructor(
    private readonly savedJourneysRepository: SavedJourneysRepository,
    private readonly stationRepository: StationRepository,
  ) {}

  async execute(userId: UserId): Promise<ListSavedJourneysResult> {
    const saved = await this.savedJourneysRepository.findByUserId(userId);
    const recents = saved.recents.filter((j) => !saved.isFavorite(j));

    const ids = new Set<string>();
    for (const j of [...saved.favorites, ...recents]) {
      ids.add(j.originId.value);
      ids.add(j.destinationId.value);
    }
    const names = new Map<string, string>();
    await Promise.all(
      [...ids].map(async (id) => {
        const station = await this.stationRepository.findById(new StationId(id));
        if (station) names.set(id, station.name.value);
      }),
    );

    const toViews = (journeys: readonly Journey[]): JourneyView[] =>
      journeys.flatMap((j) => {
        const originName = names.get(j.originId.value);
        const destinationName = names.get(j.destinationId.value);
        if (!originName || !destinationName) return [];
        return [
          {
            originId: j.originId.value,
            originName,
            destinationId: j.destinationId.value,
            destinationName,
          },
        ];
      });

    return { favorites: toViews(saved.favorites), recents: toViews(recents) };
  }
}
