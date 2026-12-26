import type { AppEnv } from "@/config/env";
import localConfig from "./local";
import devConfig from "./dev";
import prodConfig from "./prod";

export type LiveRoute = "direct" | "proxy";

export type LiveRouteSetting = LiveRoute | "auto";

export interface NetworkConfig {
  /** Slug used in ids (`metrovalencia:<code>`) and in the `feed_id` column. */
  id: string;
  name: string;
  /** IANA timezone the network's feed is expressed in (GTFS `agency_timezone`). */
  timezone: string;
}

export interface PublicConfig {
  /**
   * Networks this deployment serves. Each has its own timezone: service days and times of day
   * are resolved from it (Network.calendar()).
   */
  networks: NetworkConfig[];
  /** Only for admin/ops messages (event timestamps). Never used for transit service days. */
  timezone: string;
  /** Public contact shown to users for privacy requests. */
  contactEmail: string;
  liveDepartures: {
    /** Kill switch for the undocumented FGV real-time endpoint; false = scheduled only. */
    enabled: boolean;
    /** Network the FGV source serves; must be one of `networks`. */
    network: string;
    /** Global deadline for one live lookup (all FGV requests combined). */
    timeoutMs: number;
    /** Same deadline for background retries, where nobody is waiting; longer, to catch a slow FGV. */
    backgroundTimeoutMs: number;
    /** Resend an unanswered FGV request after this long (see provider-fgv/NOTES.md). */
    hedgeAfterMs: number;
    /** Egress for FGV: `auto` fails over between direct and proxy; the proxy route needs FGV_RELAY_URL + FGV_RELAY_KEY or FGV_PROXY_URL. */
    route: LiveRouteSetting;
    /** Route `auto` starts on and returns to. */
    preferredRoute: LiveRoute;
    /** A route is down when `minLookups`+ lookups in the last `windowMinutes` all failed. */
    health: { windowMinutes: number; minLookups: number };
    /** Periodic lookup on every route: detects outages without users and moves traffic between routes.
     *  A timed-out probe is repeated once with `slowCheckTimeoutMs` to tell a slow FGV from a silent one. */
    probe: { intervalMinutes: number; fgvStationId: number; slowCheckTimeoutMs: number };
    /** Admin chat: only outages lasting `notifyAfterMinutes` are sent at once; a summary of the
     *  last 24 h goes out daily at `dailySummaryAt` ("HH:MM" in `timezone`) when there were any. */
    alerts: { notifyAfterMinutes: number; dailySummaryAt: string };
  };
  /** Background re-checks of a scheduled-only result until live data shows up (Telegram). */
  liveRetry: {
    /** Wait before the first retry of a failed lookup, then between the next ones. */
    firstIntervalSeconds: number;
    intervalSeconds: number;
    maxAttempts: number;
    /** Same when the source answered but doesn't cover these trains yet (too far ahead); its first
     *  retry waits `intervalSeconds`. */
    notYetIntervalSeconds: number;
    notYetMaxAttempts: number;
    /** Retries running at once across all chats; above it a search just doesn't retry. */
    maxConcurrent: number;
  };
  telegram: {
    /** A half-finished search flow (waiting for a station name) is forgotten after this long. */
    conversationTtlMinutes: number;
  };
  /** Automatic download and import of each network's published timetable (static GTFS). */
  timetableUpdates: {
    /** Run the check inside the bot. `bun run update:gtfs` works either way. */
    enabled: boolean;
    /** Daily check, "HH:MM" in `timezone`. */
    dailyAt: string;
    /** The bot also checks once this long after it starts, so a fresh database gets data. */
    startupDelaySeconds: number;
    /** Where each network publishes its GTFS ZIP; every network must be declared. */
    feeds: Array<{ network: string; url: string }>;
    /** Reject an update when stations, routes or trips drop below this % of the current ones. */
    minRetainedSharePercent: number;
    /** Warn the admin when the current timetable has fewer service days left than this. */
    expiryWarningDays: number;
    download: { attempts: number; retryDelaySeconds: number; timeoutSeconds: number };
  };
}

