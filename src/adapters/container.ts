import { loadSecrets } from "@/config/env";
import type { Secrets } from "@/config/env";
import { loadPublicConfig } from "@/config/environments";
import type { PublicConfig } from "@/config/environments";
import { createSqlConnection } from "@/config/database";
import { logger } from "@/config/logger";
import type { LiveRoute } from "@/config/environments";
import { NetworkCatalogConfig } from "@/adapters/out/network/NetworkCatalogConfig";
import { NetworkId } from "@/core/domain/network/NetworkId";
import type { NetworkCatalog } from "@/core/domain/network/NetworkCatalog";
import type { TimetableStore } from "@/core/domain/timetable/TimetableStore";
import type { TimetableQuery } from "@/core/domain/timetable/TimetableQuery";
import { createDatabase } from "@/adapters/out/persistence/drizzle/db";
import type { AppDatabase } from "@/adapters/out/persistence/drizzle/db";
import { TransactionManagerDrizzle } from "@/adapters/out/persistence/drizzle/TransactionManagerDrizzle";
import { StationDirectoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/StationDirectoryDrizzle";
import { LineCatalogDrizzle } from "@/adapters/out/persistence/drizzle/repositories/LineCatalogDrizzle";
import { TimetableStoreDrizzle } from "@/adapters/out/persistence/drizzle/repositories/TimetableStoreDrizzle";
import { TimetableQueryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/TimetableQueryDrizzle";
import { SystemEventRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/SystemEventRepositoryDrizzle";
import { AnalyticsEventRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/AnalyticsEventRepositoryDrizzle";
import { UserRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/UserRepositoryDrizzle";
import { SavedJourneysRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/SavedJourneysRepositoryDrizzle";
import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import { FavoriteStationsRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/FavoriteStationsRepositoryDrizzle";
import type { FavoriteStationsRepository } from "@/core/domain/favorite/FavoriteStationsRepository";
import type { SystemEventRepository } from "@/core/application/event/SystemEventRepository";
import { PersistSystemEventsSubscriber } from "@/core/application/event/PersistSystemEventsSubscriber";
import { PersistAnalyticsEventsSubscriber } from "@/core/application/analytics/PersistAnalyticsEventsSubscriber";
import { InMemoryEventBus } from "@/adapters/out/event-bus/InMemoryEventBus";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import type { LineCatalog } from "@/core/domain/line/LineCatalog";
import type { UserRepository } from "@/core/domain/user/UserRepository";
import {
  FgvApiClient,
  type FgvFetch,
  FGV_BASE_URL,
} from "@/adapters/out/live-departures/provider-fgv/FgvApiClient";
import { proxiedFetch } from "@/adapters/out/live-departures/provider-fgv/proxiedFetch";
import { relayedFetch } from "@/adapters/out/live-departures/provider-fgv/relayedFetch";
import { hedgedFetch } from "@/adapters/out/live-departures/provider-fgv/hedgedFetch";
import { RoutedFgvClient } from "@/adapters/out/live-departures/provider-fgv/RoutedFgvClient";
import { LiveHealthMonitor } from "@/adapters/out/live-departures/provider-fgv/LiveHealthMonitor";
import type { LiveRouteVia } from "@/adapters/out/live-departures/provider-fgv/LiveRouteControl";
import { TelegramAdminNotifier } from "@/adapters/out/notification/TelegramAdminNotifier";
import { LoggingAdminNotifier } from "@/adapters/out/notification/LoggingAdminNotifier";
import { NotifyAdminOfLiveHealthSubscriber } from "@/core/application/event/NotifyAdminOfLiveHealthSubscriber";
import { NotifyAdminOfTimetableUpdatesSubscriber } from "@/core/application/event/NotifyAdminOfTimetableUpdatesSubscriber";
import type { AdminNotifier } from "@/core/application/event/AdminNotifier";
import { TimetableVersionRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/TimetableVersionRepositoryDrizzle";
import type { TimetableVersionRepository } from "@/core/domain/timetable/TimetableVersionRepository";
import type { TimetableSource } from "@/core/domain/timetable/TimetableSource";
import { GtfsHttpTimetableSource } from "@/adapters/out/transit-data/gtfs/GtfsHttpTimetableSource";
import { LiveDepartureProviderFgv } from "@/adapters/out/live-departures/provider-fgv/LiveDepartureProviderFgv";
import { FgvLiveStationCatalog } from "@/adapters/out/live-departures/provider-fgv/FgvLiveStationCatalog";
import { FgvStationIdRepositoryDrizzle } from "@/adapters/out/persistence/drizzle/repositories/FgvStationIdRepositoryDrizzle";
import { LiveDepartureProviderRegistry } from "@/adapters/out/live-departures/LiveDepartureProviderRegistry";
import type { LiveDepartureProvider } from "@/core/domain/live/LiveDepartureProvider";
import type { LiveStationCatalog } from "@/core/domain/live/LiveStationCatalog";
import type { LiveStationLinkRepository } from "@/core/domain/live/LiveStationLinkRepository";
import type { EventBus } from "@/core/application/event/EventBus";
import type { TransactionManager } from "@/core/domain/shared/TransactionManager";

export interface Container {
  secrets: Secrets;
  publicConfig: PublicConfig;
  networkCatalog: NetworkCatalog;
  stationDirectory: StationDirectory;
  lineCatalog: LineCatalog;
  timetableQuery: TimetableQuery;
  timetableStore: TimetableStore;
  /** Each network's published timetable, for the automatic update. */
  timetableSource: TimetableSource;
  timetableVersionRepository: TimetableVersionRepository;
  userRepository: UserRepository;
  savedJourneysRepository: SavedJourneysRepository;
  favoriteStationsRepository: FavoriteStationsRepository;
  eventBus: EventBus;
  transactionManager: TransactionManager;
  liveStationCatalog: LiveStationCatalog;
  liveStationLinkRepository: LiveStationLinkRepository;
  liveDepartureProvider: LiveDepartureProvider;
  /** Route state and failover for live lookups; a future probe moves traffic back through it. */
  liveRouter: RoutedFgvClient;
  liveHealthMonitor: LiveHealthMonitor;
  systemEventRepository: SystemEventRepository;
  /** Admin chat in dev/prod, the log locally. */
  adminNotifier: AdminNotifier;
  db: AppDatabase;
  /** Opens the live provider's session ahead of the first search. */
  warmUpLiveDepartures(): Promise<void>;
  dispose(): Promise<void>;
}

export function createContainer(): Container {
  const secrets = loadSecrets();
  const publicConfig = loadPublicConfig(secrets.APP_ENV);
  const networkCatalog = new NetworkCatalogConfig(publicConfig.networks);
  const sql = createSqlConnection(secrets.DATABASE_URL);
  const transactionManager = new TransactionManagerDrizzle(createDatabase(sql));
  const db = transactionManager.transactionAwareDb();

  const stationDirectory = new StationDirectoryDrizzle(db);
  const lineCatalog = new LineCatalogDrizzle(db);
  const timetableQuery = new TimetableQueryDrizzle(db);
  const timetableStore = new TimetableStoreDrizzle(db, transactionManager);
  const timetableVersionRepository = new TimetableVersionRepositoryDrizzle(db);
  const { feeds, download } = publicConfig.timetableUpdates;
  const timetableSource = new GtfsHttpTimetableSource(
    new Map(feeds.map(({ network, url }) => [network, url])),
    {
      attempts: download.attempts,
      retryDelayMs: download.retryDelaySeconds * 1000,
      timeoutMs: download.timeoutSeconds * 1000,
    },
  );
  const systemEventRepository = new SystemEventRepositoryDrizzle(db);
  const analyticsEventRepository = new AnalyticsEventRepositoryDrizzle(db);
  const userRepository = new UserRepositoryDrizzle(db);
  const savedJourneysRepository = new SavedJourneysRepositoryDrizzle(db);
  const favoriteStationsRepository = new FavoriteStationsRepositoryDrizzle(db);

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
    { notifyAfterMinutes: publicConfig.liveDepartures.alerts.notifyAfterMinutes },
  );
  const notifyAdminOfTimetables = new NotifyAdminOfTimetableUpdatesSubscriber(
    adminNotifier,
    secrets.APP_ENV,
  );
  const eventBus = new InMemoryEventBus([
    persistSystemEvents,
    persistAnalyticsEvents,
    notifyAdmin,
    notifyAdminOfTimetables,
  ]);

  const { timeoutMs, backgroundTimeoutMs, hedgeAfterMs, route, preferredRoute, health } =
    publicConfig.liveDepartures;
  const liveNetwork = new NetworkId(publicConfig.liveDepartures.network);
  const proxy = createProxyRoute(secrets);
  if (route !== "direct" && !proxy) {
    logger.warn(
      { route },
      "Neither FGV_RELAY_URL + FGV_RELAY_KEY nor FGV_PROXY_URL is set: live departures use the direct route",
    );
  }
  const fetchers: Partial<Record<LiveRoute, FgvFetch>> = {};
  if (route !== "proxy" || !proxy) fetchers.direct = fetch;
  if (route !== "direct" && proxy) fetchers.proxy = proxy.fetch;
  const startRoute: LiveRoute = fetchers[preferredRoute]
    ? preferredRoute
    : fetchers.direct
      ? "direct"
      : "proxy";

  const liveStationCatalog = new FgvLiveStationCatalog(
    liveNetwork,
    new FgvApiClient(fetchers[startRoute]!, FGV_BASE_URL, 30_000),
  );
  const liveStationLinkRepository = new FgvStationIdRepositoryDrizzle(db, liveNetwork);
  const clients: Partial<Record<LiveRoute, FgvApiClient>> = {};
  for (const [name, routeFetch] of Object.entries(fetchers) as [LiveRoute, FgvFetch][]) {
    clients[name] = new FgvApiClient(
      hedgedFetch(routeFetch, hedgeAfterMs),
      FGV_BASE_URL,
      timeoutMs,
    );
  }
  const liveHealthMonitor = new LiveHealthMonitor(eventBus, health, Date.now, {
    direct: "direct",
    proxy: proxy?.via,
  });
  const liveRouter = new RoutedFgvClient(
    { clients, startRoute, preferredRoute, timeoutMs },
    liveHealthMonitor,
    eventBus,
  );
  const liveDepartureProvider = new LiveDepartureProviderRegistry(
    new Map<string, LiveDepartureProvider>([
      [
        liveNetwork.value,
        new LiveDepartureProviderFgv(
          liveNetwork,
          liveStationLinkRepository,
          liveRouter,
          backgroundTimeoutMs,
        ),
      ],
    ]),
  );

  return {
    secrets,
    publicConfig,
    networkCatalog,
    stationDirectory,
    lineCatalog,
    timetableQuery,
    timetableStore,
    timetableSource,
    timetableVersionRepository,
    userRepository,
    savedJourneysRepository,
    favoriteStationsRepository,
    eventBus,
    transactionManager,
    liveStationCatalog,
    liveStationLinkRepository,
    liveDepartureProvider,
    liveRouter,
    liveHealthMonitor,
    systemEventRepository,
    adminNotifier,
    db,
    warmUpLiveDepartures: () => liveRouter.primeSession(),
    dispose: () => {
      notifyAdmin.stop();
      return sql.end();
    },
  };
}

/** The `proxy` route's egress: the Cloudflare relay (ops/fgv-relay) if configured, else an HTTP proxy. */
function createProxyRoute(secrets: Secrets): { fetch: FgvFetch; via: LiveRouteVia } | undefined {
  const { FGV_RELAY_URL: relayUrl, FGV_RELAY_KEY: relayKey, FGV_PROXY_URL: proxyUrl } = secrets;
  if (relayUrl && relayKey) return { fetch: relayedFetch(fetch, relayUrl, relayKey), via: "relay" };
  if (relayUrl || relayKey) {
    logger.warn("FGV_RELAY_URL and FGV_RELAY_KEY must both be set: the relay is not used");
  }
  return proxyUrl ? { fetch: proxiedFetch(fetch, proxyUrl), via: "http-proxy" } : undefined;
}
