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
    /** Resend an unanswered FGV request after this long (see provider-fgv/NOTES.md). */
    hedgeAfterMs: number;
    /** Egress for FGV: `auto` fails over between direct and proxy; the proxy route needs FGV_RELAY_URL + FGV_RELAY_KEY or FGV_PROXY_URL. */
    route: LiveRouteSetting;
    /** Route `auto` starts on and returns to. */
    preferredRoute: LiveRoute;
    /** A route is down when `minLookups`+ lookups in the last `windowMinutes` all failed. */
    health: { windowMinutes: number; minLookups: number };
    /** Periodic lookup on every route: detects outages without users and returns to the preferred route. */
    probe: { intervalMinutes: number; fgvStationId: number };
  };
  /** Background re-checks of a scheduled-only result until live data shows up (Telegram). */
  liveRetry: {
    intervalSeconds: number;
    maxAttempts: number;
    /** Retries running at once across all chats; above it a search just doesn't retry. */
    maxConcurrent: number;
  };
  telegram: {
    /** A half-finished search flow (waiting for a station name) is forgotten after this long. */
    conversationTtlMinutes: number;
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
  assertPositiveIntegers("liveDepartures.health", config.liveDepartures.health);
  assertPositiveIntegers("liveDepartures.probe", config.liveDepartures.probe);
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
