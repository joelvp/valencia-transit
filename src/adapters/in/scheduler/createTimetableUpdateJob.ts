import type { Container } from "@/adapters/container";
import { ImportTransitData } from "@/core/application/import/ImportTransitData";
import { SyncLiveStationMapping } from "@/core/application/import/SyncLiveStationMapping";
import { UpdateNetworkTimetable } from "@/core/application/import/UpdateNetworkTimetable";
import { TimetableUpdateJob } from "./TimetableUpdateJob";

/** Wires the automatic timetable update; shared by the bot and `bun run update:gtfs`. */
export function createTimetableUpdateJob(
  container: Container,
  networks = container.publicConfig.timetableUpdates.feeds.map((f) => f.network),
): TimetableUpdateJob {
  const { publicConfig } = container;
  const updates = publicConfig.timetableUpdates;
  const update = new UpdateNetworkTimetable(
    container.timetableSource,
    container.timetableVersionRepository,
    new ImportTransitData(container.timetableStore, container.networkCatalog, container.eventBus),
    container.networkCatalog,
    container.eventBus,
    {
      minRetainedShare: updates.minRetainedSharePercent / 100,
      expiryWarningDays: updates.expiryWarningDays,
    },
  );
  const liveSync = publicConfig.liveDepartures.enabled
    ? {
        network: container.liveStationCatalog.network.value,
        sync: new SyncLiveStationMapping(
          container.stationDirectory,
          container.liveStationCatalog,
          container.liveStationLinkRepository,
          container.transactionManager,
          container.eventBus,
        ),
      }
    : undefined;

  return new TimetableUpdateJob({
    networks,
    update,
    liveSync,
    admin: { notifier: container.adminNotifier, appEnv: container.secrets.APP_ENV },
    schedule: {
      dailyAt: updates.dailyAt,
      timezone: publicConfig.timezone,
      startupDelayMs: updates.startupDelaySeconds * 1000,
    },
  });
}
