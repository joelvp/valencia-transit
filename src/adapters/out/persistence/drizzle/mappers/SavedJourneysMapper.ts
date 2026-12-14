import { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import { Journey } from "@/core/domain/journey/Journey";
import { FavoriteName } from "@/core/domain/journey/FavoriteName";
import { StationId } from "@/core/domain/station/StationId";
import type { UserId } from "@/core/domain/user/UserId";

type SavedJourneyRow = {
  kind: string;
  originStationId: string;
  destinationStationId: string;
  position: number;
  name: string | null;
  searchCount: number;
  suggested: boolean;
};

type SavedJourneyInsert = SavedJourneyRow & { userId: string };

export const SavedJourneysMapper = {
  toDomain(userId: UserId, rows: SavedJourneyRow[]): SavedJourneys {
    const ofKind = (kind: string): SavedJourneyRow[] =>
      rows.filter((r) => r.kind === kind).sort((a, b) => a.position - b.position);
    const journey = (r: SavedJourneyRow) =>
      new Journey(StationId.parse(r.originStationId), StationId.parse(r.destinationStationId));
    return new SavedJourneys(
      userId,
      ofKind("favorite").map((r) => ({
        journey: journey(r),
        name: r.name === null ? null : new FavoriteName(r.name),
      })),
      ofKind("recent").map((r) => ({
        journey: journey(r),
        searchCount: r.searchCount,
        suggested: r.suggested,
      })),
    );
  },

  toPersistence(saved: SavedJourneys): SavedJourneyInsert[] {
    const base = (kind: string, j: Journey, position: number) => ({
      userId: saved.userId.value,
      kind,
      originStationId: j.originId.value,
      destinationStationId: j.destinationId.value,
      position,
    });
    return [
      ...saved.favorites.map((f, i) => ({
        ...base("favorite", f.journey, i),
        name: f.name?.value ?? null,
        searchCount: 0,
        suggested: false,
      })),
      ...saved.recents.map((r, i) => ({
        ...base("recent", r.journey, i),
        name: null,
        searchCount: r.searchCount,
        suggested: r.suggested,
      })),
    ];
  },
};
