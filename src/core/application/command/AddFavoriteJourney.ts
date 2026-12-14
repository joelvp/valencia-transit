import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import type { EventBus } from "@/core/application/event/EventBus";
import type { UserId } from "@/core/domain/user/UserId";
import { Journey } from "@/core/domain/journey/Journey";

export type AddFavoriteJourneyResult = {
  status: "added" | "already_saved" | "limit_reached" | "station_not_found" | "invalid_journey";
};

export class AddFavoriteJourney {
  constructor(
    private readonly savedJourneysRepository: SavedJourneysRepository,
    private readonly stationDirectory: StationDirectory,
    private readonly eventBus: EventBus,
  ) {}

  async execute(
    userId: UserId,
    originId: string,
    destinationId: string,
    traceId?: string,
  ): Promise<AddFavoriteJourneyResult> {
    const journey = Journey.tryParse(originId, destinationId);
    if (!journey) return { status: "invalid_journey" };

    const [originStation, destinationStation] = await Promise.all([
      this.stationDirectory.findById(journey.originId),
      this.stationDirectory.findById(journey.destinationId),
    ]);
    if (!originStation || !destinationStation) return { status: "station_not_found" };

    const saved = await this.savedJourneysRepository.findByUserId(userId);
    const status = saved.addFavorite(journey);
    if (status !== "added") return { status };

    await this.savedJourneysRepository.save(saved);
    for (const event of saved.pullEvents()) {
      event.correlateWith(traceId);
      void this.eventBus.publish(event);
    }
    return { status };
  }
}
