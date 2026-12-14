import type { UserId } from "@/core/domain/user/UserId.ts";
import type { DomainEvent } from "@/core/domain/shared/DomainEvent.ts";
import type { Journey } from "./Journey.ts";
import type { FavoriteJourney } from "./FavoriteJourney.ts";
import type { FavoriteName } from "./FavoriteName.ts";
import type { RecentJourney } from "./RecentJourney.ts";
import { FavoriteJourneyAdded } from "./FavoriteJourneyAdded.ts";
import { FavoriteJourneyRemoved } from "./FavoriteJourneyRemoved.ts";

export type AddFavoriteOutcome = "added" | "already_saved" | "limit_reached";
export type RemoveFavoriteOutcome = "removed" | "not_saved";

export type RenameFavoriteOutcome = "renamed" | "not_saved";
export type MoveFavoriteUpOutcome = "moved" | "already_first" | "not_saved";
export type RememberOutcome = { suggestFavorite: boolean };

export class SavedJourneys {
  static readonly SUGGEST_AFTER_SEARCHES = 3;
  static readonly MAX_FAVORITES = 6;
  static readonly MAX_RECENTS = 5;

  private events: DomainEvent[] = [];

  constructor(
    readonly userId: UserId,
    private _favorites: readonly FavoriteJourney[] = [],
    private _recents: readonly RecentJourney[] = [],
  ) {}

  static empty(userId: UserId): SavedJourneys {
    return new SavedJourneys(userId);
  }

  get favorites(): readonly FavoriteJourney[] {
    return this._favorites;
  }

  get recents(): readonly RecentJourney[] {
    return this._recents;
  }

  isFavorite(journey: Journey): boolean {
    return this._favorites.some((f) => f.journey.equals(journey));
  }

  addFavorite(journey: Journey): AddFavoriteOutcome {
    if (this.isFavorite(journey)) return "already_saved";
    if (this._favorites.length >= SavedJourneys.MAX_FAVORITES) return "limit_reached";
    this._favorites = [...this._favorites, { journey, name: null }];
    this.events.push(
      new FavoriteJourneyAdded(
        this.userId.value,
        journey.originId.value,
        journey.destinationId.value,
      ),
    );
    return "added";
  }

  removeFavorite(journey: Journey): RemoveFavoriteOutcome {
    if (!this.isFavorite(journey)) return "not_saved";
    this._favorites = this._favorites.filter((f) => !f.journey.equals(journey));
    this.events.push(
      new FavoriteJourneyRemoved(
        this.userId.value,
        journey.originId.value,
        journey.destinationId.value,
      ),
    );
    return "removed";
  }

  rename(journey: Journey, name: FavoriteName): RenameFavoriteOutcome {
    if (!this.isFavorite(journey)) return "not_saved";
    this._favorites = this._favorites.map((f) => (f.journey.equals(journey) ? { ...f, name } : f));
    return "renamed";
  }

  moveUp(journey: Journey): MoveFavoriteUpOutcome {
    const index = this._favorites.findIndex((f) => f.journey.equals(journey));
    if (index < 0) return "not_saved";
    if (index === 0) return "already_first";
    const reordered = [...this._favorites];
    [reordered[index - 1], reordered[index]] = [reordered[index]!, reordered[index - 1]!];
    this._favorites = reordered;
    return "moved";
  }

  remember(journey: Journey): RememberOutcome {
    const previous = this._recents.find((r) => r.journey.equals(journey));
    const searchCount = (previous?.searchCount ?? 0) + 1;
    const suggestFavorite =
      searchCount >= SavedJourneys.SUGGEST_AFTER_SEARCHES &&
      !this.isFavorite(journey) &&
      !previous?.suggested;
    const entry: RecentJourney = {
      journey,
      searchCount,
      suggested: (previous?.suggested ?? false) || suggestFavorite,
    };
    const others = this._recents.filter((r) => !r.journey.equals(journey));
    this._recents = [entry, ...others].slice(0, SavedJourneys.MAX_RECENTS);
    return { suggestFavorite };
  }

  pullEvents(): DomainEvent[] {
    const pulled = this.events;
    this.events = [];
    return pulled;
  }

  equals(other: SavedJourneys): boolean {
    return this.userId.equals(other.userId);
  }
}
