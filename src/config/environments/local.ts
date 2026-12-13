import type { PublicConfig } from "./index";

const config: PublicConfig = {
  timezone: "Europe/Madrid",
  contactEmail: "valenciatransit@proton.me",
  liveDepartures: { enabled: true, timeoutMs: 1_500, hedgeAfterMs: 600 },
  liveRetry: { intervalSeconds: 30, maxAttempts: 4, maxConcurrent: 20 },
};

export default config;
