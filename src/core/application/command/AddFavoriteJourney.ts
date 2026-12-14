import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { StationRepository } from "@/core/domain/station/StationRepository";
import type { EventBus } from "@/core/application/event/EventBus";
import type { UserId } from "@/core/domain/user/UserId";
import { StationId } from "@/core/domain/station/StationId";
import { Journey } from "@/core/domain/journey/Journey";

export type AddFavoriteJourneyResult = {
  status: "added" | "already_saved" | "limit_reached" | "station_not_found" | "invalid_journey";
};

export class AddFavoriteJourney {
  constructor(
    private readonly savedJourneysRepository: SavedJourneysRepository,
    private readonly stationRepository: StationRepository,
    private readonly eventBus: EventBus,
  ) {}

  async execute(
    userId: UserId,
    originId: string,
    destinationId: string,
    traceId?: string,
  ): Promise<AddFavoriteJourneyResult> {
    if (originId === destinationId) return { status: "invalid_journey" };

    const origin = new StationId(originId);
    const destination = new StationId(destinationId);
    const [originStation, destinationStation] = await Promise.all([
      this.stationRepository.findById(origin),
      this.stationRepository.findById(destination),
    ]);
    if (!originStation || !destinationStation) return { status: "station_not_found" };

    const saved = await this.savedJourneysRepository.findByUserId(userId);
    const status = saved.addFavorite(new Journey(origin, destination));
    if (status !== "added") return { status };

    await this.savedJourneysRepository.save(saved);
    for (const event of saved.pullEvents()) {
      event.correlateWith(traceId);
      void this.eventBus.publish(event);
    }
    return { status };
  }
}
