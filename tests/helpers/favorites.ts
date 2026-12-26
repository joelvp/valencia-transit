import type { Container } from "@/adapters/container";
import type { FavoritesSupport } from "@/adapters/in/telegram/handlers/favoriteHandler";
import { AddFavoriteJourney } from "@/core/application/command/AddFavoriteJourney";
import { RemoveFavoriteJourney } from "@/core/application/command/RemoveFavoriteJourney";
import { RecordJourneySearch } from "@/core/application/command/RecordJourneySearch";
import { RenameFavoriteJourney } from "@/core/application/command/RenameFavoriteJourney";
import { MoveFavoriteJourneyUp } from "@/core/application/command/MoveFavoriteJourneyUp";
import { IsFavoriteJourney } from "@/core/application/query/IsFavoriteJourney";
import { ListSavedJourneys } from "@/core/application/query/ListSavedJourneys";
import { AddFavoriteStation } from "@/core/application/command/AddFavoriteStation";
import { RemoveFavoriteStation } from "@/core/application/command/RemoveFavoriteStation";
import { IsFavoriteStation } from "@/core/application/query/IsFavoriteStation";
import { ListFavoriteStations } from "@/core/application/query/ListFavoriteStations";

export function createFavorites(container: Container): FavoritesSupport {
  const {
    savedJourneysRepository: saved,
    favoriteStationsRepository: savedStations,
    stationDirectory: stations,
    eventBus,
    transactionManager: tx,
  } = container;
  return {
    add: new AddFavoriteJourney(saved, stations, tx, eventBus),
    remove: new RemoveFavoriteJourney(saved, tx, eventBus),
    record: new RecordJourneySearch(saved, tx),
    isFavorite: new IsFavoriteJourney(saved),
    rename: new RenameFavoriteJourney(saved, tx),
    moveUp: new MoveFavoriteJourneyUp(saved, tx),
    list: new ListSavedJourneys(saved, stations),
    stations: {
      add: new AddFavoriteStation(savedStations, stations, tx),
      remove: new RemoveFavoriteStation(savedStations, tx),
      isFavorite: new IsFavoriteStation(savedStations),
      list: new ListFavoriteStations(savedStations, stations),
    },
  };
}
