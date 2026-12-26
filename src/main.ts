import { serve } from "bun";
import { createContainer } from "@/adapters/container";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { logger } from "@/config/logger";
import { registerGracefulShutdown } from "@/config/gracefulShutdown";
import { GetNextDepartures } from "@/core/application/query/GetNextDepartures";
import { GetStationDepartures } from "@/core/application/query/GetStationDepartures";
import { ResolveStation } from "@/core/application/query/ResolveStation";
import { ListLines } from "@/core/application/query/ListLines";
import { GetLineStations } from "@/core/application/query/GetLineStations";
import { IdentifyUser } from "@/core/application/command/IdentifyUser";
import { ChangeUserLanguage } from "@/core/application/command/ChangeUserLanguage";
import { AddFavoriteJourney } from "@/core/application/command/AddFavoriteJourney";
import { RemoveFavoriteJourney } from "@/core/application/command/RemoveFavoriteJourney";
import { RecordJourneySearch } from "@/core/application/command/RecordJourneySearch";
import { RenameFavoriteJourney } from "@/core/application/command/RenameFavoriteJourney";
import { MoveFavoriteJourneyUp } from "@/core/application/command/MoveFavoriteJourneyUp";
import { IsFavoriteJourney } from "@/core/application/query/IsFavoriteJourney";
import { ListSavedJourneys } from "@/core/application/query/ListSavedJourneys";
import { AddFavoriteStation } from "@/core/application/command/AddFavoriteStation";
import { RemoveFavoriteStation } from "@/core/application/command/RemoveFavoriteStation";
import { IsFavoriteStation } from "@/core/application/query/IsFavoriteStation";
import { ListFavoriteStations } from "@/core/application/query/ListFavoriteStations";
import { TelegramBot } from "@/adapters/in/telegram/TelegramBot";
import { InMemoryConversationStore } from "@/adapters/in/telegram/conversation/InMemoryConversationStore";
import { LiveRetryScheduler } from "@/adapters/in/telegram/LiveRetryScheduler";
import { LiveRouteProbe } from "@/adapters/out/live-departures/provider-fgv/LiveRouteProbe";
import { LiveHealthSummaryJob } from "@/adapters/in/scheduler/LiveHealthSummaryJob";
import { SendLiveHealthSummary } from "@/core/application/event/SendLiveHealthSummary";
import { restoreLiveHealth } from "@/adapters/out/live-departures/provider-fgv/restoreLiveHealth";
import { StationId } from "@/core/domain/station/StationId";
import { initI18n } from "@/adapters/in/telegram/i18n";
import { createTimetableUpdateJob } from "@/adapters/in/scheduler/createTimetableUpdateJob";

const container = createContainer();

logger.info({ env: container.secrets.APP_ENV }, "Starting valencia-transit");
await migrate(container.db, { migrationsFolder: "./drizzle" });
logger.info("Migrations applied");

await initI18n();

const liveDepartureProvider = container.publicConfig.liveDepartures.enabled
  ? container.liveDepartureProvider
  : undefined;
if (liveDepartureProvider) {
  // Not awaited: startup never waits on FGV.
  container.warmUpLiveDepartures().then(
    () => logger.info("Live departures session ready"),
    (err: unknown) =>
      logger.warn({ err }, "Live departures warm-up failed, will retry on first search"),
  );
}
if (liveDepartureProvider) {
  await restoreLiveHealth(
    container.liveHealthMonitor,
    container.systemEventRepository,
    container.liveRouter.routes,
  );
}
const liveRouteProbe = liveDepartureProvider
  ? new LiveRouteProbe(container.liveRouter, container.publicConfig.liveDepartures.probe)
  : undefined;
liveRouteProbe?.start();
const liveHealthSummaryJob = liveDepartureProvider
  ? new LiveHealthSummaryJob({
      summary: new SendLiveHealthSummary(
        container.systemEventRepository,
        container.adminNotifier,
        container.secrets.APP_ENV,
        container.publicConfig.timezone,
      ),
      schedule: {
        dailyAt: container.publicConfig.liveDepartures.alerts.dailySummaryAt,
        timezone: container.publicConfig.timezone,
      },
    })
  : undefined;
liveHealthSummaryJob?.start();
const timetableUpdateJob = container.publicConfig.timetableUpdates.enabled
  ? createTimetableUpdateJob(container)
  : undefined;
