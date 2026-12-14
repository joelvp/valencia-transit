import { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import { Journey } from "@/core/domain/journey/Journey";
import { StationId } from "@/core/domain/station/StationId";
import type { UserId } from "@/core/domain/user/UserId";

type SavedJourneyKind = "favorite" | "recent";

type SavedJourneyRow = {
  kind: string;
  originStationId: string;
  destinationStationId: string;
  position: number;
};

type SavedJourneyInsert = SavedJourneyRow & { userId: string };

export const SavedJourneysMapper = {
  toDomain(userId: UserId, rows: SavedJourneyRow[]): SavedJourneys {
    const ofKind = (kind: SavedJourneyKind): Journey[] =>
      rows
        .filter((r) => r.kind === kind)
        .sort((a, b) => a.position - b.position)
        .map((r) => new Journey(new StationId(r.originStationId), new StationId(r.destinationStationId)));
    return new SavedJourneys(userId, ofKind("favorite"), ofKind("recent"));
  },

  toPersistence(saved: SavedJourneys): SavedJourneyInsert[] {
    const rowsOf = (kind: SavedJourneyKind, journeys: readonly Journey[]): SavedJourneyInsert[] =>
      journeys.map((j, position) => ({
        userId: saved.userId.value,
        kind,
        originStationId: j.originId.value,
        destinationStationId: j.destinationId.value,
        position,
      }));
    return [...rowsOf("favorite", saved.favorites), ...rowsOf("recent", saved.recents)];
  },
};
