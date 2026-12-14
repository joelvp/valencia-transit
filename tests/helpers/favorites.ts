import type { Container } from "@/adapters/container";
import type { FavoritesSupport } from "@/adapters/in/telegram/handlers/favoriteHandler";
import { AddFavoriteJourney } from "@/core/application/command/AddFavoriteJourney";
import { RemoveFavoriteJourney } from "@/core/application/command/RemoveFavoriteJourney";
import { RememberJourney } from "@/core/application/command/RememberJourney";
import { ListSavedJourneys } from "@/core/application/query/ListSavedJourneys";

const pending = new Set<Promise<unknown>>();

/** Recents are saved fire-and-forget; wait for them so a TRUNCATE does not deadlock with them. */
export async function settlePendingFavoriteWrites(): Promise<void> {
  await Promise.allSettled([...pending]);
}

export function createFavorites(container: Container): FavoritesSupport {
  const { savedJourneysRepository: saved, stationRepository: stations, eventBus } = container;
  const remember = new RememberJourney(saved);
  const execute = remember.execute.bind(remember);
  remember.execute = (...args) => {
    const write = execute(...args);
    pending.add(write);
    void write.finally(() => pending.delete(write)).catch(() => undefined);
    return write;
  };
  return {
    add: new AddFavoriteJourney(saved, stations, eventBus),
    remove: new RemoveFavoriteJourney(saved, eventBus),
    remember,
    list: new ListSavedJourneys(saved, stations),
  };
}
