import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { StationRepository } from "@/core/domain/station/StationRepository";
import type { UserId } from "@/core/domain/user/UserId";
import type { Journey } from "@/core/domain/journey/Journey";
import type { FavoriteName } from "@/core/domain/journey/FavoriteName";
import { StationId } from "@/core/domain/station/StationId";

export type JourneyView = {
  originId: string;
  originName: string;
  destinationId: string;
  destinationName: string;
  name: string | null;
};

export type ListSavedJourneysResult = { favorites: JourneyView[]; recents: JourneyView[] };

export class ListSavedJourneys {
  constructor(
    private readonly savedJourneysRepository: SavedJourneysRepository,
    private readonly stationRepository: StationRepository,
  ) {}

  async execute(userId: UserId): Promise<ListSavedJourneysResult> {
    const saved = await this.savedJourneysRepository.findByUserId(userId);
    const recents = saved.recents.filter((r) => !saved.isFavorite(r.journey));

    const ids = new Set<string>();
    for (const { journey: j } of [...saved.favorites, ...recents]) {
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

    const toViews = (
      entries: readonly { journey: Journey; name?: FavoriteName | null }[],
    ): JourneyView[] =>
      entries.flatMap(({ journey: j, name }) => {
        const originName = names.get(j.originId.value);
        const destinationName = names.get(j.destinationId.value);
        if (!originName || !destinationName) return [];
        return [
          {
            originId: j.originId.value,
            originName,
            destinationId: j.destinationId.value,
            destinationName,
            name: name?.value ?? null,
          },
        ];
      });

    return { favorites: toViews(saved.favorites), recents: toViews(recents) };
  }
}
