import type { AppEnv } from "@/config/env";
import localConfig from "./local";
import devConfig from "./dev";
import prodConfig from "./prod";

export type LiveRoute = "direct" | "proxy";
export type LiveRouteSetting = LiveRoute | "auto";

export interface PublicConfig {
  /**
   * IANA timezone the transit feed's service days and times are expressed in.
   * Every civil date and time in the app is resolved from this, via
   * ServiceCalendar. GTFS declares it per agency in agency.txt
   * (`agency_timezone`); MetroValencia publishes "Europe/Madrid".
   */
  timezone: string;
  /** Public contact shown to users for privacy requests. */
  contactEmail: string;
  liveDepartures: {
    /** Kill switch for the undocumented FGV real-time endpoint; false = scheduled only. */
    enabled: boolean;
    /** Global deadline for one live lookup (all FGV requests combined). */
    timeoutMs: number;
    /** Resend an unanswered FGV request after this long (see provider-fgv/NOTES.md). */
    hedgeAfterMs: number;
    /** Egress for FGV: `auto` fails over between direct and proxy; needs FGV_PROXY_URL to use the proxy. */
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
}

function assertPositiveIntegers(section: string, values: Record<string, number>): void {
  for (const [key, value] of Object.entries(values)) {
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`Invalid public config: ${section}.${key} must be a positive integer`);
    }
  }
}

export function loadPublicConfig(appEnv: AppEnv): PublicConfig {
  const config = selectConfig(appEnv);
  assertPositiveIntegers("liveRetry", config.liveRetry);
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
