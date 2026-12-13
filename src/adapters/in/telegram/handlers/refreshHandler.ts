import type { ExtendedContext } from "@/adapters/in/telegram/middleware/userMiddleware";
import type { SearchNextDepartures } from "@/core/application/query/SearchNextDepartures";
import type { LiveRetryScheduler } from "@/adapters/in/telegram/LiveRetryScheduler";
import { getT } from "@/adapters/in/telegram/i18n";
import { usageContext } from "@/adapters/in/telegram/usageContext";
import { logger } from "@/config/logger";
import { deliverDepartures, editIgnoringNotModified, editSender } from "./departureMessage";
import { formatNoMoreToday } from "./formatters";

export interface RefreshSupport {
  scheduler: LiveRetryScheduler;
  stationNameOf: (stationId: string) => Promise<string | null>;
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
  useCase: SearchNextDepartures,
  refresh: RefreshSupport,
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

  refresh.scheduler.cancel(chatId);
  try {
    const [originName, destinationName] = await Promise.all([
      refresh.stationNameOf(originId),
      refresh.stationNameOf(destinationId),
    ]);
    if (!originName || !destinationName) {
      await ctx.answerCallbackQuery({ text: t("errInvalidData") });
      return;
    }

    const result = await useCase.execute(originName, destinationName, new Date(), {
      ...usageContext(ctx),
      mode: "refresh",
    });
    await ctx.answerCallbackQuery();

    if (result.type === "departures") {
      await deliverDepartures(
        ctx,
        { useCase, scheduler: refresh.scheduler },
        t,
        result.data,
        editSender(ctx),
        new Date(),
      );
    } else if (result.type === "no_more_today") {
      const text = formatNoMoreToday(
        t,
        result.origin.name.value,
        result.destination.name.value,
        result.firstTomorrow,
        result.routeLineName,
      );
      await editIgnoringNotModified(() => ctx.editMessageText(text, { parse_mode: "HTML" }));
    }
  } catch (err) {
    logger.error({ userId: ctx.userId, err }, "Refresh — error");
    await ctx.answerCallbackQuery({ text: t("errUnknown") }).catch(() => undefined);
  }
}
