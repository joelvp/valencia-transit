import type { Container } from "@/adapters/container";
import type { FavoritesSupport } from "@/adapters/in/telegram/handlers/favoriteHandler";
import { AddFavoriteJourney } from "@/core/application/command/AddFavoriteJourney";
import { RemoveFavoriteJourney } from "@/core/application/command/RemoveFavoriteJourney";
import { RecordJourneySearch } from "@/core/application/command/RecordJourneySearch";
import { RenameFavoriteJourney } from "@/core/application/command/RenameFavoriteJourney";
import { MoveFavoriteJourneyUp } from "@/core/application/command/MoveFavoriteJourneyUp";
import { IsFavoriteJourney } from "@/core/application/query/IsFavoriteJourney";
import { ListSavedJourneys } from "@/core/application/query/ListSavedJourneys";

export function createFavorites(container: Container): FavoritesSupport {
  const { savedJourneysRepository: saved, stationRepository: stations, eventBus } = container;
  return {
    add: new AddFavoriteJourney(saved, stations, eventBus),
    remove: new RemoveFavoriteJourney(saved, eventBus),
    record: new RecordJourneySearch(saved),
    isFavorite: new IsFavoriteJourney(saved),
    rename: new RenameFavoriteJourney(saved),
    moveUp: new MoveFavoriteJourneyUp(saved),
    list: new ListSavedJourneys(saved, stations),
  };
}
