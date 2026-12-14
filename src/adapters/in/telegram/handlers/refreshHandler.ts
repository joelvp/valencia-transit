import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { LiveRetryScheduler } from "@/adapters/in/telegram/LiveRetryScheduler";
import { getT } from "@/adapters/in/telegram/i18n";
import { usageContext } from "@/adapters/in/telegram/usageContext";
import { logger } from "@/config/logger";
import type { DeliveryDeps } from "./departureMessage";
import { deliverOutcome, editOutcome } from "./searchOutcome";

export interface RefreshSupport {
  scheduler: LiveRetryScheduler;
}

const DEBOUNCE_MS = 5_000;

/** Returns true when the same message was refreshed less than DEBOUNCE_MS ago. */
export function createRefreshDebounce(): (key: string) => boolean {
  const lastRefresh = new Map<string, number>();
  return (key) => {
    const now = Date.now();
    for (const [k, at] of lastRefresh) if (now - at >= DEBOUNCE_MS) lastRefresh.delete(k);
    if (lastRefresh.has(key)) return true;
    lastRefresh.set(key, now);
    return false;
  };
}

/** Callback data: rf|<originId>|<destinationId>. */
export async function handleRefreshCallback(
  ctx: ExtendedContext,
  data: string,
  deps: DeliveryDeps,
  isDebounced: (key: string) => boolean,
): Promise<void> {
  const t = getT(ctx.lang);
  const [, originId, destinationId] = data.split("|");
  const chatId = ctx.chat?.id ?? 0;
  const messageId = ctx.callbackQuery?.message?.message_id;
  if (!originId || !destinationId || messageId === undefined) {
    await ctx.answerCallbackQuery({ text: t("errInvalidData") });
    return;
  }
  if (isDebounced(`${chatId}:${messageId}`)) {
    await ctx.answerCallbackQuery();
    return;
  }

  deps.scheduler.cancel(chatId);
  try {
    const result = await deps.useCase.execute(originId, destinationId, new Date(), {
      ...usageContext(ctx),
      mode: "refresh",
    });
    await ctx.answerCallbackQuery();
    await deliverOutcome(ctx, deps, t, result, editOutcome(ctx), {
      record: false,
      updatedAt: new Date(),
    });
  } catch (err) {
    logger.error({ userId: ctx.userId, err }, "Refresh — error");
    await ctx.answerCallbackQuery({ text: t("errUnknown") }).catch(() => undefined);
  }
}
