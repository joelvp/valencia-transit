import type { UsageContext } from "@/core/application/analytics/UsageContext";
import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";

export function usageContext(ctx: ExtendedContext): UsageContext {
  return { channel: "telegram", userId: ctx.userId, traceId: ctx.requestId };
}
