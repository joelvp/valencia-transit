import { serve } from "bun";
import { createContainer } from "@/adapters/container";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { logger } from "@/config/logger";
import { registerGracefulShutdown } from "@/config/gracefulShutdown";
import { SearchNextDepartures } from "@/core/application/query/SearchNextDepartures";
import { FindStation } from "@/core/application/query/FindStation";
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
import { TelegramBot } from "@/adapters/in/telegram/TelegramBot";
import { LiveRetryScheduler } from "@/adapters/in/telegram/LiveRetryScheduler";
import { LiveRouteProbe } from "@/adapters/out/live-departures/provider-fgv/LiveRouteProbe";
import { restoreLiveHealth } from "@/adapters/out/live-departures/provider-fgv/restoreLiveHealth";
import { StationId } from "@/core/domain/station/StationId";
import { initI18n } from "@/adapters/in/telegram/i18n";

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
const searchNextDepartures = new SearchNextDepartures(
  container.stationRepository,
  container.lineRepository,
  container.scheduleRepository,
  container.tripRepository,
  container.routeRepository,
  container.eventBus,
  container.serviceCalendar,
  liveDepartureProvider,
);
const findStation = new FindStation(container.stationRepository);
const listLines = new ListLines(
  container.lineRepository,
  container.stationRepository,
  container.eventBus,
);
const getLineStations = new GetLineStations(
  container.lineRepository,
  container.stationRepository,
  container.eventBus,
);
const identifyUser = new IdentifyUser(container.userRepository, container.eventBus);
const changeUserLanguage = new ChangeUserLanguage(container.userRepository, container.eventBus);

const favorites = {
  add: new AddFavoriteJourney(
    container.savedJourneysRepository,
    container.stationRepository,
    container.eventBus,
  ),
  remove: new RemoveFavoriteJourney(container.savedJourneysRepository, container.eventBus),
  record: new RecordJourneySearch(container.savedJourneysRepository),
  isFavorite: new IsFavoriteJourney(container.savedJourneysRepository),
  rename: new RenameFavoriteJourney(container.savedJourneysRepository),
  moveUp: new MoveFavoriteJourneyUp(container.savedJourneysRepository),
  list: new ListSavedJourneys(container.savedJourneysRepository, container.stationRepository),
};

const liveRetryScheduler = new LiveRetryScheduler(
  container.publicConfig.liveRetry,
  async (stationId) =>
    liveDepartureProvider !== undefined &&
    (await container.liveStationLinkRepository.findLiveId(new StationId(stationId))) !== null,
);
const stationNameOf = async (stationId: string) =>
  (await container.stationRepository.findById(new StationId(stationId)))?.name.value ?? null;

const botToken = "BOT_TOKEN" in container.secrets ? container.secrets.BOT_TOKEN : undefined;
const bot = new TelegramBot(
  botToken,
  searchNextDepartures,
  findStation,
  listLines,
  getLineStations,
  container.eventBus,
  identifyUser,
  changeUserLanguage,
  container.publicConfig.contactEmail,
  { scheduler: liveRetryScheduler, stationNameOf },
  favorites,
  {
    chatId: "ADMIN_CHAT_ID" in container.secrets ? container.secrets.ADMIN_CHAT_ID : undefined,
    liveRoute: liveDepartureProvider ? container.liveRouter : undefined,
    timezone: container.publicConfig.timezone,
  },
);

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
  { name: "telegram-bot", run: () => bot.stop() },
  { name: "health-server", run: () => healthServer.stop() },
  { name: "container", run: () => container.dispose() },
]);

logger.info("Bot starting");
await bot.start();
