import type { PublicConfig } from "./index";

const config: PublicConfig = {
  networks: [{ id: "metrovalencia", name: "Metrovalencia", timezone: "Europe/Madrid" }],
  timezone: "Europe/Madrid",
  contactEmail: "valenciatransit@proton.me",
  liveDepartures: {
    enabled: true,
    network: "metrovalencia",
    timeoutMs: 2_500,
    hedgeAfterMs: 1_000,
    route: "auto",
    preferredRoute: "direct",
    health: { windowMinutes: 15, minLookups: 3 },
    probe: { intervalMinutes: 5, fgvStationId: 13 },
  },
  liveRetry: { intervalSeconds: 3, maxAttempts: 20, maxConcurrent: 20 },
  telegram: { conversationTtlMinutes: 15 },
};

export default config;