timetableUpdateJob?.start();
const getNextDepartures = new GetNextDepartures(
  container.stationDirectory,
  container.lineCatalog,
  container.timetableQuery,
  container.networkCatalog,
  container.eventBus,
  liveDepartureProvider,
);
const getStationDepartures = new GetStationDepartures(
  container.stationDirectory,
  container.lineCatalog,
  container.timetableQuery,
  container.networkCatalog,
  container.eventBus,
  liveDepartureProvider,
);
const resolveStation = new ResolveStation(container.stationDirectory, container.eventBus);
const listLines = new ListLines(
  container.lineCatalog,
  container.stationDirectory,
  container.eventBus,
);
const getLineStations = new GetLineStations(
  container.lineCatalog,
  container.stationDirectory,
  container.eventBus,
);
const identifyUser = new IdentifyUser(
  container.userRepository,
  container.transactionManager,
  container.eventBus,
);
const changeUserLanguage = new ChangeUserLanguage(
  container.userRepository,
  container.transactionManager,
  container.eventBus,
);

const favorites = {
  add: new AddFavoriteJourney(
    container.savedJourneysRepository,
    container.stationDirectory,
    container.transactionManager,
    container.eventBus,
  ),
  remove: new RemoveFavoriteJourney(
    container.savedJourneysRepository,
    container.transactionManager,
    container.eventBus,
  ),
  record: new RecordJourneySearch(container.savedJourneysRepository, container.transactionManager),
  isFavorite: new IsFavoriteJourney(container.savedJourneysRepository),
  rename: new RenameFavoriteJourney(
    container.savedJourneysRepository,
    container.transactionManager,
  ),
  moveUp: new MoveFavoriteJourneyUp(
    container.savedJourneysRepository,
    container.transactionManager,
  ),
  list: new ListSavedJourneys(container.savedJourneysRepository, container.stationDirectory),
  stations: {
    add: new AddFavoriteStation(
      container.favoriteStationsRepository,
      container.stationDirectory,
      container.transactionManager,
    ),
    remove: new RemoveFavoriteStation(
      container.favoriteStationsRepository,
      container.transactionManager,
    ),
    isFavorite: new IsFavoriteStation(container.favoriteStationsRepository),
    list: new ListFavoriteStations(
      container.favoriteStationsRepository,
      container.stationDirectory,
    ),
  },
};

const liveRetryScheduler = new LiveRetryScheduler(
  container.publicConfig.liveRetry,
  async (stationId) =>
    liveDepartureProvider !== undefined &&
    (await container.liveStationLinkRepository.findLiveId(StationId.parse(stationId))) !== null,
);

const botToken = "BOT_TOKEN" in container.secrets ? container.secrets.BOT_TOKEN : undefined;
const bot = new TelegramBot({
  token: botToken,
  useCases: {
    resolveStation,
    getNextDepartures,
    getStationDepartures,
    listLines,
    getLineStations,
    identifyUser,
    changeUserLanguage,
  },
  support: { refresh: { scheduler: liveRetryScheduler }, favorites },
  conversations: new InMemoryConversationStore(
    container.publicConfig.telegram.conversationTtlMinutes * 60_000,
  ),
  eventBus: container.eventBus,
  contactEmail: container.publicConfig.contactEmail,
  admin: {
    chatId: "ADMIN_CHAT_ID" in container.secrets ? container.secrets.ADMIN_CHAT_ID : undefined,
    liveRoute: liveDepartureProvider ? container.liveRouter : undefined,
    timezone: container.publicConfig.timezone,
  },
});

const port = process.env["PORT"] ? parseInt(process.env["PORT"]) : 3000;
const healthServer = serve({
  port,
  fetch(req) {
    const { pathname } = new URL(req.url);
    // Healthy only while polling Telegram: a bad token or a 409 from a second poller fails it.
    if (pathname === "/health") {
      return bot.isPolling()
        ? new Response("OK", { status: 200 })
        : new Response("Not polling Telegram", { status: 503 });
    }
    return new Response("Not Found", { status: 404 });
  },
});
logger.info({ port }, "Health check server listening");

registerGracefulShutdown([
  { name: "live-route-probe", run: () => liveRouteProbe?.stop() },
  { name: "live-health-summary-job", run: () => liveHealthSummaryJob?.stop() },
  { name: "timetable-update-job", run: () => timetableUpdateJob?.stop() },
  { name: "telegram-bot", run: () => bot.stop() },
  { name: "health-server", run: () => healthServer.stop() },
  { name: "container", run: () => container.dispose() },
]);

logger.info("Bot starting");
await bot.start();
