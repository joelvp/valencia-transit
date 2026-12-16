import { InvalidArgumentError } from "@/core/domain/error/InvalidArgumentError";
import type { NetworkId } from "@/core/domain/network/NetworkId";
import type { StationId } from "@/core/domain/station/StationId";

export class LiveStationLink {
  constructor(
    readonly stationId: StationId,
    readonly liveId: string,
  ) {
    if (liveId.trim() === "") throw new InvalidArgumentError("LiveStationLink liveId is empty");
  }

  static assertAllIn(network: NetworkId, links: LiveStationLink[]): void {
    const stray = links.find((l) => !l.stationId.network.equals(network));
    if (stray) {
      throw new InvalidArgumentError(
        `Live link for ${stray.stationId.value} does not belong to network ${network.value}`,
      );
    }
  }
}
