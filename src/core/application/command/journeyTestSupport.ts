import { mock } from "bun:test";
import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import type { StationRepository } from "@/core/domain/station/StationRepository";
import { Station } from "@/core/domain/station/Station";
import { StationLocation } from "@/core/domain/station/StationLocation";

export function makeSavedRepo(saved: SavedJourneys): SavedJourneysRepository {
  return {
    findByUserId: mock(() => Promise.resolve(saved)),
    save: mock(() => Promise.resolve()),
  };
}

export function makeStationRepo(known: Record<string, string>): StationRepository {
  const findById = mock((id: { value: string }) => {
    const name = known[id.value];
    return Promise.resolve(
      name ? Station.create(id.value, name, new StationLocation(39.47, -0.37)) : null,
    );
  });
  return { findById } as unknown as StationRepository;
}
