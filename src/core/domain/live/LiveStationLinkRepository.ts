import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { StationId } from "@/core/domain/station/StationId";
import type { LiveStationLink } from "./LiveStationLink";

export interface LiveStationLinkRepository {
  /** Replaces only that network's links; other networks are untouched. */
  replaceForNetwork(network: NetworkId, links: LiveStationLink[]): Promise<void>;
  findLiveId(stationId: StationId): Promise<string | null>;
}
