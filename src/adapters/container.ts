import { loadSecrets } from "@/config/env";
import type { Secrets } from "@/config/env";
import { loadPublicConfig } from "@/config/environments";
import type { PublicConfig } from "@/config/environments";
import { createSqlConnection } from "@/config/database";
import { logger } from "@/config/logger";
import type { LiveRoute } from "@/config/environments";
import { ServiceCalendar } from "@/core/domain/shared/ServiceCalendar";
import { createDatabase } from "@/adapters/out/persistence/drizzle/db";
import type { AppDatabase } from "@/adapters/out/persistence/drizzle/db";
import { TransactionManagerDrizzle } from "@/adapters/out/persistence/drizzle/TransactionManagerDrizzle";
import { StationRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/StationRepositoryDrizzle";
import { LineRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/LineRepositoryDrizzle";
import { RouteRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/RouteRepositoryDrizzle";
import { ScheduleRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/ScheduleRepositoryDrizzle";
import { TripRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/TripRepositoryDrizzle";
import { SystemEventRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/SystemEventRepositoryDrizzle";
import { AnalyticsEventRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/AnalyticsEventRepositoryDrizzle";
import { UserRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/UserRepositoryDrizzle";
import { SavedJourneysRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/SavedJourneysRepositoryDrizzle";
import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { SystemEventRepository } from "@/core/application/event/SystemEventRepository";
import { PersistSystemEventsSubscriber } from "@/core/application/event/PersistSystemEventsSubscriber";
import { PersistAnalyticsEventsSubscriber } from "@/core/application/analytics/PersistAnalyticsEventsSubscriber";
import { InMemoryEventBus } from "@/adapters/out/event-bus/InMemoryEventBus";
import type { StationRepository } from "@/core/domain/station/StationRepository";
import type { LineRepository } from "@/core/domain/line/LineRepository";
import type { RouteRepository } from "@/core/domain/route/RouteRepository";
import type { ScheduleRepository } from "@/core/domain/schedule/ScheduleRepository";
import type { TripRepository } from "@/core/domain/trip/TripRepository";
import type { UserRepository } from "@/core/domain/user/UserRepository";
import {
  FgvApiClient,
  type FgvFetch,
  FGV_BASE_URL,
} from "@/adapters/out/live-departures/provider-fgv/FgvApiClient";
import { proxiedFetch } from "@/adapters/out/live-departures/provider-fgv/proxiedFetch";
import { hedgedFetch } from "@/adapters/out/live-departures/provider-fgv/hedgedFetch";
import { RoutedFgvClient } from "@/adapters/out/live-departures/provider-fgv/RoutedFgvClient";
import { LiveHealthMonitor } from "@/adapters/out/live-departures/provider-fgv/LiveHealthMonitor";
import { TelegramAdminNotifier } from "@/adapters/out/notification/TelegramAdminNotifier";
import { LoggingAdminNotifier } from "@/adapters/out/notification/LoggingAdminNotifier";
import { NotifyAdminOfLiveHealthSubscriber } from "@/core/application/event/NotifyAdminOfLiveHealthSubscriber";
import { LiveDepartureProviderFgv } from "@/adapters/out/live-departures/provider-fgv/LiveDepartureProviderFgv";
import { FgvLiveStationCatalog } from "@/adapters/out/live-departures/provider-fgv/FgvLiveStationCatalog";
import { FgvStationIdRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/FgvStationIdRepositoryDrizzle";
import type { LiveDepartureProvider } from "@/core/domain/shared/LiveDepartureProvider";
import type { LiveStationCatalog } from "@/core/domain/shared/LiveStationCatalog";
import type { LiveStationLinkRepository } from "@/core/domain/shared/LiveStationLinkRepository";
import type { EventBus } from "@/core/application/event/EventBus";
import type { TransactionManager } from "@/core/domain/shared/TransactionManager";

export interface Container {
  secrets: Secrets;
  publicConfig: PublicConfig;
  serviceCalendar: ServiceCalendar;
  stationRepository: StationRepository;
  lineRepository: LineRepository;
  routeRepository: RouteRepository;
  scheduleRepository: ScheduleRepository;
  tripRepository: TripRepository;
  userRepository: UserRepository;
  savedJourneysRepository: SavedJourneysRepository;
  eventBus: EventBus;
  transactionManager: TransactionManager;
  liveStationCatalog: LiveStationCatalog;
  liveStationLinkRepository: LiveStationLinkRepository;
  liveDepartureProvider: LiveDepartureProvider;
  /** Route state and failover for live lookups; a future probe moves traffic back through it. */
  liveRouter: RoutedFgvClient;
  liveHealthMonitor: LiveHealthMonitor;
  systemEventRepository: SystemEventRepository;
  db: AppDatabase;
  /** Opens the live provider's session ahead of the first search. */
  warmUpLiveDepartures(): Promise<void>;
  dispose(): Promise<void>;
}

export function createContainer(): Container {
  const secrets = loadSecrets();
  const publicConfig = loadPublicConfig(secrets.APP_ENV);
  const serviceCalendar = new ServiceCalendar(publicConfig.timezone);
  const sql = createSqlConnection(secrets.DATABASE_URL);
  const transactionManager = new TransactionManagerDrizzle(createDatabase(sql));
  const db = transactionManager.transactionAwareDb();

  const stationRepository = new StationRepositoryDrizzle(db);
  const lineRepository = new LineRepositoryDrizzle(db);
  const routeRepository = new RouteRepositoryDrizzle(db);
  const scheduleRepository = new ScheduleRepositoryDrizzle(db);
  const tripRepository = new TripRepositoryDrizzle(db);
  const systemEventRepository = new SystemEventRepositoryDrizzle(db);
  const analyticsEventRepository = new AnalyticsEventRepositoryDrizzle(db);
  const userRepository = new UserRepositoryDrizzle(db);
  const savedJourneysRepository = new SavedJourneysRepositoryDrizzle(db);

  const persistSystemEvents = new PersistSystemEventsSubscriber(systemEventRepository);
  const persistAnalyticsEvents = new PersistAnalyticsEventsSubscriber(analyticsEventRepository);
  const adminNotifier =
    "BOT_TOKEN" in secrets
      ? new TelegramAdminNotifier(secrets.BOT_TOKEN, secrets.ADMIN_CHAT_ID)
      : new LoggingAdminNotifier();
  const notifyAdmin = new NotifyAdminOfLiveHealthSubscriber(
    adminNotifier,
    secrets.APP_ENV,
    publicConfig.timezone,
  );
  const eventBus = new InMemoryEventBus([persistSystemEvents, persistAnalyticsEvents, notifyAdmin]);

  const { timeoutMs, hedgeAfterMs, route, preferredRoute, health } = publicConfig.liveDepartures;
  const proxyUrl = secrets.FGV_PROXY_URL;
  if (route !== "direct" && !proxyUrl) {
    logger.warn({ route }, "FGV_PROXY_URL is not set: live departures use the direct route");
  }
  const fetchers: Partial<Record<LiveRoute, FgvFetch>> = {};
  if (route !== "proxy" || !proxyUrl) fetchers.direct = fetch;
  if (route !== "direct" && proxyUrl) fetchers.proxy = proxiedFetch(fetch, proxyUrl);
  const startRoute: LiveRoute = fetchers[preferredRoute]
    ? preferredRoute
    : fetchers.direct
      ? "direct"
      : "proxy";

  const liveStationCatalog = new FgvLiveStationCatalog(
    new FgvApiClient(fetchers[startRoute]!, FGV_BASE_URL, 30_000),
  );
  const liveStationLinkRepository = new FgvStationIdRepositoryDrizzle(db, "metrovalencia");
  const clients: Partial<Record<LiveRoute, FgvApiClient>> = {};
  for (const [name, routeFetch] of Object.entries(fetchers) as [LiveRoute, FgvFetch][]) {
    clients[name] = new FgvApiClient(
      hedgedFetch(routeFetch, hedgeAfterMs),
      FGV_BASE_URL,
      timeoutMs,
    );
  }
  const liveHealthMonitor = new LiveHealthMonitor(eventBus, health);
  const liveRouter = new RoutedFgvClient(
    { clients, startRoute, preferredRoute, timeoutMs },
    liveHealthMonitor,
    eventBus,
  );
  const liveDepartureProvider = new LiveDepartureProviderFgv(liveStationLinkRepository, liveRouter);

  return {
    secrets,
    publicConfig,
    serviceCalendar,
    stationRepository,
    lineRepository,
    routeRepository,
    scheduleRepository,
    tripRepository,
    userRepository,
    savedJourneysRepository,
    eventBus,
    transactionManager,
    liveStationCatalog,
    liveStationLinkRepository,
    liveDepartureProvider,
    liveRouter,
    liveHealthMonitor,
    systemEventRepository,
    db,
    warmUpLiveDepartures: () => liveRouter.primeSession(),
    dispose: () => sql.end(),
  };
}
