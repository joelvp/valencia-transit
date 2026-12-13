// "cli" marks events from local scripts, so they can be left out of stats.
export type Channel = "telegram" | "web" | "cli";

/** Who triggered a usage event and through which interface. */
export interface UsageContext {
  channel: Channel;
  userId?: string;
  traceId?: string;
}
