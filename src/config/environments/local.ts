import type { PublicConfig } from "./index";
import { METROVALENCIA_GTFS_URL } from "./feeds";

const config: PublicConfig = {
  networks: [{ id: "metrovalencia", name: "Metrovalencia", timezone: "Europe/Madrid" }],
  timezone: "Europe/Madrid",
  contactEmail: "valenciatransit@proton.me",
  liveDepartures: {
    enabled: true,
    network: "metrovalencia",
    timeoutMs: 1_500,
    backgroundTimeoutMs: 5_000,
    hedgeAfterMs: 600,
    route: "direct",
    preferredRoute: "direct",
    health: { windowMinutes: 15, minLookups: 3 },
    probe: { intervalMinutes: 5, fgvStationId: 13, slowCheckTimeoutMs: 10_000 },
    alerts: { notifyAfterMinutes: 30, dailySummaryAt: "23:00" },
  },
  liveRetry: {
    firstIntervalSeconds: 1,
    intervalSeconds: 3,
    maxAttempts: 20,
    notYetIntervalSeconds: 15,
    notYetMaxAttempts: 80,
    maxConcurrent: 20,
  },
  telegram: { conversationTtlMinutes: 15 },
  timetableUpdates: {
    enabled: false,
    dailyAt: "04:30",
    startupDelaySeconds: 60,
    feeds: [{ network: "metrovalencia", url: METROVALENCIA_GTFS_URL }],
    minRetainedSharePercent: 50,
    expiryWarningDays: 14,
    download: { attempts: 3, retryDelaySeconds: 60, timeoutSeconds: 120 },
  },
};

export default config;
