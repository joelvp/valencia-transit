import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import type { LiveStationCatalog } from "@/core/domain/live/LiveStationCatalog";
import type { LiveStationLinkRepository } from "@/core/domain/live/LiveStationLinkRepository";
import type { TransactionManager } from "@/core/domain/shared/TransactionManager";
import { LiveStationLink } from "@/core/domain/live/LiveStationLink";
import { MatchLiveStations } from "@/core/domain/live/MatchLiveStations";
import { LiveStationMappingReport } from "@/core/domain/live/LiveStationMappingReport";
import type { EventBus } from "@/core/application/event/EventBus";
import { LiveStationsSynced } from "@/core/application/event/LiveStationsSynced";
import { NoLiveStationsMatchedError } from "@/core/domain/error/NoLiveStationsMatchedError";

export class SyncLiveStationMapping {
  constructor(
    private readonly stationDirectory: StationDirectory,
    private readonly liveStationCatalog: LiveStationCatalog,
    private readonly liveStationLinkRepository: LiveStationLinkRepository,
    private readonly transactionManager: TransactionManager,
    private readonly eventBus: EventBus,
  ) {}

  async execute(): Promise<LiveStationMappingReport> {
    const stations = await this.stationDirectory.findByNetwork(this.liveStationCatalog.network);
    // Network call stays outside the transaction so it never holds a DB connection open.
    const liveStations = await this.liveStationCatalog.fetchAll();

    const { links, unmatchedLiveStations } = MatchLiveStations.match(stations, liveStations);
    if (links.length === 0) {
      throw new NoLiveStationsMatchedError(liveStations.length, stations.length);
    }

    const network = this.liveStationCatalog.network;
    LiveStationLink.assertAllIn(network, links);
    await this.transactionManager.run(() =>
      this.liveStationLinkRepository.replaceForNetwork(network, links),
    );

    const report = new LiveStationMappingReport(
      links.map((l) => l.stationId),
      unmatchedLiveStations,
    ).withCoverageOf(stations);

    await this.eventBus.publish(
      new LiveStationsSynced(
        report.mappedCount,
        report.unmatchedLiveStations.length,
        report.unmatchedStations.length,
      ),
    );
    return report;
  }
}