function assertPositiveIntegers(section: string, values: Record<string, number>): void {
  for (const [key, value] of Object.entries(values)) {
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`Invalid public config: ${section}.${key} must be a positive integer`);
    }
  }
}

function assertLiveNetwork(config: PublicConfig): void {
  const network = config.liveDepartures.network;
  if (!config.networks.some(({ id }) => id === network)) {
    throw new Error(
      `Invalid public config: liveDepartures.network "${network}" is not a declared network`,
    );
  }
}

function assertDailyTime(key: string, value: string): void {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new Error(`Invalid public config: ${key} "${value}" must be HH:MM`);
  }
}

function assertTimetableUpdates(config: PublicConfig): void {
  const updates = config.timetableUpdates;
  assertDailyTime("timetableUpdates.dailyAt", updates.dailyAt);
  for (const { network, url } of updates.feeds) {
    if (!config.networks.some(({ id }) => id === network)) {
      throw new Error(
        `Invalid public config: timetableUpdates.feeds network "${network}" is not a declared network`,
      );
    }
    if (!URL.canParse(url)) {
      throw new Error(`Invalid public config: timetableUpdates.feeds.${network} url is invalid`);
    }
  }
  if (updates.minRetainedSharePercent > 100) {
    throw new Error(
      "Invalid public config: timetableUpdates.minRetainedSharePercent must be <= 100",
    );
  }
  assertPositiveIntegers("timetableUpdates", {
    startupDelaySeconds: updates.startupDelaySeconds,
    minRetainedSharePercent: updates.minRetainedSharePercent,
    expiryWarningDays: updates.expiryWarningDays,
  });
  assertPositiveIntegers("timetableUpdates.download", updates.download);
}

function assertNetworks(networks: NetworkConfig[]): void {
  if (networks.length === 0) throw new Error("Invalid public config: networks must not be empty");
  const seen = new Set<string>();
  for (const { id, name, timezone } of networks) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      throw new Error(`Invalid public config: networks id "${id}" must be a lowercase slug`);
    }
    if (seen.has(id)) throw new Error(`Invalid public config: duplicate network "${id}"`);
    seen.add(id);
    if (name.trim() === "") throw new Error(`Invalid public config: networks.${id} name is empty`);
    try {
      new Intl.DateTimeFormat("en-GB", { timeZone: timezone });
    } catch {
      throw new Error(`Invalid public config: networks.${id} timezone "${timezone}" is invalid`);
    }
  }
}

export function loadPublicConfig(appEnv: AppEnv): PublicConfig {
  const config = selectConfig(appEnv);
  assertNetworks(config.networks);
  assertLiveNetwork(config);
  assertPositiveIntegers("liveRetry", config.liveRetry);
  assertPositiveIntegers("telegram", config.telegram);
  assertTimetableUpdates(config);
  assertPositiveIntegers("liveDepartures", {
    timeoutMs: config.liveDepartures.timeoutMs,
    backgroundTimeoutMs: config.liveDepartures.backgroundTimeoutMs,
  });
  assertPositiveIntegers("liveDepartures.health", config.liveDepartures.health);
  assertPositiveIntegers("liveDepartures.probe", config.liveDepartures.probe);
  const { alerts } = config.liveDepartures;
  assertPositiveIntegers("liveDepartures.alerts", {
    notifyAfterMinutes: alerts.notifyAfterMinutes,
  });
  assertDailyTime("liveDepartures.alerts.dailySummaryAt", alerts.dailySummaryAt);
  return config;
}

function selectConfig(appEnv: AppEnv): PublicConfig {
  switch (appEnv) {
    case "local":
      return localConfig;
    case "dev":
      return devConfig;
    case "prod":
      return prodConfig;
  }
}
