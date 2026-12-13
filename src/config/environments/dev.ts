import type { PublicConfig } from "./index";

const config: PublicConfig = {
  timezone: "Europe/Madrid",
  contactEmail: "valenciatransit@proton.me",
  liveDepartures: { enabled: true, timeoutMs: 2_500, hedgeAfterMs: 1_000 },
};

export default config;
