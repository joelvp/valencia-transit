import type { UserId } from "@/core/domain/user/UserId.ts";
import type { DomainEvent } from "@/core/domain/shared/DomainEvent.ts";
import type { Journey } from "./Journey.ts";
import { FavoriteJourneyAdded } from "./FavoriteJourneyAdded.ts";
import { FavoriteJourneyRemoved } from "./FavoriteJourneyRemoved.ts";

export type AddFavoriteOutcome = "added" | "already_saved" | "limit_reached";
export type RemoveFavoriteOutcome = "removed" | "not_saved";

export class SavedJourneys {
  static readonly MAX_FAVORITES = 6;
  static readonly MAX_RECENTS = 5;

  private events: DomainEvent[] = [];

  constructor(
    readonly userId: UserId,
    private _favorites: readonly Journey[] = [],
    private _recents: readonly Journey[] = [],
  ) {}

  static empty(userId: UserId): SavedJourneys {
    return new SavedJourneys(userId);
  }

  get favorites(): readonly Journey[] {
    return this._favorites;
  }

  get recents(): readonly Journey[] {
    return this._recents;
  }

  isFavorite(journey: Journey): boolean {
    return this._favorites.some((j) => j.equals(journey));
  }

  addFavorite(journey: Journey): AddFavoriteOutcome {
    if (this.isFavorite(journey)) return "already_saved";
    if (this._favorites.length >= SavedJourneys.MAX_FAVORITES) return "limit_reached";
    this._favorites = [...this._favorites, journey];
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
    this._favorites = this._favorites.filter((j) => !j.equals(journey));
    this.events.push(
      new FavoriteJourneyRemoved(
        this.userId.value,
        journey.originId.value,
        journey.destinationId.value,
      ),
    );
    return "removed";
  }

  remember(journey: Journey): void {
    const others = this._recents.filter((j) => !j.equals(journey));
    this._recents = [journey, ...others].slice(0, SavedJourneys.MAX_RECENTS);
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
