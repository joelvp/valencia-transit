import type { EventBus } from "@/core/application/event/EventBus";
import { TransitDataImported } from "@/core/application/event/TransitDataImported";
import type { NetworkCatalog } from "@/core/domain/network/NetworkCatalog";
import { DeriveStationTransportTypes } from "@/core/domain/station/DeriveStationTransportTypes";
import { BuildLines } from "@/core/domain/timetable/BuildLines";
import { DeduplicateTrips } from "@/core/domain/timetable/DeduplicateTrips";
import type { NetworkTimetable } from "@/core/domain/timetable/NetworkTimetable";
import type { TimetableStore } from "@/core/domain/timetable/TimetableStore";
import { createLogger } from "@/config/logger";

const log = createLogger("ImportTransitData");

export interface ImportSummary {
  network: string;
  stationsImported: number;
  routesImported: number;
  linesImported: number;
  schedulesImported: number;
  tripsImported: number;
}

export type ImportTransitDataResult =
  | { type: "imported"; summary: ImportSummary }
  | { type: "unknown_network"; network: string };

export class ImportTransitData {
  constructor(
    private readonly timetableStore: TimetableStore,
    private readonly networkCatalog: NetworkCatalog,
    private readonly eventBus: EventBus,
  ) {}

  async execute(timetable: NetworkTimetable): Promise<ImportTransitDataResult> {
    const network = timetable.network.value;
    if (!this.networkCatalog.find(timetable.network)) return { type: "unknown_network", network };
    log.info({ network }, "Starting import");

    const trips = DeduplicateTrips.removeTruncatedCopies(timetable.trips);
    const duplicatesRemoved = timetable.trips.length - trips.length;
    if (duplicatesRemoved > 0) {
      log.info({ duplicatesRemoved }, "Dropped truncated duplicate trips");
    }

    const lines = BuildLines.fromRoutesAndTrips(
      timetable.routes,
      trips,
      timetable.linePresentation,
    );
    const stations = DeriveStationTransportTypes.apply(timetable.stations, lines);

    await this.timetableStore.replace({ ...timetable, stations, trips }, lines);

    // Published after the store committed, so subscribers never see a rolled-back import.
    await this.eventBus.publish(
      new TransitDataImported(
        network,
        stations.length,
        lines.length,
        timetable.schedules.length,
        trips.length,
      ),
    );

    return {
      type: "imported",
      summary: {
        network,
        stationsImported: stations.length,
        routesImported: timetable.routes.length,
        linesImported: lines.length,
        schedulesImported: timetable.schedules.length,
        tripsImported: trips.length,
      },
    };
  }
}
