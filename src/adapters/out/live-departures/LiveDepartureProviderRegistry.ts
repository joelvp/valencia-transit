import type {
  LiveDepartureProvider,
  LiveLookupUrgency,
} from "@/core/domain/live/LiveDepartureProvider";
import type { LiveArrival } from "@/core/domain/live/LiveArrival";
import type { StationId } from "@/core/domain/station/StationId";

/** Routes a lookup to the provider registered for the station's network; none registered yields []. */
export class LiveDepartureProviderRegistry implements LiveDepartureProvider {
  constructor(private readonly providers: ReadonlyMap<string, LiveDepartureProvider>) {}

  async findLiveArrivals(
    stationId: StationId,
    now: Date,
    urgency?: LiveLookupUrgency,
  ): Promise<LiveArrival[]> {
    const provider = this.providers.get(stationId.network.value);
    return provider ? provider.findLiveArrivals(stationId, now, urgency) : [];
  }
}
