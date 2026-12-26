import { mock } from "bun:test";
import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { FavoriteStations } from "@/core/domain/favorite/FavoriteStations";
import type { FavoriteStationsRepository } from "@/core/domain/favorite/FavoriteStationsRepository";
import type { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import type { TransactionManager } from "@/core/domain/shared/TransactionManager";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import { Station } from "@/core/domain/station/Station";
import { StationLocation } from "@/core/domain/station/StationLocation";

export function makeSavedRepo(saved: SavedJourneys): SavedJourneysRepository {
  return {
    findByUserId: mock(() => Promise.resolve(saved)),
    findForChange: mock(() => Promise.resolve(saved)),
    save: mock(() => Promise.resolve()),
  };
}

export function makeStationRepo(known: Record<string, string>): StationDirectory {
  const findById = mock((id: { value: string; code: string }) => {
    const name = known[id.code];
    return Promise.resolve(
      name ? Station.create(id.value, name, new StationLocation(39.47, -0.37)) : null,
    );
  });
  return { findById } as unknown as StationDirectory;
}

/** Runs the work inline; `committed` flips to true once `run` has resolved. */
export function makeTransactionManager(): TransactionManager & { committed: boolean } {
  const tx = {
    committed: false,
    run: async <T>(work: () => Promise<T>): Promise<T> => {
      const result = await work();
      tx.committed = true;
      return result;
    },
  };
  return tx;
}

export function makeFavoriteStationsRepo(favorites: FavoriteStations): FavoriteStationsRepository {
  return {
    findByUserId: mock(() => Promise.resolve(favorites)),
    findForChange: mock(() => Promise.resolve(favorites)),
    save: mock(() => Promise.resolve()),
  };
}
