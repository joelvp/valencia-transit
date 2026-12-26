import type { StationId } from "@/core/domain/station/StationId";
import type { LiveArrival } from "@/core/domain/live/LiveArrival";

/** `interactive`: someone is waiting, answer fast. `background`: a retry that can wait longer. */
export type LiveLookupUrgency = "interactive" | "background";

/** Optional real-time data source. GTFS-static stays the source of truth for line/direction; this only supplies fresher minutes-remaining. The implementation dispatches on `stationId.network`; networks without a live source yield `[]`.
 *  Throws `LiveSourceDownError` when the lookup failed and the source is confirmed down. */
export interface LiveDepartureProvider {
  findLiveArrivals(
    stationId: StationId,
    now: Date,
    urgency?: LiveLookupUrgency,
  ): Promise<LiveArrival[]>;
}
