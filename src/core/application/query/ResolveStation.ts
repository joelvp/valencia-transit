import type { UsageContext } from "@/core/application/analytics/UsageContext";
import type { SearchMode } from "@/core/application/analytics/SearchMode";
import { StationDisambiguationShown } from "@/core/application/analytics/StationDisambiguationShown";
import { DepartureSearchFailed } from "@/core/application/analytics/DepartureSearchFailed";
import type { EventBus } from "@/core/application/event/EventBus";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import { toStationView, type StationView } from "./StationView";

export type ResolveStationResult =
  | { type: "found"; station: StationView }
  | { type: "ambiguous"; candidates: StationView[] }
  | { type: "not_found" };

export type ResolveStationOptions = UsageContext & {
  /** When given, ambiguous and not-found outcomes are tracked as part of a departure search. */
  role?: "origin" | "destination";
  mode?: SearchMode;
  /** Id of the already-resolved origin, kept in the failure event of a destination lookup. */
  otherStationId?: string;
};

const MAX_CANDIDATES = 5;

export class ResolveStation {
  constructor(
    private readonly stationDirectory: StationDirectory,
    private readonly eventBus: EventBus,
  ) {}

  async execute(name: string, options?: ResolveStationOptions): Promise<ResolveStationResult> {
    const result = await this.resolve(name);
    if (options?.role) {
      const { role, mode = "command", otherStationId, ...context } = options;
      if (result.type === "ambiguous") {
        void this.eventBus.publish(
          new StationDisambiguationShown(role, result.candidates.length, mode, context),
        );
      } else if (result.type === "not_found") {
        const [originId, destinationId] =
          role === "destination" ? [otherStationId, undefined] : [undefined, undefined];
        void this.eventBus.publish(
          new DepartureSearchFailed("station_not_found", mode, context, originId, destinationId),
        );
      }
    }
    return result;
  }

  private async resolve(name: string): Promise<ResolveStationResult> {
    const exact = await this.stationDirectory.findByName(name);
    if (exact.length === 1) return { type: "found", station: toStationView(exact[0]!) };
    if (exact.length > 1) {
      return { type: "ambiguous", candidates: exact.slice(0, MAX_CANDIDATES).map(toStationView) };
    }

    const results = await this.stationDirectory.searchByName(name);
    if (results.length === 1) return { type: "found", station: toStationView(results[0]!) };
    if (results.length > 1) {
      return { type: "ambiguous", candidates: results.slice(0, MAX_CANDIDATES).map(toStationView) };
    }
    return { type: "not_found" };
  }
}
